"""OpenAI 公式料金ページスクレイパー。

対象: https://openai.com/api/pricing/
"""

from __future__ import annotations
from html.parser import HTMLParser
import logging
import re

from scraper.browser import (
    RECORD_END_TAG,
    VARIANT_GUARD,
    bounded_gap,
    extract_price,
    get_page_text,
    model_key_pattern,
    sanity_check,
)
from scraper.models import ApiModel
from scraper.provenance import FallbackResolver

logger = logging.getLogger(__name__)

_URL = "https://openai.com/api/pricing/"

# 別モデル名（本文中の "GPT models" 等は除く）。
_MODEL_NAME = r"\bchatgpt-|\bgpt(?!\s+[a-z])|\bo\d"
# 空白・文字参照の空白・タグの並び。
_SP = r"(?:\s|&nbsp;|<[^<>]*>)*"
# 見出しの終わりを越えない、空白とタグの並び。
_HEADING_SP = r"(?:\s|&nbsp;|<(?!/h[1-6])[^<>]*>)*"
# 見出しの全体が、100 万トークン単位の表記だけのもの（"1M tokens"・"1 MTok"）。"1M context"・"1M tokens free" などは含めない。
_UNIT_HEADING = (
    rf"(?:(?:(?:1|one\b){_HEADING_SP})?m(?:illion)?|1,?000,?000){_HEADING_SP}tok(?:en)?s?{_HEADING_SP}</h[1-6]"
)
# 見出しは別の節の始まり。ただし、欄のラベルか価格の見出し（"Input"・"Input cost"・"Price per 1M tokens"・"$3.10"・"Input USD $3.10"）と、
# 標準の単位だけの見出し（"1M tokens"）は同じレコードの欄。
_FIELD_HEADING = (
    rf"(?:\b(?:cached|input|output|costs?|prices?|pricing|tokens?)\b{_SP})*"
    rf"(?:</h[1-6]|\bper\b|[:$(/]|\busd?\b{_HEADING_SP}\$|{_UNIT_HEADING})"
)
# レコードの終端。ここを越えた価格は別レコードのもの。
_RECORD_END = rf"{_MODEL_NAME}|{RECORD_END_TAG}|<h[1-6]\b(?![^<>]*>{_SP}{_FIELD_HEADING})"
# 標準とは別単価の区分。
_TIER = r"\b(?:batch|flex|priority)\b"
_BLOCK_TAG = r"</?(?:p|div|tr|li|ul|ol|dl|dt|table|section|article|h[1-6])\b"
# 単位の表記は、セルとブロックの区切りを越えて続かない。その中だけを読む、タグと、空白とタグの並び。
_UNIT_TAG = rf"(?!{_BLOCK_TAG}|</?(?:t[dh]|dd)\b)<[^<>]*>"
_UNIT_GAP = rf"(?:\s|&nbsp;|{_UNIT_TAG})*"
# 単位に付く上付きの注記の、番号・1 文字・記号と、その並び（"1M<sup>b</sup>" の b・"1M<sup>1,2</sup>" の 1,2）。
_NOTE_REF = rf"(?:\d+|[a-z]|[*†‡])(?:{_UNIT_GAP},{_UNIT_GAP}(?:\d+|[a-z]|[*†‡]))*(?=\s*<)"
# 100 万トークン単位（"1M" / "million" / "MTok" / "1,000,000"）。文字数や画像の 100 万単位は含めない。
# "<b>m</b>inute" のように、タグで分かれた単位名の m は含めない。"1M<sup>b</sup>" の b は注記で、MB の一部ではない。
_PER_MILLION = (
    rf"(?:(?:(?:1|one|a){_SP})?m(?:illion|tok(?:en)?s?)?(?!(?:{_UNIT_TAG})+(?:inute|onth)|(?:(?!<sup\b){_UNIT_TAG})+b\b)|1,?000,?000)\b"
    rf"(?!{_UNIT_GAP}(?:{_NOTE_REF}{_UNIT_GAP})?(?:char|image|pixel|request|call|quer|page|second|minute))"
)
# それ以外の単位（"/ 1K" / "per token" / "/ image" など）。"input / output" のような区切りの `/` は単位ではない。
_PER_OTHER = rf"\bper\b{_SP}(?!{_PER_MILLION})[^\s<&]"
_OTHER_UNIT = rf"{_PER_OTHER}|/{_SP}(?!{_PER_MILLION}|input\b|output\b|cached?\b)[a-z\d]"
# 価格より前では、"text/image" のような `/` を単位と取り違えないよう、`/` は 1,000 トークン単位だけを見る。
_LABEL_UNIT = rf"{_PER_OTHER}|/{_SP}(?:(?:1{_SP})?k|1,?000(?!,?000)|thousand|tokens?)\b"
# 標準入力の価格は、output・cached のラベルと、別の区分・単位の表記を越えて探さない。
_NOT_INPUT = rf"\b(?:output|cached?)\b|{_TIER}|{_LABEL_UNIT}"
_INPUT_GAP = bounded_gap(rf"{_RECORD_END}|{_NOT_INPUT}")
_GAP = bounded_gap(rf"{_RECORD_END}|{_TIER}|{_LABEL_UNIT}")
# 出力の価格は、output のラベルから入力・cached のラベルを越えて探さない（"Output: TBD Input: $…" の $ は入力の価格）。
_NOT_OUTPUT = rf"\b(?:input|cached?)\b|{_TIER}|{_LABEL_UNIT}"
_OUTPUT_GAP = bounded_gap(rf"{_RECORD_END}|{_NOT_OUTPUT}")
# 価格がモデル名より前にある並びでは、その価格が直前のモデルのものでないことを確かめるため、
# ブロックの先頭からモデル名までを、別モデル名とブロックの区切りを挟まずに読む。
_BLOCK_START = rf"(?:\A|{_BLOCK_TAG}[^<>]*>)"
_REVERSE_INPUT_GAP = bounded_gap(rf"{_MODEL_NAME}|{_BLOCK_TAG}|{_NOT_INPUT}")
_REVERSE_GAP = bounded_gap(rf"{_MODEL_NAME}|{_BLOCK_TAG}|{_TIER}|{_LABEL_UNIT}")
_REVERSE_OUTPUT_GAP = bounded_gap(rf"{_MODEL_NAME}|{_BLOCK_TAG}|{_NOT_OUTPUT}")
# 100 万トークンあたりの標準価格ではない価格を除く。
# - 単位は、価格の直後にあるものだけを見る（後ろの "60 requests per minute" などは価格の単位ではない）。
#   次のブロックや見出しは、単位だけが書かれている場合に限り、価格の単位とみなす（"Per image pricing is separate" などは除く）。
#   1 語だけの単位（"per session" など）は名前を問わず、2 語以上は単位の名前で終わるものを単位とみなす。
#   単位の前後の句読点・注記（"[1]"・"*"）・括弧の中の寸法や条件（"(1024x1024)"）は単位の一部とし、
#   "Per minute limits apply to requests." のような説明文は除く。
#   上限まで読んでも説明文と分からない長い表記は、単位が後ろにあり得るため、単位とみなす。
# - 区分は、次の欄やブロックの区切りより先に現れるものを見る（後ろのブロックの区分名は価格の区分ではない）。
#   同じ段落・セルの中で "Batch input: $…" や "Batch: $…" のように自分の価格を持つ区分名は、次の欄のラベルなので除く。
#   "Batch: $TBD" のように金額の数字がないものは、自分の価格を持たないので除かない。
# 単位に付く注記の、括弧の中身（内側の括弧は 1 段まで）と、括弧で囲んだ全体。金額を含むものは、別の価格なので除く。
_NOTE_CHAR = r"[^<>()\[\]（）［］$]"
_NOTE_TEXT = rf"(?:(?!{_BLOCK_TAG})(?:<[^<>]*>|{_NOTE_CHAR}|[(\[（［]{_NOTE_CHAR}*[)\]）］]))*+"
_NOTE = rf"[(\[（［]{_NOTE_TEXT}[)\]）］]"
# 入れ子の sup は、番号に最も近いものだけを注記の始まりとする（読み方が分岐すると、指数的に後戻りする）。
# "1,2" や "b,c" のような並びは、同じ sup の中だけを読む。
_NOTE_SP = r"(?:\s|&nbsp;|<(?!/?sup\b)[^<>]*>)*"
_NOTE_MARK = (
    rf"[*†‡¹²³]|<sup\b[^<>]*>{_NOTE_SP}(?:\d+|[a-z])\b(?:{_NOTE_SP},{_NOTE_SP}(?:\d+|[a-z])\b)*+"
)
_UNIT_LEAD = (
    rf"(?:(?!{_BLOCK_TAG})(?:{_NOTE}|{_NOTE_MARK}|\s|&nbsp;|<[^<>]*>|\(|\b(?:usd|input|output|tokens?)\b))*"
)
# 単位の名前は、"ses<b>sion</b>" のように途中にタグがあっても読む。
# 文字ごとに繰り返すため、タグの種類は見ない（ブロックの区切りまで調べると、コンパイルの時間が倍になる）。
_LETTER_TAGS = r"(?:<[^<>]*>)*+"
_UNIT_NAMES = (
    "thousand", "token", "character", "image", "pixel", "request", "call", "page", "second", "minute", "hour",
    "day", "week", "month", "year", "session", "container", "file", "user", "seat",
)
_UNIT_NOUN = (
    r"\b(?:1?k|1,?000|"
    + "|".join(
        [_LETTER_TAGS.join(name) + rf"(?:{_LETTER_TAGS}s)?" for name in _UNIT_NAMES]
        + [_LETTER_TAGS.join(name) for name in ("query", "queries", "search", "searches")]
    )
    + r")\b"
)
# 単位だけの表記には現れず、説明文に現れる語と文の区切り。"on-demand" のような、ハイフンでつながる語の一部は除く。
_PROSE = (
    r"(?<![\w‐‑-])(?:is|are|be|may|can|will|to|on|by|with|if|when|see|appl(?:y|ies)|depends?|var(?:y|ies)|limits?"
    r"|pric(?:es?|ing)|bill(?:ed|ing)|charge[ds]?|rates?|fees?)\b(?!(?:<[^<>]*>)*[‐‑-](?:<[^<>]*>)*\w)|[.;](?!\d)"
)
_UNIT_SP = rf"(?:(?!{_BLOCK_TAG})(?:\s|&nbsp;|<[^<>]*>))*"
# 名前を問わない 1 語の単位では、ブロックやセルの区切り・改行と、注記の sup を、語の途中のタグとみなさない。
_WORD_TAGS = rf"(?:(?!{_BLOCK_TAG}|</?(?:t[dh]|br|sup)\b)<[^<>]*>)*+"
_ONE_WORD_UNIT = rf"(?:\bper\b|/){_UNIT_SP}(?:\d(?:[\d.,]*\d)?{_UNIT_SP}(?:k\b{_UNIT_SP})?|thousand\b{_UNIT_SP})?[a-z](?:{_WORD_TAGS}[a-z\d-])*"
_UNIT_TEXT = rf"(?:(?!{_BLOCK_TAG}|{_PROSE})(?:<[^<>]*>|&nbsp;|[^<>$:]))"
# 単位の後ろに、括弧なしで続く寸法（"per image, 1024x1024"・"per image at 1024 × 1024 px"）。
_SIZE = r"\b\d[\d,]*\s*[x×]\s*\d[\d,]*(?:\s*px\b)?"
_DIMENSION = rf"(?:\bat\s+)?{_SIZE}"
_UNIT_END_TAG = rf"(?:{_BLOCK_TAG}|</?t[dh]\b)"
# 単位の後ろに、括弧なしで続く条件（"per container with 1 GB RAM"・"per image at high quality"・"per session up to 20 min"）。
# 長さによらず、ブロックやセルの終わりまで説明文の語・文の区切り・金額が現れなければ、単位の一部とする。
# 1 つの条件が、数と寸法を除いて 6 語を超えるものは、"our" や "also" など、短い条件（"per seat for your team"）には現れ得る語も説明文の語とする。
_COND_INTRO = rf"\b(?:with|for|at|up{_UNIT_SP}to|under|over)\b"
# 注記は条件の語ではないため、全体を区切りとして読む。
_COND_SEP = rf"(?:(?!{_UNIT_END_TAG})(?:{_NOTE_MARK}|\s|&nbsp;|<[^<>]*>|[,、–—-]))++"
_COND_WORD = rf"(?!{_PROSE})[a-z\d](?:[a-z\d/×+]|[.,](?=\d)|-(?=[a-z\d]))*+"
# 条件を始める語。後ろに語が続かないもの（"18 and over" の over など）は、条件の中の語とする。
_COND_START = rf"{_COND_INTRO}(?={_COND_SEP}{_COND_WORD})"
_COND_TOKEN = rf"(?!{_COND_START}){_COND_WORD}"
# 数だけの語と寸法（"1,024"・"1024 × 1024 px"）。条件の語数には数えない。"4-core" などは 1 語と数える。
_COND_NUMBER = rf"(?:{_SIZE}|\d+(?:[.,]\d+)*)(?![a-z\d/×+]|[.,]\d|-[a-z\d])(?:{_COND_SEP})?+"
_UNIT_CONDITION = (
    rf"(?:{_COND_START}{_COND_SEP})+"
    rf"(?:(?={_COND_TOKEN})(?:{_COND_NUMBER})*+(?:{_COND_TOKEN}(?:{_COND_SEP})?+(?:{_COND_NUMBER})*+){{0,6}}+(?!{_COND_TOKEN})"
    rf"|(?:{_COND_NUMBER}|(?!\b(?:we|our|you|your|they|their|also)\b){_COND_TOKEN}(?:{_COND_SEP})?+)++)"
)
_UNIT_QUALIFIER = rf"(?:(?!{_UNIT_END_TAG})(?:[(\[（［]{_NOTE_TEXT}|{_NOTE_MARK}|{_DIMENSION}|&#?\w+;|[])）］\s\d,、–—-]|<[^<>]*>))"
_UNIT_SUFFIX = (
    rf"{_UNIT_QUALIFIER}*+"
    rf"(?:{_UNIT_CONDITION}{_UNIT_QUALIFIER}*+)*+"
    rf"(?:(?!{_UNIT_END_TAG})(?:[.;。]|&#?\w+;|<[^<>]*>|\s))*"
)
_UNIT_BLOCK = (
    rf"(?:(?!{RECORD_END_TAG})(?:{_NOTE}|{_NOTE_MARK}|\s|&nbsp;|<[^<>]*>|\())*(?={_OTHER_UNIT})"
    rf"(?:(?:{_ONE_WORD_UNIT}|{_UNIT_TEXT}{{0,40}}?{_UNIT_NOUN})"
    rf"{_UNIT_SUFFIX}"
    rf"{_UNIT_END_TAG}|{_UNIT_TEXT}{{41}})"
)
_INLINE_SP = rf"(?:(?!{_BLOCK_TAG}|</?t[dh]\b)(?:\s|&nbsp;|<[^<>]*>))*"
_RECORD_SP = rf"(?:(?!{RECORD_END_TAG})(?:\s|&nbsp;|<[^<>]*>))*"
# 金額の $ の前に付く通貨の表記（"USD $15.10"・"US$15.10"）。
_CURRENCY = rf"(?:\busd?\b{_INLINE_SP})?"
_NEXT_PRICE_GAP = bounded_gap(rf"{_RECORD_END}|\b(?:input|output|cached?)\b")
_NEXT_FIELD_GAP = bounded_gap(rf"{_RECORD_END}|{_BLOCK_TAG}|\b(?:output|cached?)\b")
_IS_STANDARD = (
    rf"(?!{_UNIT_LEAD}(?:{_OTHER_UNIT})|{_UNIT_BLOCK})"
    rf"(?!{_NEXT_FIELD_GAP}{_TIER}"
    rf"(?!{_INLINE_SP}(?::{_INLINE_SP}{_CURRENCY}|(?:input|output)\b{_NEXT_PRICE_GAP})\${_INLINE_SP}\.?\d))"
)


