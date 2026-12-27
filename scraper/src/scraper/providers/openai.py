"""OpenAI 公式料金ページスクレイパー。

対象: https://openai.com/api/pricing/
"""

from __future__ import annotations
import logging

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

# 別モデル名（本文中の "GPT models" 等は除く）とレコードの終端。ここを越えた価格は別レコードのもの。
_MODEL_NAME = r"\bchatgpt-|\bgpt(?!\s+[a-z])|\bo\d"
_RECORD_END = rf"{_MODEL_NAME}|{RECORD_END_TAG}"
# 空白・文字参照の空白・タグの並び。
_SP = r"(?:\s|&nbsp;|<[^<>]*>)*"
# 標準とは別単価の区分。
_TIER = r"\b(?:batch|flex|priority)\b"
# 100 万トークン単位（"1M" / "million" / "MTok" / "1,000,000"）。文字数や画像の 100 万単位は含めない。
_PER_MILLION = (
    rf"(?:(?:(?:1|one|a){_SP})?m(?:illion|tok(?:en)?s?)?|1,?000,?000)\b"
    rf"(?!{_SP}(?:char|image|pixel|request|call|quer|page|second|minute))"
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
# 価格がモデル名より前にある並びでは、その価格が直前のモデルのものでないことを確かめるため、
# ブロックの先頭からモデル名までを、別モデル名とブロックの区切りを挟まずに読む。
_BLOCK_TAG = r"</?(?:p|div|tr|li|ul|ol|dl|dt|table|section|article|h[1-6])\b"
_BLOCK_START = rf"(?:\A|{_BLOCK_TAG}[^<>]*>)"
_REVERSE_INPUT_GAP = bounded_gap(rf"{_MODEL_NAME}|{_BLOCK_TAG}|{_NOT_INPUT}")
_REVERSE_GAP = bounded_gap(rf"{_MODEL_NAME}|{_BLOCK_TAG}|{_TIER}|{_LABEL_UNIT}")
# 100 万トークンあたりの標準価格ではない価格を除く。
# - 単位は、価格の直後にあるものだけを見る（後ろの "60 requests per minute" などは価格の単位ではない）。
# - 区分は、次の欄やブロックの区切りより先に現れるものを見る（後ろのブロックの区分名は価格の区分ではない）。
#   同じ段落・セルの中で "Batch input: $…" や "Batch: $…" のように自分の価格を持つ区分名は、次の欄のラベルなので除く。
_UNIT_LEAD = rf"(?:(?!{_RECORD_END})(?:\s|&nbsp;|<[^<>]*>|\(|\b(?:usd|input|output|tokens?)\b))*"
_INLINE_SP = rf"(?:(?!{_BLOCK_TAG}|</?t[dh]\b)(?:\s|&nbsp;|<[^<>]*>))*"
_NEXT_PRICE_GAP = bounded_gap(rf"{_RECORD_END}|\b(?:input|output|cached?)\b")
_NEXT_FIELD_GAP = bounded_gap(rf"{_RECORD_END}|{_BLOCK_TAG}|\b(?:output|cached?)\b")
_IS_STANDARD = (
    rf"(?!{_UNIT_LEAD}(?:{_OTHER_UNIT}))"
    rf"(?!{_NEXT_FIELD_GAP}{_TIER}(?!{_INLINE_SP}(?::{_SP}\$|(?:input|output)\b{_NEXT_PRICE_GAP}\$)))"
)
# 価格の後ろに続く最初のモデル名までを、ブロックの区切り・改行・レコードを区切る `;` を挟まずに読む。
# 文字参照（&nbsp; など）の `;` は区切りではないため、参照全体を 1 単位として読む。
_NEXT_MODEL_GAP = (
    rf"(?:(?!{_MODEL_NAME}|{_BLOCK_TAG}|<br)"
    r"(?:<[^<>]*>|&(?:#\d+|#x[\da-f]+|[a-z][a-z\d]*);|[^$<;])){0,80}?"
)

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
            rf"{key}{_INPUT_GAP}\binput\b{_INPUT_GAP}{price}{not_next_model}",
            rf"{_BLOCK_START}{_REVERSE_INPUT_GAP}\binput\b{_REVERSE_INPUT_GAP}{price}{_REVERSE_INPUT_GAP}{key}{_IS_STANDARD}",
        ])
        out_price = extract_price(html, [
            rf"{key}{_GAP}\boutput\b{_GAP}{price}{not_next_model}",
            rf"{_BLOCK_START}{_REVERSE_GAP}\boutput\b{_REVERSE_GAP}{price}{_REVERSE_GAP}{key}{_IS_STANDARD}",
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