def _not_priced_as(label: str) -> str:
    """単位の後ろのラベルが別の欄を指す価格（"$… / 1M input" など）を除く先読みを返す。

    "$… / 1M tokens Input: $…" のように、後ろに自分の金額が続くラベルは、次の欄のものなので除かない。
    金額は、"$<b>15.10</b>" のように $ と数字の間にタグや空白があっても、"USD $15.10" のように通貨の表記が付いていてもよい。
    ラベルの注記は、"Input (text): $…" のようにコロンの前にあっても、"Input: (text) $…" のように後ろにあってもよい。
    "Input ($3.10)" のように括弧で囲んだ金額は、括弧の中が金額と標準の単位だけのものに限る。
    "$3.10 / 1M input ($0.31 cached)" の括弧の中は、別の欄の金額なので含めない。
    """
    return (
        rf"(?!{_INLINE_SP}(?:/|\bper\b){_INLINE_SP}{_PER_MILLION}{_INLINE_SP}(?:{_NOTE_REF}{_INLINE_SP})?(?:tokens?\b{_INLINE_SP})?"
        rf"(?:{label})\b(?!{_INLINE_SP}(?:\([^()$]*\){_INLINE_SP})?{_CURRENCY}"
        rf"(?::{_RECORD_SP}{_CURRENCY}(?:\([^()$]*\){_RECORD_SP}{_CURRENCY})?)?"
        rf"(?:\${_INLINE_SP}\.?\d|\({_INLINE_SP}{_CURRENCY}\${_INLINE_SP}\.?\d[\d.,]*{_INLINE_SP}"
        rf"(?:(?:/|\bper\b){_INLINE_SP}{_PER_MILLION}{_INLINE_SP}(?:{_NOTE_REF}{_INLINE_SP})?(?:tokens?\b{_INLINE_SP})?)?\))))"
    )


_NOT_PRICED_AS_INPUT = _not_priced_as(rf"(?:cached?\b{_INLINE_SP})?input")
_NOT_PRICED_AS_OTHER = _not_priced_as(rf"output|cached?\b{_INLINE_SP}input|cached?\b(?!{_INLINE_SP}input\b)")
# 価格の後ろに続く最初のモデル名までを、ブロックの区切り・改行・レコードを区切る `;` を挟まずに読む。
# 文字参照（&nbsp; など）の `;` は区切りではないため、参照全体を 1 単位として読む。
_NEXT_MODEL_GAP = (
    rf"(?:(?!{_MODEL_NAME}|{_BLOCK_TAG}|<br)"
    r"(?:<[^<>]*>|&(?:#\d+|#x[\da-f]+|[a-z][a-z\d]*);|[^$<;])){0,80}?"
)

_HEADING = re.compile(r"<h([1-6])\b[^<>]*>(.*?)</h\1\s*>", re.IGNORECASE | re.DOTALL)
# 画面に表示されない、コメントとスクリプトなどの要素の全体。template は、内側に別の template がないもの。
_HIDDEN = re.compile(r"<!--.*?-->|<(script|style|noscript)(?=[\s/>]).*?</\1\s*>", re.IGNORECASE | re.DOTALL)
_INNER_TEMPLATE = re.compile(
    r"<template(?=[\s/>])(?:(?!<template(?=[\s/>])).)*?</template\s*>", re.IGNORECASE | re.DOTALL
)
# 節を囲み得る要素の開始・終了タグ。
_CONTAINER_TAG = re.compile(r"<(/?)(div|section|article|aside|details|li)\b[^<>]*>", re.IGNORECASE)


# ラベルと金額の間にあっても、その金額がラベルのものだと分かる語。
# 括弧の注記は、"(text)" などに限る。"Input (cached): $…" は、標準の入力とは別の価格なので除く。
_RATE_WORD = r"(?:\s|[:/]|\((?![^()$]*(?<!non[- ])\bcach(?:ed?|ing)\b)[^()$]*\)|\b(?:is|are|per|1m|million|mtok|tokens?|costs?|prices?|pricing|rates?|usd?)\b)"


_VOID_TAGS = frozenset(
    {
        "area", "base", "br", "col", "embed", "hr", "img", "input",
        "link", "meta", "param", "source", "track", "wbr",
    }
)


class _HiddenElementStripper(HTMLParser):
    """HTML の `hidden` 属性を持つ要素とその中身を取り除く。"""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=False)
        self.parts: list[str] = []
        self._skip_stack: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        tag_lower = tag.lower()
        if self._skip_stack:
            if tag_lower not in _VOID_TAGS:
                self._skip_stack.append(tag_lower)
            return
        if any(name.lower() == "hidden" for name, _ in attrs):
            self.parts.append(" ")
            if tag_lower not in _VOID_TAGS:
                self._skip_stack.append(tag_lower)
            return
        text = self.get_starttag_text()
        if text:
            self.parts.append(text)

    def handle_startendtag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if self._skip_stack:
            return
        if any(name.lower() == "hidden" for name, _ in attrs):
            self.parts.append(" ")
            return
        text = self.get_starttag_text()
        if text:
            self.parts.append(text)

    def handle_endtag(self, tag: str) -> None:
        tag_lower = tag.lower()
        if self._skip_stack:
            for idx in range(len(self._skip_stack) - 1, -1, -1):
                if self._skip_stack[idx] == tag_lower:
                    del self._skip_stack[idx:]
                    break
            return
        self.parts.append(f"</{tag}>")

    def handle_data(self, data: str) -> None:
        if not self._skip_stack:
            self.parts.append(data)

    def handle_entityref(self, name: str) -> None:
        if not self._skip_stack:
            self.parts.append(f"&{name};")

    def handle_charref(self, name: str) -> None:
        if not self._skip_stack:
            self.parts.append(f"&#{name};")

    def handle_comment(self, data: str) -> None:
        if not self._skip_stack:
            self.parts.append(" ")

    def handle_decl(self, decl: str) -> None:
        if not self._skip_stack:
            self.parts.append(f"<!{decl}>")

    def handle_pi(self, data: str) -> None:
        if not self._skip_stack:
            self.parts.append(f"<?{data}>")


def _visible_html(html: str) -> str:
    """表示されない部分を除き、空白の並びを 1 つにまとめる。

    隠れた見出しや価格をレコードの一部とせず、整形用の空白で上限付きの探索を使い切らないようにするため。
    """
    html = _HIDDEN.sub(" ", html)
    count = 1
    while count:
        html, count = _INNER_TEMPLATE.subn(" ", html)
    if "hidden" in html.lower():
        stripper = _HiddenElementStripper()
        stripper.feed(html)
        stripper.close()
        html = "".join(stripper.parts)
    return re.sub(r"(?:\s|&nbsp;)+", " ", html)


_RATE_BREAK_TAGS = frozenset(
    {
        "p", "div", "tr", "li", "ul", "ol", "dl", "dt", "table", "section", "article",
        "h1", "h2", "h3", "h4", "h5", "h6", "td", "th", "br",
    }
)


class _RateTextExtractor(HTMLParser):
    """引用符内の `>` をタグ終端と誤認しないよう HTML をトークン化してテキストを抽出する。"""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        self.parts.append("\n" if tag in _RATE_BREAK_TAGS else " ")

    def handle_endtag(self, tag: str) -> None:
        self.parts.append("\n" if tag in _RATE_BREAK_TAGS else " ")

    def handle_startendtag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        self.parts.append("\n" if tag in _RATE_BREAK_TAGS else " ")

    def handle_data(self, data: str) -> None:
        self.parts.append(data)


def _has_rates(html: str) -> bool:
    """入力と出力の、それぞれの価格を含むかを返す。

    "Input and output cost $1 instead of $2" のように、どちらの価格か分からない金額だけの説明文は除く。
    """
    # ブロックとセルの区切りだけを改行にする（属性値内の `>` はタグ終端とみなさない）。
    extractor = _RateTextExtractor()
    extractor.feed(html)
    extractor.close()
    text = re.sub(r"[ \t\xa0]+", " ", "".join(extractor.parts))
    # "Non-<b>cache</b>" は、タグの位置に空白が入って "Non- cache" になる。"No cache"・"Without cache" も、同じ意味なのでそろえる。
    text = re.sub(r"\b(?:non? ?- ?|(?:no|without) )(?=cach(?:ed?|ing)\b)", "non-", text, flags=re.IGNORECASE)

    def amounts(label: str) -> set[int]:
        """ラベルの直後か、同じ行で単位を挟んで直前にある金額の位置を返す。"""
        # "Cache input"・"Cached input" は除き、"Non-cache input" は標準の入力として読む。
        not_cached = r"(?<!(?<!non[- ])\bcached )(?<!(?<!non[- ])\bcache )"
        after = re.finditer(rf"{not_cached}\b{label}\b{_RATE_WORD}*(\$)\s*\.?\d", text, re.IGNORECASE)
        before = re.finditer(rf"(\$) *\.?\d[\d.,]*(?:(?!\n){_RATE_WORD})*{label}\b", text, re.IGNORECASE)
        return {m.start(1) for m in (*after, *before)}

    inputs, outputs = amounts("input"), amounts("output")
    if inputs and outputs and len(inputs | outputs) >= 2:
        return True
    # 見出しの行と金額の行に分かれた表では、ラベルと金額がそれぞれ 1 つのセルになる。
    headings = [rf"^\s*{label}\b(?:(?!\n){_RATE_WORD})*$" for label in ("input", "output")]
    has_headings = all(re.search(heading, text, re.IGNORECASE | re.MULTILINE) for heading in headings)
    return has_headings and len(re.findall(r"^\s*\$\s*\.?\d", text, re.MULTILINE)) >= 2


def _is_tier_heading(heading: re.Match[str]) -> bool:
    """見出しが、標準とは別単価の区分だけを示すかを返す。"""
    title = re.sub(r"<[^<>]*>", " ", heading[2])
    return bool(re.search(_TIER, title, re.IGNORECASE)) and not re.search(r"\bstandard\b", title, re.IGNORECASE)


def _tier_section_end(html: str, heading: re.Match[str]) -> int:
    """区分の見出しに続く節の終わりを返す。

    同じか上位の次の見出しと、見出しと節の価格を囲む要素の終了タグの、先にある方。
    価格を含まずに閉じる要素は見出しの飾りとみなし、節の終わりにしない。
    価格を含む div は節の一部だけを囲むことがあるため、外側の要素も区分の見出しで始まるなら、節はそこまで続く。
    """
    level = int(heading[1])
    # 見出しを囲む要素の、開始タグの終わり（内側が後ろ）。
    enclosing: list[int] = []
    for tag in _CONTAINER_TAG.finditer(html, 0, heading.start()):
        if not tag[1]:
            enclosing.append(tag.end())
        elif enclosing:
            enclosing.pop()

    def starts_with_tier(opened: int) -> bool:
        """要素の中身が区分の見出しで始まり、ほかの節を含まないかを返す。下位の見出しは飾りとみなす。"""
        before = html[opened:heading.start()]
        titles = [h for h in _HEADING.finditer(before) if int(h[1]) <= level]
        lead = before[:titles[0].start()] if titles else before
        return not _has_rates(lead) and all(_is_tier_heading(h) for h in titles)

    start = heading.end()
    end = next((h.start() for h in _HEADING.finditer(html, start) if int(h[1]) <= level), len(html))
    depth = 0
    for tag in _CONTAINER_TAG.finditer(html, start, end):
        if not tag[1]:
            depth += 1
        elif depth:
            depth -= 1
        else:
            if enclosing:
                enclosing.pop()
            is_part = tag[2].lower() == "div" and bool(enclosing) and starts_with_tier(enclosing[-1])
            if not is_part and _has_rates(html[start:tag.start()]):
                return tag.start()
    return end


def _drop_tier_sections(html: str) -> str:
    """見出しが標準とは別単価の区分だけを示す節を除く。

    抽出はモデル名から始まるため、節の見出しの区分は価格の近くを見ても分からない。
    """
    kept: list[str] = []
    start = 0
    for heading in _HEADING.finditer(html):
        if heading.start() < start or not _is_tier_heading(heading):
            continue
        # 除いた節の前後のレコードがつながらないよう、終端を残す。
        kept += [html[start:heading.start()], "</section>"]
        start = _tier_section_end(html, heading)
    kept.append(html[start:])
    return "".join(kept)


_GPT_6_3_ASTRA = "GPT-6.3 Astra"
_GPT_6_2_ASTRA = "GPT-6.2 Astra"
_GPT_6_ASTRA = "GPT-6 Astra"
_GPT_6_2_SOL = "GPT-6.2 Sol"
_GPT_6_1_SOL = "GPT-6.1 Sol"
_GPT_6_SOL = "GPT-6 Sol"
_GPT_6_1_TERRA = "GPT-6.1 Terra"
_GPT_6_LUNA = "GPT-6 Luna"
_GPT_5_6_SOL = "GPT-5.6 Sol"
_GPT_5_6_TERRA = "GPT-5.6 Terra"
_GPT_5_6_LUNA = "GPT-5.6 Luna"
_GPT_5_5_PRO = "GPT-5.5 Pro"
_GPT_5_5 = "GPT-5.5"
_GPT_5_3_CODEX = "GPT-5.3 Codex"
_GPT_5_2_PRO = "GPT-5.2 Pro"
_GPT_5_2 = "GPT-5.2"
_GPT_5_1 = "GPT-5.1"
_O3_PRO = "o3-pro"
_O1 = "o1"
_O3 = "o3"
_O4_MINI = "o4-mini"
_GPT_5_PRO = "GPT-5 Pro"
_GPT_5_4 = "GPT-5.4"
_GPT_5 = "GPT-5"
_GPT_4O_LATEST = "GPT-4o-latest"
_GPT_4O = "GPT-4o"
_GPT_4_1 = "GPT-4.1"
_GPT_5_4_MINI = "GPT-5.4-mini"
_GPT_5_MINI = "GPT-5 Mini"
_GPT_4_1_MINI = "GPT-4.1 Mini"
_GPT_4O_MINI = "GPT-4o Mini"
_GPT_5_4_NANO = "GPT-5.4 Nano"
_GPT_4_1_NANO = "GPT-4.1 Nano"
_GPT_5_NANO = "GPT-5 Nano"

# https://developers.openai.com/api/docs/pricing・/deprecations (2026-12-19, Standard, <=272K)
_FALLBACKS: dict[str, tuple[float, float]] = {
    _GPT_6_3_ASTRA:   (  8.00,  40.00),
    _GPT_6_2_ASTRA:   (  8.00,  40.00),
    _GPT_6_ASTRA:     ( 10.00,  50.00),
    _GPT_6_2_SOL:     (  2.00,  10.00),
    _GPT_6_1_SOL:     (  2.00,  10.00),
    _GPT_6_SOL:       (  2.00,  10.00),
    _GPT_6_1_TERRA:   (  1.00,   5.00),
    _GPT_6_LUNA:      (  0.10,   0.50),
    _GPT_5_6_SOL:     (  5.00,  30.00),
    _GPT_5_6_TERRA:   (  2.00,  12.00),
    _GPT_5_6_LUNA:    (  0.20,   1.20),
    _GPT_5_5_PRO:     ( 30.00, 180.00),
    _GPT_5_5:         (  5.00,  30.00),
    _GPT_5_3_CODEX:   (  1.75,  14.00),
    _GPT_5_2_PRO:     ( 21.00, 168.00),
    _GPT_5_2:         (  1.75,  14.00),
    _GPT_5_1:         (  1.25,  10.00),
    _O3_PRO:          ( 20.00,  80.00),
    _O1:              ( 15.00,  60.00),
    _O3:              (  2.00,   8.00),
    _O4_MINI:         (  1.10,   4.40),
    _GPT_5_PRO:       ( 15.00, 120.00),
    _GPT_5_4:         (  2.50,  15.00),
    _GPT_5:           (  1.25,  10.00),
    _GPT_4O_LATEST:   (  5.00,  15.00),
    _GPT_4O:          (  2.50,  10.00),
    _GPT_4_1:         (  2.00,   8.00),
    _GPT_5_4_MINI:    (  0.75,   4.50),
    _GPT_5_MINI:      (  0.25,   2.00),
    _GPT_4_1_MINI:    (  0.40,   1.60),
    _GPT_4O_MINI:     (  0.15,   0.60),
    _GPT_5_4_NANO:    (  0.20,   1.25),
    _GPT_4_1_NANO:    (  0.10,   0.40),
    _GPT_5_NANO:      (  0.05,   0.40),
}

_TAG = {
    _GPT_6_3_ASTRA:   "最新 Flagship",
    _GPT_6_2_ASTRA:   "Flagship",
    _GPT_6_ASTRA:     "Flagship",
    _GPT_6_2_SOL:     "Balanced",
    _GPT_6_1_SOL:     "Balanced",
    _GPT_6_SOL:       "Balanced",
    _GPT_6_1_TERRA:   "Balanced",
    _GPT_6_LUNA:      "Value",
    _GPT_5_6_SOL:     "Flagship",
    _GPT_5_6_TERRA:   "Balanced",
    _GPT_5_6_LUNA:    "Value",
    _GPT_5_5_PRO:     "Pro 最高品質",
    _GPT_5_5:         "Stable",
    _GPT_5_3_CODEX:   "Deprecated",
    _GPT_5_2_PRO:     "Pro",
    _GPT_5_2:         "Stable",
    _GPT_5_1:         "Deprecated",
    _O3_PRO:          "Retired",
    _O1:              "Retired",
    _O3:              "Retired",
    _O4_MINI:         "Retired",
    _GPT_5_PRO:       "Retired",
    _GPT_5_4:         "Flagship",
    _GPT_5:           "Retired",
    _GPT_4O_LATEST:   "Retired",
    _GPT_4O:          "Deprecated",
    _GPT_4_1:         "Deprecated",
    _GPT_5_4_MINI:    "Mini",
    _GPT_5_MINI:      "Retired",
    _GPT_4_1_MINI:    "Deprecated",
    _GPT_4O_MINI:     "Deprecated",
    _GPT_5_4_NANO:    "Deprecated",
    _GPT_4_1_NANO:    "Retired",
    _GPT_5_NANO:      "Retired",
}

_CLS = {
    _GPT_6_3_ASTRA:   "tag-flag",
    _GPT_6_2_ASTRA:   "tag-flag",
    _GPT_6_ASTRA:     "tag-flag",
    _GPT_6_2_SOL:     "tag-bal",
    _GPT_6_1_SOL:     "tag-bal",
    _GPT_6_SOL:       "tag-bal",
    _GPT_6_1_TERRA:   "tag-bal",
    _GPT_6_LUNA:      "tag-bal",
    _GPT_5_6_SOL:     "tag-flag",
    _GPT_5_6_TERRA:   "tag-flag",
    _GPT_5_6_LUNA:    "tag-bal",
    _GPT_5_5_PRO:     "tag-rsn",
    _GPT_5_5:         "tag-flag",
    _GPT_5_3_CODEX:   "tag-leg",
    _GPT_5_2_PRO:     "tag-rsn",
    _GPT_5_2:         "tag-flag",
    _GPT_5_1:         "tag-leg",
    _O3_PRO:          "tag-leg",
    _O1:              "tag-leg",
    _O3:              "tag-leg",
    _O4_MINI:         "tag-leg",
    _GPT_5_PRO:       "tag-leg",
    _GPT_5_4:         "tag-flag",
    _GPT_5:           "tag-leg",
    _GPT_4O_LATEST:   "tag-leg",
    _GPT_4O:          "tag-leg",
    _GPT_4_1:         "tag-leg",
    _GPT_5_4_MINI:    "tag-mini",
    _GPT_5_MINI:      "tag-leg",
    _GPT_4_1_MINI:    "tag-leg",
    _GPT_4O_MINI:     "tag-leg",
    _GPT_5_4_NANO:    "tag-leg",
    _GPT_4_1_NANO:    "tag-leg",
    _GPT_5_NANO:      "tag-leg",
}

_SUB_JA = {
    _GPT_6_3_ASTRA:   "最新フラッグシップ / 272K超は $16/$60",
    _GPT_6_2_ASTRA:   "前フラッグシップ / 272K超は $16/$60",
    _GPT_6_ASTRA:     "GPT-6 世代の初代フラッグシップ / 272K超は $20/$75",
    _GPT_6_2_SOL:     "GPT-6 世代の中位モデル / 最新版 / 272K超は $4/$15",
    _GPT_6_1_SOL:     "GPT-6 世代の中位モデル / 前版",
    _GPT_6_SOL:       "GPT-6 世代の中位モデル",
    _GPT_6_1_TERRA:   "GPT-6 世代の Terra / 272K超は $2/$7.5",
    _GPT_6_LUNA:      "GPT-6 世代の低価格モデル",
    _GPT_5_6_SOL:     "1M ctx / Standard $5/$30 (272K超は $10/$45)",
    _GPT_5_6_TERRA:   "バランス型 / 1M ctx / 値下げ済み",
    _GPT_5_6_LUNA:    "コスト重視 / 1M ctx / 大幅値下げ ($1/$6→$0.2/$1.2)",
    _GPT_5_5_PRO:     "最高品質 Pro ティア / 長考型",
    _GPT_5_5:         "前フラッグシップ / 1M ctx / May 2026",
    _GPT_5_3_CODEX:   "非推奨 / 2027-04-01 提供終了予定 / 後継 GPT-6.2 Sol",
    _GPT_5_2_PRO:     "Pro ティア / 高品質推論",
    _GPT_5_2:         "汎用フラッグシップ / 高コスパ",
    _GPT_5_1:         "非推奨 / 2027-04-01 提供終了予定 / 後継 GPT-6.2 Sol",
    _O3_PRO:          "提供終了 (2026-12-11) / 後継 GPT-6.2 Sol (pro)",
    _O1:              "提供終了 (2026-10-23) / 後継 GPT-5.6 Sol",
    _O3:              "提供終了 (2026-12-11) / 後継 GPT-6.2 Sol",
    _O4_MINI:         "提供終了 (2026-10-23) / 後継 GPT-5.6 Terra",
    _GPT_5_PRO:       "提供終了 (2026-12-11) / 後継 GPT-6.2 Sol (pro)",
    _GPT_5_4:         "フラッグシップ / 1M ctx / Apr 2026",
    _GPT_5:           "提供終了 (2026-12-11) / 後継 GPT-6.2 Sol",
    _GPT_4O_LATEST:   "提供終了 (2026-02-17) / 後継 GPT-5.1 Chat",
    _GPT_4O:          "非推奨 / 2027-01-14 提供終了予定 / 後継 GPT-6 Luna",
    _GPT_4_1:         "非推奨 / 2027-01-14 提供終了予定 / 後継 GPT-6 Luna",
    _GPT_5_4_MINI:    "高速小型 / Apr 2026",
    _GPT_5_MINI:      "提供終了 (2026-12-11) / 後継 GPT-6.1 Terra",
    _GPT_4_1_MINI:    "非推奨 / 2027-01-14 提供終了予定 / 後継 GPT-6 Luna",
    _GPT_4O_MINI:     "非推奨 / 2027-01-14 提供終了予定 / 後継 GPT-6 Luna",
    _GPT_5_4_NANO:    "非推奨 / 2027-04-01 提供終了予定 / 後継 GPT-6 Luna",
    _GPT_4_1_NANO:    "提供終了 (2026-10-23) / 後継 GPT-5.6 Luna",
    _GPT_5_NANO:      "提供終了 (2026-12-11) / 後継 GPT-6 Luna",
}

_SUB_EN = {
    _GPT_6_3_ASTRA:   "Latest flagship / $16/$60 above 272K",
    _GPT_6_2_ASTRA:   "Prev flagship / $16/$60 above 272K",
    _GPT_6_ASTRA:     "First GPT-6 flagship / $20/$75 above 272K",
    _GPT_6_2_SOL:     "GPT-6 mid tier / latest revision / $4/$15 above 272K",
    _GPT_6_1_SOL:     "GPT-6 mid tier / previous revision",
    _GPT_6_SOL:       "GPT-6 mid tier",
    _GPT_6_1_TERRA:   "GPT-6 Terra tier / $2/$7.5 above 272K",
    _GPT_6_LUNA:      "GPT-6 value tier",
    _GPT_5_6_SOL:     "1M ctx / Standard $5/$30 ($10/$45 above 272K)",
    _GPT_5_6_TERRA:   "Balanced / 1M ctx / price cut applied",
    _GPT_5_6_LUNA:    "Value tier / 1M ctx / major price cut ($1/$6 to $0.2/$1.2)",
    _GPT_5_5_PRO:     "Top-quality Pro tier / extended reasoning",
    _GPT_5_5:         "Prev flagship / 1M ctx / May 2026",
    _GPT_5_3_CODEX:   "Deprecated / shutdown 2027-04-01 / successor GPT-6.2 Sol",
    _GPT_5_2_PRO:     "Pro tier / high-quality reasoning",
    _GPT_5_2:         "General flagship / good value",
    _GPT_5_1:         "Deprecated / shutdown 2027-04-01 / successor GPT-6.2 Sol",
    _O3_PRO:          "Retired 2026-12-11 / successor GPT-6.2 Sol (pro)",
    _O1:              "Retired 2026-10-23 / successor GPT-5.6 Sol",
    _O3:              "Retired 2026-12-11 / successor GPT-6.2 Sol",
    _O4_MINI:         "Retired 2026-10-23 / successor GPT-5.6 Terra",
    _GPT_5_PRO:       "Retired 2026-12-11 / successor GPT-6.2 Sol (pro)",
    _GPT_5_4:         "Flagship / 1M ctx / Apr 2026",
    _GPT_5:           "Retired 2026-12-11 / successor GPT-6.2 Sol",
    _GPT_4O_LATEST:   "Retired 2026-02-17 / successor GPT-5.1 Chat",
    _GPT_4O:          "Deprecated / shutdown 2027-01-14 / successor GPT-6 Luna",
    _GPT_4_1:         "Deprecated / shutdown 2027-01-14 / successor GPT-6 Luna",
    _GPT_5_4_MINI:    "Fast and small / Apr 2026",
    _GPT_5_MINI:      "Retired 2026-12-11 / successor GPT-6.1 Terra",
    _GPT_4_1_MINI:    "Deprecated / shutdown 2027-01-14 / successor GPT-6 Luna",
    _GPT_4O_MINI:     "Deprecated / shutdown 2027-01-14 / successor GPT-6 Luna",
    _GPT_5_4_NANO:    "Deprecated / shutdown 2027-04-01 / successor GPT-6 Luna",
    _GPT_4_1_NANO:    "Retired 2026-10-23 / successor GPT-5.6 Luna",
    _GPT_5_NANO:      "Retired 2026-12-11 / successor GPT-6 Luna",
}


def scrape(existing: list[ApiModel] | None = None) -> list[ApiModel]:
    """OpenAI の価格をスクレイピングして ApiModel リストを返す。"""
    logger.info("OpenAI: スクレイピング開始 %s", _URL)

    # 出自（provenance）ベースのフォールバック解決。判定ルールは provenance.py を参照。
    resolver = FallbackResolver.build("OpenAI", _FALLBACKS, existing)
    fallback_map = resolver.prices

    try:
        html = get_page_text(_URL, timeout_ms=40_000)
    except Exception as exc:
        logger.error("OpenAI: ページ取得失敗 %s", exc)
        return _build_fallback(resolver)

    html = _drop_tier_sections(_visible_html(html))
    models = []
    for name in _FALLBACKS:
        # ハードコード値ではなく fallback_map を見る（既存のスクレイプ成功値を尊重）
        fb_in, fb_out = fallback_map[name]
        # モデル名をキーに周辺の価格テキストを探す
        key = model_key_pattern(name, _FALLBACKS) + VARIANT_GUARD
        # 同じブロックで価格の後ろに別モデル名が続くなら、その価格は後ろのモデルのもの（同じモデル名の繰り返しは除く）。
        not_next_model = rf"(?!{_NEXT_MODEL_GAP}(?!{key})(?:{_MODEL_NAME}))"
        # 桁区切りを含む全体を読む。(?![\d.]|,\d) は、末尾の桁や桁区切りの後ろを捨てて後続の先読みを通り抜けるのを防ぐ。
        price = rf"\$(\d{{1,3}}(?:,\d{{3}})+(?:\.\d+)?|[\d.]+)(?![\d.]|,\d){_IS_STANDARD}"
        in_price = extract_price(html, [
            rf"{key}{_INPUT_GAP}{price}\s*(?:/\s*1M|per\s*(?:1M|million)){_INPUT_GAP}\binput\b{not_next_model}",
            # ラベルが価格より前にある並び。
            rf"{key}{_INPUT_GAP}\binput\b{_INPUT_GAP}{price}{_NOT_PRICED_AS_OTHER}{not_next_model}",
            rf"{_BLOCK_START}{_REVERSE_INPUT_GAP}\binput\b{_REVERSE_INPUT_GAP}{price}{_REVERSE_INPUT_GAP}{key}{_IS_STANDARD}",
        ])
        out_price = extract_price(html, [
            rf"{key}{_GAP}\boutput\b{_OUTPUT_GAP}{price}{_NOT_PRICED_AS_INPUT}{not_next_model}",
            rf"{_BLOCK_START}{_REVERSE_GAP}\boutput\b{_REVERSE_OUTPUT_GAP}{price}{_REVERSE_OUTPUT_GAP}{key}{_IS_STANDARD}",
        ])
        pi, si = sanity_check(in_price, f"OpenAI/{name}/in", fb_in)
        po, so = sanity_check(out_price, f"OpenAI/{name}/out", fb_out)
        # 片側だけ抽出できた混成ペアは採用しない（取れた側も誤抽出のことが多い）
        if si != so:
            pi, po = fb_in, fb_out
        status = si if si == so else "fallback"
        models.append(ApiModel(
            provider="OpenAI",
            name=name,
            tag=_TAG.get(name, ""),
            cls=_CLS.get(name, "tag-bal"),
            price_in=pi,
            price_out=po,
            sub_ja=_SUB_JA.get(name, ""),
            sub_en=_SUB_EN.get(name, ""),
            scrape_status=status,  # type: ignore[arg-type]
            provenance=resolver.provenance(name, status == "success", (pi, po)),
        ))

    return models


def _build_fallback(resolver: FallbackResolver) -> list[ApiModel]:
    return [
        ApiModel(
            provider="OpenAI",
            name=n,
            tag=_TAG.get(n, ""),
            cls=_CLS.get(n, "tag-bal"),
            price_in=resolver.prices[n][0],
            price_out=resolver.prices[n][1],
            sub_ja=_SUB_JA.get(n, ""),
            sub_en=_SUB_EN.get(n, ""),
            scrape_status="fallback",
            provenance=resolver.provenance(n, False),
        )
        for n in _FALLBACKS
    ]
