"""API プロバイダースクレイパーの価格抽出ユニットテスト。

smoke テスト（test_smoke.py）は `<html>Mock</html>` を返して `isinstance` のみ
確認するため、各プロバイダーの**正規表現パターンは一度も実行されず常に
fallback パスしか通らない**。本ファイルは get_page_text / httpx.get をモックし、

  - success パス: 実価格を含む HTML/JSON を返し、対象モデルが
    scrape_status == "success" かつ抽出値（fallback と異なる識別可能な値）に一致
  - fallback パス: マッチしない入力で全モデルが _FALLBACKS 値・名前・件数に一致

を検証する。対象モデルは正規表現キーの prefix 衝突を避けて名前で特定する。
"""

from __future__ import annotations

import logging
import re
import time
from datetime import date, datetime
from unittest.mock import MagicMock, patch

import pytest

from scraper.models import ApiModel, PriceProvenance
from scraper.providers import (
    anthropic, aws, deepseek, google, meta, microsoft, moonshot, openai, xai, zhipu,
)


@pytest.fixture(autouse=True)
def _silence_logging():
    """
    Temporarily suppresses logging output to prevent warning messages from polluting test output.
    
    Disables logging before the test runs and restores the previous logging state after the test completes.
    """
    logging.disable(logging.CRITICAL)
    yield
    logging.disable(logging.NOTSET)


def _find(models: list[ApiModel], name: str) -> ApiModel:
    """
    Return the ApiModel from `models` whose `name` equals `name`.
    
    Parameters:
        models (list[ApiModel]): Collection of models to search.
        name (str): Model name to match.
    
    Returns:
        ApiModel: The model with a matching `name`.
    
    Raises:
        AssertionError: If no model with `name` is found in `models`.
    """
    for m in models:
        if m.name == name:
            return m
    raise AssertionError(f"model '{name}' not found in {[m.name for m in models]}")


def _assert_all_fallback(models: list[ApiModel], fallbacks: dict, provider_field: str | None):
    """
    Verify that every model in `models` matches its corresponding fallback entry for prices, status, count, and optionally provider.
    
    Parameters:
        models (list[ApiModel]): List of ApiModel instances to check.
        fallbacks (dict): Mapping from model name (str) to a tuple (price_in, price_out) representing expected fallback values.
        provider_field (str | None): If provided, each model's `provider` field must equal this value; if None, provider is not checked.
    
    Raises:
        AssertionError: If the number of models differs from `fallbacks`, any model name is missing, any `price_in`/`price_out` differs from the fallback, any model's `scrape_status` is not "fallback", or (when `provider_field` is provided) any model's `provider` does not match.
    """
    assert len(models) == len(fallbacks)
    names = {m.name for m in models}
    assert names == set(fallbacks.keys())
    for m in models:
        fb = fallbacks[m.name]
        assert m.price_in == fb[0], f"{m.name} price_in"
        assert m.price_out == fb[1], f"{m.name} price_out"
        assert m.scrape_status == "fallback", f"{m.name} status"
        if provider_field is not None:
            assert m.provider == provider_field


# --------------------------------------------------------------------------- #
# Anthropic（パターンは [^\n] のため価格は 1 行に並べる）
# --------------------------------------------------------------------------- #
class TestAnthropic:
    _HTML = (
        "<html><body>"
        "<p>Claude Opus 4.6 input $7.77 output $30.30</p>"
        "<p>Claude Sonnet 4.6 input $4.44 output $18.18</p>"
        "</body></html>"
    )

    def test_success_extracts_prices(self):
        with patch("scraper.providers.anthropic.get_page_text", return_value=self._HTML):
            models = anthropic.scrape()
        opus = _find(models, "Claude Opus 4.6")
        assert opus.price_in == 7.77
        assert opus.price_out == 30.30
        assert opus.scrape_status == "success"
        assert opus.provider == "Anthropic"
        # スクレイプ成功時は出自が "scraped" として刻まれ、次回以降の実行で
        # ハードコード値へ巻き戻らないことを保証する
        assert opus.provenance is not None
        assert opus.provenance.origin == "scraped"

    def test_fallback_on_empty_html(self):
        with patch("scraper.providers.anthropic.get_page_text", return_value="<html></html>"):
            models = anthropic.scrape()
        _assert_all_fallback(models, anthropic._FALLBACKS, "Anthropic")

    def test_includes_fable_5(self):
        """
        Verifies that Claude Fable 5 is included with its fallback pricing and metadata.
        """
        with patch("scraper.providers.anthropic.get_page_text", return_value="<html></html>"):
            models = anthropic.scrape()
        fable = _find(models, "Claude Fable 5")
        assert fable.price_in == 10.00
        assert fable.price_out == 50.00
        assert fable.provider == "Anthropic"
        assert fable.scrape_status == "fallback"
        assert fable.tag  # タグが空でない
        assert fable.cls == "tag-flag"


# --------------------------------------------------------------------------- #
# OpenAI（パターンは [^$] / .* — $ を挟まないよう in/out を別セグメントに）
# --------------------------------------------------------------------------- #
class TestOpenAI:
    _HTML = (
        "<html><body>"
        "<p>o3-pro $33.00 / 1M tokens input</p>"
        "<p>o3-pro output cost is $88.00</p>"
        "</body></html>"
    )

    def test_success_extracts_prices(self):
        with patch("scraper.providers.openai.get_page_text", return_value=self._HTML):
            models = openai.scrape()
        o3pro = _find(models, "o3-pro")
        assert o3pro.price_in == 33.00
        assert o3pro.price_out == 88.00
        assert o3pro.scrape_status == "success"
        assert o3pro.provider == "OpenAI"

    def test_fallback_on_empty_html(self):
        with patch("scraper.providers.openai.get_page_text", return_value="<html></html>"):
            models = openai.scrape()
        _assert_all_fallback(models, openai._FALLBACKS, "OpenAI")

    # 前方一致するモデル名（GPT-5.5 / GPT-5.5 Pro、GPT-5.2 / GPT-5.2 Pro）が
    # 互いの価格を拾わないことを検証する（Copilot Pro/Pro Max と同型の汚染）。
    _OVERLAP_HTML = (
        "<html><body>"
        "<p>GPT-5.5 Pro $31.00 / 1M tokens input</p>"
        "<p>GPT-5.5 Pro output cost is $181.00</p>"
        "<p>GPT-5.5 $5.50 / 1M tokens input</p>"
        "<p>GPT-5.5 output cost is $31.50</p>"
        "<p>GPT-5.2 Pro $22.00 / 1M tokens input</p>"
        "<p>GPT-5.2 Pro output cost is $169.00</p>"
        "<p>GPT-5.2 $1.85 / 1M tokens input</p>"
        "<p>GPT-5.2 output cost is $14.50</p>"
        "</body></html>"
    )

    @pytest.mark.parametrize(
        ("name", "price_in", "price_out"),
        [
            ("GPT-5.5", 5.50, 31.50),
            ("GPT-5.5 Pro", 31.00, 181.00),
            ("GPT-5.2", 1.85, 14.50),
            ("GPT-5.2 Pro", 22.00, 169.00),
        ],
    )
    def test_overlapping_names_keep_own_prices(self, name, price_in, price_out):
        with patch("scraper.providers.openai.get_page_text", return_value=self._OVERLAP_HTML):
            models = openai.scrape()
        m = _find(models, name)
        assert m.price_in == price_in
        assert m.price_out == price_out
        assert m.scrape_status == "success"

    # 自分のレコードに価格が無いとき、前後のレコードの価格で組を完成させないこと。
    @pytest.mark.parametrize(
        ("name", "html"),
        [
            (
                "GPT-6.2 Sol",
                "<div>GPT-6.3 Astra Input: $8.10 / 1M tokens Cached input: $0.81 / 1M tokens"
                " Output: $40.10 / 1M tokens</div>"
                "<div>GPT-6.2 Sol Cached input: $0.21 / 1M tokens Output: $10.10 / 1M tokens</div>",
            ),
            (
                "GPT-6.3 Astra",
                "<p>GPT-6.2 Sol output $10.10</p><p>GPT-6.3 Astra TBD</p>"
                "<p>GPT-6.1 Terra $1.10 / 1M input</p>",
            ),
            (
                "GPT-6.1 Terra",
                "<p>GPT-6.2 Sol input and output $2.10</p><p>GPT-6.1 Terra TBD</p>",
            ),
            (
                "GPT-6.1 Terra",
                "<div>GPT-6.2 Sol input and output $2.10</div><div>GPT-6.1 Terra TBD</div>",
            ),
            (
                "GPT-6.2 Astra",
                "<div>GPT-6.2 Sol</div><div>input and output $2.10</div><div>GPT-6.2 Astra</div>",
            ),
            (
                "GPT-6.2 Astra",
                "GPT-6.2 Sol input and output $2.10<br>GPT-6.2 Astra TBD",
            ),
            (
                "GPT-6.2 Astra",
                "<p>GPT-6.2 Astra TBD</p><p>o3 output and input $2.10 / 1M input</p>",
            ),
            (
                "GPT-6.3 Astra",
                "<div>Input $8.10 GPT-6.3 Astra</div><div>Output $10.10 GPT-6.2 Sol</div>",
            ),
            (
                "GPT-6.3 Astra",
                "<div>GPT-6.3 Astra</div><div>$2.10 / 1M input, GPT-6.2 Sol</div>"
                "<div>GPT-6.3 Astra output $40.10</div>",
            ),
            (
                "GPT-6.3 Astra",
                "<p>GPT-6.3 Astra $40.10 / 1M output</p><p>GPT-6.3 Astra output $40.10</p>"
                "<p>GPT-6.2 Sol input</p>",
            ),
            (
                "GPT-6.3 Astra",
                "<p>GPT-6.3 Astra cached $0.81 / 1M input</p><p>GPT-6.3 Astra output $40.10</p>",
            ),
            (
                "GPT-6.2 Sol",
                "<p>GPT-6.2 Sol Pro $9.00 / 1M input</p><p>GPT-6.2 Sol Pro output $90.00</p>",
            ),
            (
                "GPT-6.1 Terra",
                "<p>GPT-6.1 Terra-mini $0.30 / 1M input</p><p>GPT-6.1 Terra-mini output $1.30</p>",
            ),
            (
                "GPT-6.3 Astra",
                "<div>GPT-6.3 Astra " + "note " * 40 + "$8.10 / 1M input</div>"
                "<div>GPT-6.3 Astra " + "note " * 40 + "output $40.10</div>",
            ),
            # 以下は output 側だけ正しく取れる形にし、input 側の境界の漏れが fallback に隠れないようにする。
            (
                "GPT-6.2 Sol",
                "<p>GPT-6.2 Sol $9.00 / 1M input, GPT-6 Sol</p><p>GPT-6.2 Sol output $19.00</p>",
            ),
            (
                "GPT-6.2 Sol",
                "<p>GPT-6.2 Sol $9.00 / 1M input, GPT-6.2 Sol Pro</p><p>GPT-6.2 Sol output $19.00</p>",
            ),
            (
                "GPT-6.2 Sol",
                "<p>GPT-6.2 Sol Cached input: $0.21 / 1M tokens</p><p>GPT-6.2 Sol output $19.00</p>",
            ),
            (
                "GPT-6.2 Sol",
                "<p>GPT-6.2 Sol</p><p>GPT-6.2 Sol Pro input: $9.00 / 1M tokens</p><p>GPT-6.2 Sol output $19.00</p>",
            ),
            (
                "GPT-6.2 Sol",
                "<table><tr><td>GPT-6.2 Sol</td><td>Batch input</td><td>$1.05</td></tr></table>"
                "<p>GPT-6.2 Sol output $19.00</p>",
            ),
            (
                "GPT-6.2 Sol",
                "<p>GPT-6.2 Sol input: $9.05 GPT-6.1 Terra</p><p>GPT-6.2 Sol output $19.00</p>",
            ),
            # 後ろのモデル名が探索範囲の端にあっても、末尾の桁を捨てた価格（$9.0）を採用しない。
            (
                "GPT-6.2 Sol",
                "<p>GPT-6.2 Sol input: $9.05" + " " * 80 + "GPT-6.1 Terra</p><p>GPT-6.2 Sol output $19.00</p>",
            ),
            # `;` の区切りが無い（文字参照の `;` しか無い）並びでは、価格がどちらのモデルのものか決められない。
            (
                "GPT-6.2 Sol",
                "<p>GPT-6.2 Sol $9.00 / 1M input</p><p>GPT-6.2 Sol output $19.00 GPT-5.4 input $2.60</p>",
            ),
            (
                "GPT-6.2 Sol",
                "<p>GPT-6.2 Sol $9.00 / 1M input</p><p>GPT-6.2 Sol output $19.00&nbsp;GPT-5.4 input $2.60</p>",
            ),
            (
                "GPT-6.2 Sol",
                "<p>GPT-6.2 Sol $9.00 / 1M input</p><p>GPT-6.2 Sol output $19.00&#160;GPT-5.4 input $2.60</p>",
            ),
        ],
        ids=[
            "card-previous-output", "both-neighbors", "previous-paragraph", "previous-div",
            "previous-split-divs", "previous-inline", "next-other-family", "next-price-first-output",
            "next-price-first-input", "output-as-input",
            "own-cached-only", "variant-space", "variant-hyphen", "distant-price",
            "next-inline-model", "next-inline-variant",
            "label-first-cached-only", "label-first-next-variant", "label-first-batch",
            "label-first-next-inline-model", "label-first-truncated-digits", "next-inline-no-separator", "next-inline-nbsp",
            "next-inline-numeric-entity",
        ],
    )
    def test_incomplete_record_keeps_fallback(self, name, html):
        with patch("scraper.providers.openai.get_page_text", return_value=html):
            model = _find(openai.scrape(), name)
        assert (model.price_in, model.price_out) == openai._FALLBACKS[name]
        assert model.scrape_status == "fallback"

    # 標準価格ではない、または 100 万トークン単位ではないと明記された価格は、入力・出力のどちらでも採用しないこと。
    # 片側だけ誤って取れても組にならないよう、もう片側は正しく取れる形にする。
    @pytest.mark.parametrize("side", ["input", "output"])
    @pytest.mark.parametrize(
        "field",
        [
            # 別単価の区分が価格の後ろに付く。
            "{side} $1.05 (Batch)",
            "{side}: $1.05 / 1M tokens Batch",
            "{side}: $1.05 / 1M tokens, Flex processing",
            "{side}</b><b>$1.05</b><b>Priority",
            "{side}: $1.05 / 1M Batch {side} tokens",
            "{side} $1.05 (Batch) Cached input: $0.10",
            # 区分が価格の前に付く。
            ": Batch {side}: $1.05",
            "{side} (Flex): $1.05",
            # 100 万トークン単位ではない。
            "{side}: $1.05 / 1K tokens",
            "{side}: $1.05 / 1,000 tokens",
            "{side}: $1.05 per 1,000 tokens",
            "{side}: $1.05 per thousand tokens",
            "{side}: $1.05 per token",
            "{side}: $1.05&nbsp;/&nbsp;1K tokens",
            "{side}: $1.05 <span>/ <b>1K</b> tokens</span>",
            "{side}: $1.05 USD per 1K tokens",
            "{side}: $1.05 (per 1K tokens)",
            "{side} (per 1K tokens): $1.05",
            "{side} / 1K tokens: $1.05",
            "{side}: $1.05 {side} / 1K tokens",
            "{side}: $1.05 / image",
            "{side}: $1.05 per minute",
            "{side}: $1.05 per 1M characters",
        ],
    )
    def test_other_tier_or_unit_keeps_fallback(self, side, field):
        name = "GPT-6.2 Sol"
        other = "output $19.00" if side == "input" else "input $9.00"
        html = f"<p>{name} {field.format(side=side)}</p><p>{name} {other}</p>"
        with patch("scraper.providers.openai.get_page_text", return_value=html):
            model = _find(openai.scrape(), name)
        assert (model.price_in, model.price_out) == openai._FALLBACKS[name]
        assert model.scrape_status == "fallback"

    # 価格がモデル名より前にある並びと、価格の後ろに input が来る並びでも同じ。
    @pytest.mark.parametrize(
        "own",
        [
            "<p>Input $1.05 {name} (Batch)</p><p>Output $19.00 {name}</p>",
            "<p>Input $1.05 / 1K tokens {name}</p><p>Output $19.00 {name}</p>",
            "<p>Input $9.00 {name}</p><p>Output $1.05 {name} (Flex)</p>",
            "<p>Input $9.00 {name}</p><p>Output $1.05 / 1K tokens {name}</p>",
            "<p>Input $9.00 {name}</p><p>Batch output $1.05 {name}</p>",
            "<p>Input $9.00 {name}</p><p>Output (per 1K tokens) $1.05 {name}</p>",
            "<p>{name} $1.05 / 1M input (Batch)</p><p>{name} output $19.00</p>",
            "<p>{name} $1.05 / 1M characters input</p><p>{name} output $19.00</p>",
            # 区分名が段落・セル・行の終わりにあれば、続く欄のラベルではなく、手前の価格の区分。
            "<p>{name} input: $1.05 Batch</p><p>Output: $5.05 Batch</p><p>{name} output $19.00</p>",
            "<div>{name}</div><div>Input: $1.05 Batch</div><div>Output: $5.05</div><p>{name} output $19.00</p>",
            "<table><tr><td>{name}</td><td>Input</td><td>$1.05</td><td>Batch</td></tr>"
            "<tr><td>Output</td><td>$5.05</td></tr></table><p>{name} output $19.00</p>",
            "<table><tr><td>{name}</td><td>Input</td><td>$1.05</td><td>Batch</td><td>Output</td><td>$5.05</td></tr>"
            "</table><p>{name} output $19.00</p>",
            "<table><tr><td>{name}</td><td>Input</td><td>$1.05</td><td>Batch</td><td>: $5.05</td></tr></table>"
            "<p>{name} output $19.00</p>",
            # 単位だけのブロックは、手前の価格の単位。
            "<div>{name}</div><div>Input</div><div>$1.05</div><div>/ 1K tokens</div><p>{name} output $19.00</p>",
            "<div>{name}</div><div>Input</div><div>$1.05</div><div><span>per 1K input tokens</span></div>"
            "<p>{name} output $19.00</p>",
            "<p>{name} input $9.00</p><div>{name}</div><div>Output</div><div>$1.05</div><div>per image</div>",
            "<div>{name}</div><div>Input</div><div>$1.05</div><div>/ hour</div><p>{name} output $19.00</p>",
            "<p>{name} input $9.00</p><div>{name}</div><div>Output</div><div>$1.05</div><div>per 2 <b>hours</b></div>",
            "<div>Input $1.05 {name}</div><div>per hour</div><p>Output $19.00 {name}</p>",
            # 単位だけの見出しも同じ。
            "<h3>{name}</h3><div>Input: $1.05</div><h4>per image</h4><p>{name} output $19.00</p>",
            "<h3>{name}</h3><h4>Input: $1.05</h4><h5>/ <span>1K tokens</span></h5><p>{name} output $19.00</p>",
            "<p>{name} input $9.00</p><h3>{name}</h3><div>Output: $1.05</div><h4>per image</h4>",
            "<div>Output $1.05 {name}</div><h4>per hour</h4><p>Input $9.00 {name}</p>",
            # 単位だけの見出しの後ろにも金額があると、どちらの価格の単位か決められない。
            "<h3>{name}</h3><div>Input: $1.05</div><h4>Per image</h4><div>$0.04</div><p>{name} output $19.00</p>",
            # 単位の後ろの &nbsp; は空白と同じ。
            "<div>{name}</div><div>Input: $1.05</div><div>per hour&nbsp;</div><p>{name} output $19.00</p>",
            "<p>{name} input $9.00</p><div>{name}</div><div>Output: $1.05</div><div>(per 1K tokens&nbsp;)&nbsp;</div>",
            # 1 語だけの単位は、名前を問わない。
            "<div>{name}</div><div>Input: $1.05</div><div>per session</div><p>{name} output $19.00</p>",
            "<p>{name} input $9.00</p><div>{name}</div><div>Output: $1.05</div><div>per day</div>",
            "<div>{name}</div><div>Input: $1.05</div><div>/&nbsp;<b>GB-day</b></div><p>{name} output $19.00</p>",
            "<p>{name} input $9.00</p><h3>{name}</h3><div>Output: $1.05</div><h4>Per 1K lookups</h4>",
            "<div>Input $1.05 {name}</div><div>per session</div><p>Output $19.00 {name}</p>",
            # 2 語以上は、単位の名前で終わるもの。
            "<div>{name}</div><div>Input: $1.05</div><div>per agent session</div><p>{name} output $19.00</p>",
            "<p>{name} input $9.00</p><div>{name}</div><div>Output: $1.05</div><div>per user per month</div>",
            # 単位の後ろに、句読点や注記の記号が付いている並び。
            "<div>{name}</div><div>Input: $1.05</div><div>per hour.</div><p>{name} output $19.00</p>",
            "<p>{name} input $9.00</p><div>{name}</div><div>Output: $1.05</div><div>(per 1K tokens).</div>",
            "<p>{name} input $9.00</p><h3>{name}</h3><div>Output: $1.05</div><h4>per image.&nbsp;</h4>",
            "<div>{name}</div><div>Input: $1.05</div><div><b>per agent session</b>;</div><p>{name} output $19.00</p>",
            "<div>{name}</div><div>Input: $1.05</div><div>/ GB-day*</div><p>{name} output $19.00</p>",
            "<div>{name}</div><div>Input: $1.05</div><div>per agent&nbsp;session.</div><p>{name} output $19.00</p>",
            "<div>Input $1.05 {name}</div><div>per hour。</div><p>Output $19.00 {name}</p>",
            # 単位の中の、ハイフンでつながる語は、説明文の語ではない。
            "<div>{name}</div><div>Input: $1.05</div><div>per on-demand session</div><p>{name} output $19.00</p>",
            "<p>{name} input $9.00</p><div>{name}</div><div>Output: $1.05</div><div>per on-demand session</div>",
            "<div>Input $1.05 {name}</div><div>per on-demand session</div><p>Output $19.00 {name}</p>",
            "<div>Output $1.05 {name}</div><div>per on-demand session</div><p>Input $9.00 {name}</p>",
            "<div>{name}</div><div>Input: $1.05</div><div>per add-on seat</div><p>{name} output $19.00</p>",
            "<div>{name}</div><div>Input: $1.05</div><div>per on\u2011<b>demand</b> session</div><p>{name} output $19.00</p>",
            "<div>{name}</div><div>Input: $1.05</div><div>per on<b>-demand</b> session</div><p>{name} output $19.00</p>",
            # 単位の後ろに、括弧の中の寸法や条件、注記の番号が付いている並び。
            "<div>{name}</div><div>Input: $1.05</div><div>per image (1024x1024)</div><p>{name} output $19.00</p>",
            "<p>{name} input $9.00</p><div>{name}</div><div>Output: $1.05</div><div>per image (1024x1024)</div>",
            "<div>Input $1.05 {name}</div><div>per hour [1]</div><p>Output $19.00 {name}</p>",
            "<div>Output $1.05 {name}</div><div>per hour [1]</div><p>Input $9.00 {name}</p>",
            "<div>{name}</div><div>Input: $1.05</div><div>/ image (standard <b>quality</b>) [1][2].</div><p>{name} output $19.00</p>",
            "<div>{name}</div><div>Input: $1.05</div><div>per image（1024×1024）</div><p>{name} output $19.00</p>",
            "<div>{name}</div><div>Input: $1.05</div><div>per image (1024x1024 [HD] only)</div><p>{name} output $19.00</p>",
            "<div>{name}</div><div>Input: $1.05</div><div>per image, 1,024 x 1,024 px</div><p>{name} output $19.00</p>",
            "<div>{name}</div><div>Input: $1.05</div><div>per image at 1024x1024</div><p>{name} output $19.00</p>",
            "<div>{name}</div><div>Input: $1.05</div><div>per image \u2013 1024x1024</div><p>{name} output $19.00</p>",
            "<div>{name}</div><div>Input: $1.05</div><div>per hour<sup><a>1</a>,2</sup></div><p>{name} output $19.00</p>",
            "<div>{name}</div><div>Input: $1.05</div><div>per hour<sup>a</sup></div><p>{name} output $19.00</p>",
            "<div>{name}</div><div>Input: $1.05</div><div>per hour &#91;1&#93;</div><p>{name} output $19.00</p>",
            "<div>{name}</div><div>Input: $1.05</div><div>per hour¹</div><p>{name} output $19.00</p>",
            # 単位の後ろに、括弧なしで短い条件が続く並び。
            "<div>{name}</div><div>Input: $1.05</div><div>per container with 1 GB RAM</div><p>{name} output $19.00</p>",
            "<p>{name} input $9.00</p><div>{name}</div><div>Output: $1.05</div><div>per container with 1 GB RAM</div>",
            "<div>Input $1.05 {name}</div><div>per session with 1 GB RAM</div><p>Output $19.00 {name}</p>",
            "<div>{name}</div><div>Input: $1.05</div><div>per container with up to 4 GB RAM [1].</div><p>{name} output $19.00</p>",
            "<div>{name}</div><div>Input: $1.05</div><div>per container (default) with 1.5 GB <b>RAM</b></div><p>{name} output $19.00</p>",
            "<div>{name}</div><div>Input: $1.05</div><div>per agent session, with 1 GB RAM</div><p>{name} output $19.00</p>",
            "<div>{name}</div><div>Input: $1.05</div><div>per image at high quality</div><p>{name} output $19.00</p>",
            # 条件が 2 つ以上続く並び。
            "<div>{name}</div><div>Input: $1.05</div><div>per container with 1 GB RAM with 2 CPUs</div><p>{name} output $19.00</p>",
            "<p>{name} input $9.00</p><div>{name}</div><div>Output: $1.05</div><div>per container with 1 GB RAM with 2 CPUs</div>",
            "<div>Input $1.05 {name}</div><div>per container with 1 GB RAM with 2 CPUs</div><p>Output $19.00 {name}</p>",
            "<div>Output $1.05 {name}</div><div>per container with 1 GB RAM with 2 CPUs</div><p>Input $9.00 {name}</p>",
            "<div>{name}</div><div>Input: $1.05</div><div>per session, with 4 GB <b>RAM</b> (default), with 20 GB disk [1].</div>"
            "<p>{name} output $19.00</p>",
            "<p>{name} input $9.00</p><div>{name}</div><div>Output: $1.05</div>"
            "<div>per image at high quality with transparent background with alpha for up to 20 min</div>",
            "<div>{name}</div><div>Input: $1.05</div><div>per image at very high output quality for large 1024x1024 canvas sizes</div>"
            "<p>{name} output $19.00</p>",
            "<div>{name}</div><div>Input: $1.05</div><div>per user with 1 seat for ages 18 and over</div><p>{name} output $19.00</p>",
            # 単位の前に、注記や条件が付いている並び。
            "<p>{name} input: $1.05 [1] per image generated by the API</p><p>{name} output $19.00</p>",
            "<p>{name} input: $1.05* per hour, billed by the second</p><p>{name} output $19.00</p>",
            "<p>{name} input: $1.05<sup><a>1</a></sup> per hour</p><p>{name} output $19.00</p>",
            "<p>{name} input: $1.05 (HD) per image</p><p>{name} output $19.00</p>",
            "<div>{name}</div><div>Input: $1.05 [1]</div><div>(HD) per image</div><p>{name} output $19.00</p>",
            "<div>{name}</div><div>Input: $1.05</div><div><sup>1</sup> per image</div><p>{name} output $19.00</p>",
            # 整形用の空白は、単位や区分を探す範囲を使い切らない。
            "<div>{name}</div><div>Input: $1.05</div><div>per agent" + " " * 60 + "session</div><p>{name} output $19.00</p>",
            "<p>{name} input $9.00</p><div>{name}</div><div>Output: $1.05</div><div>per agent\n" + "\t" * 60 + "session</div>",
            "<div>Input $1.05 {name}</div><div>per agent" + "&nbsp;" * 60 + "session</div><p>Output $19.00 {name}</p>",
            "<div>Output $1.05 {name}</div><div>per agent" + " " * 60 + "session</div><p>Input $9.00 {name}</p>",
            "<p>{name} input: $1.05" + " " * 100 + "Batch</p><p>{name} output $19.00</p>",
            # 区分名の後ろの $ に金額の数字がなければ、手前の価格の区分。
            "<p>{name} input: $1.05 / 1M tokens Batch: $TBD</p><p>{name} output $19.00</p>",
            "<p>{name} input: $1.05 / 1M tokens Batch: USD $</p><p>{name} output $19.00</p>",
            "<p>{name} input: $1.05 / 1M tokens Batch: USD $&nbsp;<b>TBD</b></p><p>{name} output $19.00</p>",
            "<p>{name} input: $1.05 / 1M tokens Flex input: $ TBD</p><p>{name} output $19.00</p>",
            "<p>{name} input $9.00</p><p>{name} output: $1.05 Priority: $.</p>",
            "<table><tr><td>{name}</td><td>Input</td><td>$1.05</td><td>Batch: $</td><td>5.05</td></tr></table>"
            "<p>{name} output $19.00</p>",
            # 区分名のコロンの後ろで段落やセルが終われば、後ろの金額は区分名のものとは限らない。
            "<div>{name}</div><div>Input: $1.05 / 1M tokens Batch:</div><div>USD $0.55</div><p>{name} output $19.00</p>",
            "<p>{name} input $9.00</p><div>{name}</div><div>Output: $1.05 Batch:</div><div>$0.55</div>",
            "<table><tr><td>{name}</td><td>Input: $1.05 Flex:</td><td>$0.55</td></tr></table><p>{name} output $19.00</p>",
            # 括弧の中が金額と標準の単位だけでなければ、次の欄の金額ではない。
            "<p>{name} input $9.00</p><p>{name} output: $1.05 / 1M input ($0.55 cached)</p>",
            "<p>{name} input $9.00</p><p>{name} output: $1.05 / 1M input ($0.55 / 1K tokens)</p>",
            "<p>{name} input $9.00</p><p>{name} output: $1.05 / 1M tokens Input ($TBD)</p>",
            "<p>{name} input $9.00</p><p>{name} output: $1.05 / 1M tokens Input ($3.10 / 1M<sup>b</sup> images)</p>",
            "<p>{name} input $9.00</p><p>{name} output: $1.05 / 1M tokens Input: (USD $)</p>",
            # 単位が別のテーブルセルに分割されている並び（後ろに別セルが続いてもセル境界で閉じる）。
            "<table><tr><td>{name}</td><td>Input</td><td>$1.05</td><td>per hour</td><td>Output</td><td>$19.00</td></tr></table>"
            "<p>{name} output $19.00</p>",
            "<p>{name} input $9.00</p>"
            "<table><tr><td>{name}</td><td>Output</td><td>$1.05</td><td>/ hour</td><td>Notes</td></tr></table>",
            # 価格のブロックが閉じた後ろのセルにある単位。条件はセルの終わりで終わり、次のセルの内容を含めない。
            "<table><tr><td>{name}</td><td>Input</td><td><div>$1.05</div></td><td>per session</td><td>Tier 1: standard</td></tr></table>"
            "<p>{name} output $19.00</p>",
            "<table><tr><td>{name}</td><td>Input</td><td><div>$1.05</div></td><td>per session with 1 GB</td><td>Tier 1: standard</td></tr></table>"
            "<p>{name} output $19.00</p>",
            # 上限まで読んでも説明文と分からない表記は、単位が後ろにあり得る。
            "<div>{name}</div><div>Input: $1.05</div><div>per" + "<b></b>" * 30 + " agent session</div><p>{name} output $19.00</p>",
            "<p>{name} input $9.00</p><div>{name}</div><div>Output: $1.05</div>"
            "<div>per dedicated long-running background agent session</div>",
            "<div>Input $1.05 {name}</div><div>per dedicated long-running background agent session</div>"
            "<p>Output $19.00 {name}</p>",
            # 数量と単位名が空白なしで続く表記（"per 1GB"・"/ 1GB" など）は、ストレージ単価等として fallback にする。
            "<div>{name}</div><div>Input: $1.05</div><div>per 1GB</div><p>{name} output $19.00</p>",
            "<p>{name} input $9.00</p><div>{name}</div><div>Output: $1.05</div><div>/ 1GB</div>",
            "<div>Input $1.05 {name}</div><div>per 1GB</div><p>Output $19.00 {name}</p>",
            "<p>Input $9.00 {name}</p><div>Output $1.05 {name}</div><div>/ 1GB</div>",
            "<table><tr><td>{name}</td><td>Input</td><td>$1.05</td><td>per 100MB</td></tr></table>"
            "<p>{name} output $19.00</p>",
        ],
    )
    def test_other_tier_or_unit_keeps_fallback_in_other_layouts(self, own):
        name = "GPT-6.2 Sol"
        with patch("scraper.providers.openai.get_page_text", return_value=own.format(name=name)):
            model = _find(openai.scrape(), name)
        assert (model.price_in, model.price_out) == openai._FALLBACKS[name]
        assert model.scrape_status == "fallback"

    # 単位だけのブロックは、条件の長さや単位名の途中のタグによらず、入力・出力と価格の前後のどの並びでも fallback にすること。
    _UNIT_LAYOUTS = (
        "<div>{name}</div><div>Input: $3.10</div><div>{unit}</div><p>{name} output: $15.10</p>",
        "<p>{name} input: $3.10</p><div>{name}</div><div>Output: $15.10</div><div>{unit}</div>",
        "<div>Input $3.10 {name}</div><div>{unit}</div><p>Output $15.10 {name}</p>",
        "<p>Input $3.10 {name}</p><div>Output $15.10 {name}</div><div>{unit}</div>",
    )

    @pytest.mark.parametrize("layout", _UNIT_LAYOUTS, ids=["input", "output", "input-reverse", "output-reverse"])
    @pytest.mark.parametrize(
        ("unit", "is_unit"),
        [
            # 1 つの条件の語数（6 語と 7 語以上）と、条件の数（6 つと 7 つ以上）。
            ("per container with 1 GB RAM and 2 CPUs", True),
            ("per container with 1 GB RAM and 2 CPU cores", True),
            ("per container with 1 GB RAM and 2 dedicated CPU cores and 20 GB disk [1].", True),
            ("per session" + " with 1 GB" * 6, True),
            ("per session" + " with 1 GB" * 7, True),
            ("per session" + " with 1 GB RAM and 2 dedicated CPU cores" * 7, True),
            # 短い条件と、単位の名前までが長い表記では、"your" や "we" があっても説明文とみなさない。
            ("per container with your own GPU", True),
            ("per seat for your team", True),
            ("per container with 1 GB RAM and your disk", True),
            ("per dedicated agent session we host for enterprise accounts", True),
            # 長い条件の途中で説明文と分かるものと、自分の金額を持つ欄。
            ("Per session with volume discounts our enterprise customers also negotiate directly", False),
            ("Per container with 1 GB RAM and 2 dedicated CPU cores is billed separately", False),
            ("Per container with 1 GB RAM and 2 dedicated CPU cores: $0.03", False),
            ("Per container with 1 GB RAM and 2 dedicated CPU cores ($0.03)", False),
            # 単位名の途中にあるタグ。
            ("per session", True),
            ("per ses<b>sion</b>", True),
            ("per <b>s</b>ession", True),
            ("/ ses<wbr>sion", True),
            ("per agent session", True),
            ("per agent ses<b>sion</b>", True),
            ("per user per <b>m</b>onth", True),
            ("per <b>m</b>inute", True),
            ("per 1K loo<i>k<b>u</b></i>ps", True),
            ("per <span>session</span><span>with 1 GB RAM</span>", True),
            ("per hour<sup>a</sup>", True),
            ("Per im<b>age</b> pricing is separate", False),
            ("Per min<b>ute</b> limits apply to requests.", False),
            ("per <b>1M</b> <i>tokens</i>", False),
            ("per <b>1M</b><i>tokens</i>", False),
            ("per <b>m</b>illion tokens", False),
            # 標準の単位に付く注記と、注記の後ろに続く別の単位。
            ("per 1M<sup>b</sup>", False),
            ("per 1M<sup>b</sup> tokens", False),
            ("per 1M<sup><a>b</a></sup> tokens", False),
            ("per 1 million<sup>b</sup> tokens", False),
            ("per 1M<sup>b</sup> images", True),
            ("per 1M<sup>1</sup> images", True),
            ("per 1M<sup>b,c</sup> tokens", False),
            ("per 1M<sup>b,c</sup> images", True),
            ("per 1M<sup><a>b</a>, <a>c</a></sup> images", True),
            ("per 1M<sup>b </sup> images", True),
            ("per 1M<sup>*</sup> images", True),
            ("per 1<b>M</b>B", True),
            # 数と寸法は、条件の語数に数えない。"4-core" のように語とつながるものは 1 語と数える。
            ("per container with 1 GB RAM and your 20 GB disk", True),
            ("per container with 1,024 MB RAM and your 1.5 GB disk", True),
            ("per container with your 1 GB RAM and 2 CPU cores", True),
            ("per container with 1 GB RAM and your disk 1024x1024", True),
            ("per container with your 1024 × 1024 px image output at high quality", True),
            ("per container with 1 GB RAM and our extra 4-core CPU", False),
            ("Per session with 2 volume discounts our enterprise customers also negotiate directly", False),
            ("Per container with 1 GB RAM and your 20 GB disk is billed separately", False),
            ("Per container with 1 GB RAM and your 20 GB disk: $0.03", False),
            # 条件に付く注記は、条件の語数に数えない。
            ("per container with 1 GB RAM and your disk<sup>1</sup>", True),
            ("per container with 1 GB RAM and your disk<sup><a>1</a></sup>", True),
            ("per container with 1 GB RAM and your disk<sup>b,c</sup>", True),
            ("per container with 1 GB RAM<sup>1</sup> and your disk", True),
            ("per container with 1 GB RAM and 2 CPUs<sup>b,c</sup>", True),
            ("per container with 10<sup>6</sup> rows", True),
            ("per session<sup>b,c</sup>", True),
            ("Per session with volume discounts our enterprise customers also negotiate directly<sup>1</sup>", False),
            ("per 1M<b>b</b>", True),
        ],
    )
    def test_unit_block_is_rejected_in_every_layout(self, layout, unit, is_unit):
        name = "GPT-6.2 Sol"
        with patch("scraper.providers.openai.get_page_text", return_value=layout.format(name=name, unit=unit)):
            model = _find(openai.scrape(), name)
        assert (model.price_in, model.price_out) == (openai._FALLBACKS[name] if is_unit else (3.10, 15.10))
        assert model.scrape_status == ("fallback" if is_unit else "success")

    # 標準の単位の後ろにある、別のセルやブロックの語を、単位の続きと読まないこと。
    @pytest.mark.parametrize("note", ["", "<sup>1</sup>"])
    @pytest.mark.parametrize("text", ["Image input supported", "Requests", "B", "onth"])
    @pytest.mark.parametrize(
        "row",
        [
            "<tr><td>{name}</td><td>{field} / 1M{note}</td><td>{text}</td></tr>",
            "<tr><td>{name}</td><th>{field} / 1M{note}</th><th>{text}</th></tr>",
            "<div><div>{name} {field} / 1M{note}</div><div>{text}</div></div>",
            "<dl><dt>{name}</dt><dd>{field} / 1M{note}</dd><dd>{text}</dd></dl>",
        ],
        ids=["td", "th", "div", "dd"],
    )
    def test_unit_does_not_continue_into_the_next_cell_or_block(self, row, text, note):
        name = "GPT-6.2 Sol"
        page = "".join(
            row.format(name=name, field=field, note=note, text=text) for field in ("Input: $3.10", "Output: $15.10")
        )
        with patch("scraper.providers.openai.get_page_text", return_value=page):
            model = _find(openai.scrape(), name)
        assert (model.price_in, model.price_out) == (3.10, 15.10)
        assert model.scrape_status == "success"

    # 同じセルの中なら、インラインのタグを挟んでも単位の続きと読むこと。
    @pytest.mark.parametrize("unit", ["1M <b>images</b>", "1M<span> images</span>", "1M<sup>1</sup> <b>images</b>", "1<b>M</b>B"])
    def test_unit_continues_across_inline_tags_in_a_cell(self, unit):
        name = "GPT-6.2 Sol"
        page = "".join(
            f"<tr><td>{name}</td><td>{field} / {unit}</td><td>Text</td></tr>" for field in ("Input: $3.10", "Output: $15.10")
        )
        with patch("scraper.providers.openai.get_page_text", return_value=page):
            model = _find(openai.scrape(), name)
        assert (model.price_in, model.price_out) == openai._FALLBACKS[name]
        assert model.scrape_status == "fallback"

    # 標準の単位に注記が付いていても、後ろのラベルが別の欄を指す価格は採用しないこと。
    @pytest.mark.parametrize("note", ["", "<sup>1</sup>", "<sup>b</sup>", "<sup><a>b</a></sup>", "<sup>b,c</sup>", "<sup>*</sup>"])
    def test_label_after_annotated_unit_names_the_field(self, note):
        name = "GPT-6.2 Sol"
        page = f"<p>{name} input: $15.10 / 1M{note} output</p><p>{name} output: $3.10 / 1M{note} input</p>"
        with patch("scraper.providers.openai.get_page_text", return_value=page):
            model = _find(openai.scrape(), name)
        assert (model.price_in, model.price_out) == openai._FALLBACKS[name]
        assert model.scrape_status == "fallback"

    # 長い条件や、途中にタグが続く単位名でも、読み方が分岐して後戻りが増え続けないこと。
    @pytest.mark.parametrize(
        "unit",
        [
            "per session" + " with 1 GB" * 400 + " &",
            "per session with" + " word" * 2000 + " &",
            "per " + "s<b></b>" * 2000 + " &",
            "per agent " + "<b>s</b>" * 2000 + " &",
            "per session with 1 GB" + "<sup>1</sup>" * 1000 + " &",
            "per session with 1 GB<sup>" + "1, " * 1000 + " &",
            "per session with" + " 1,024 1024 x 1024 px" * 500 + " &",
            "per session with" + " at 1024x1024 2" * 500 + " &",
        ],
        ids=["conditions", "words", "one-word-tags", "noun-tags", "condition-notes", "note-list", "numbers", "dimensions"],
    )
    def test_long_unit_blocks_do_not_backtrack(self, unit):
        name = "GPT-6.2 Sol"
        page = self._UNIT_LAYOUTS[0].format(name=name, unit=unit)
        with patch("scraper.providers.openai.get_page_text", return_value=page):
            openai.scrape()  # 正規表現のコンパイル時間を計測に含めない。
            started = time.perf_counter()
            openai.scrape()
        assert time.perf_counter() - started < 2.0

    # 入れ子の sup が続いても、注記の読み方が分岐して指数的に後戻りしないこと。
    @pytest.mark.parametrize("note", ["<sup><sup>1</sup></sup>", "<sup><b><sup>a</sup></b></sup>"])
    def test_nested_sup_notes_do_not_backtrack_exponentially(self, note):
        name = "GPT-6.2 Sol"

        def scrape(own):
            with patch("scraper.providers.openai.get_page_text", return_value=own.format(name=name, notes=note * 40)):
                return _find(openai.scrape(), name)

        scrape("")  # 正規表現のコンパイル時間を計測に含めない。
        started = time.perf_counter()
        standard = scrape("<div>{name}</div><div>Input: $3.10{notes}</div><p>{name} output: $15.10{notes} / 1M tokens</p>")
        other_unit = scrape("<div>{name}</div><div>Input: $1.05{notes} per hour</div><p>{name} output $19.00</p>")
        next_block = scrape("<p>{name} input $9.00</p><div>{name}</div><div>Output: $1.05</div><div>{notes} per hour{notes}</div>")
        assert time.perf_counter() - started < 2.0
        assert (standard.price_in, standard.price_out, standard.scrape_status) == (3.10, 15.10, "success")
        assert other_unit.scrape_status == next_block.scrape_status == "fallback"

    # 桁区切りのある価格は、全体を読むか fallback にし、先頭の桁だけを採用しないこと。
    @pytest.mark.parametrize(
        ("own", "expected"),
        [
            ("<p>{name} input: $1,250.00 / 1M tokens</p><p>{name} output: $1,500</p>", (1250.0, 1500.0)),
            ("<p>{name} $1,250 / 1M input</p><p>{name} output: $19.00</p>", (1250.0, 19.0)),
            ("<p>Input $1,250.50 {name}</p><p>Output $1,500.00 {name}</p>", (1250.5, 1500.0)),
            ("<p>{name} input: $1050.00 / 1M tokens</p><p>{name} output: $19.00</p>", (1050.0, 19.0)),
            # 句読点のカンマは価格に含めない。
            ("<p>{name} input: $3.10, billed monthly</p><p>{name} output: $15.10,</p>", (3.10, 15.10)),
            ("<p>{name} input: $3,billed monthly</p><p>{name} output: $15.10</p>", (3.0, 15.10)),
            # 桁区切りとして読めない並び、上限を超える価格、別の区分や単位の価格。
            ("<p>{name} input: $1,25 / 1M tokens</p><p>{name} output: $19.00</p>", None),
            ("<p>{name} input: $1,2500 / 1M tokens</p><p>{name} output: $19.00</p>", None),
            ("<p>{name} input: $1,250,000 / 1M tokens</p><p>{name} output: $19.00</p>", None),
            ("<p>{name} input: $9.00</p><p>{name} output: $1,250,00</p>", None),
            ("<p>{name} input: $1,250.00 Batch</p><p>{name} output: $19.00</p>", None),
            ("<p>{name} input: $1,250.00 / 1K tokens</p><p>{name} output: $19.00</p>", None),
        ],
    )
    def test_grouped_price_is_read_whole_or_rejected(self, own, expected):
        name = "GPT-6.2 Sol"
        with patch("scraper.providers.openai.get_page_text", return_value=own.format(name=name)):
            model = _find(openai.scrape(), name)
        assert (model.price_in, model.price_out) == (expected or openai._FALLBACKS[name])
        assert model.scrape_status == ("success" if expected else "fallback")

    # 片方の価格が無いとき、別の欄のラベルが付いた価格で補わないこと。
    @pytest.mark.parametrize(
        "own",
        [
            "<div>{name}</div><div>Input: $2.10</div><div>{name} Output: TBD</div><div>Cached input: $0.21</div>",
            "<p>{name} input: $2.10</p><p>{name} Output: TBD, Cached: $0.21</p>",
            "<p>{name} $2.10 / 1M input</p><p>{name} Output: TBD Input: $2.10</p>",
            "<table><tr><td>{name}</td><td>Output</td><td>TBD</td><td>Input</td><td>$2.10</td></tr></table>"
            "<p>{name} $2.10 / 1M input</p>",
            "<p>Input $2.10 {name}</p><p>Output TBD Cached input $0.21 {name}</p>",
            # ラベルが金額の後ろにある並び。
            "<p>{name} $2.10 / 1M input</p><p>{name} Output: TBD, $2.10 / 1M tokens input</p>",
            "<p>{name} $2.10 / 1M input</p><p>{name} Output: TBD, $0.21 per million cached input tokens</p>",
            "<p>Input $2.10 {name}</p><p>Output TBD, $2.10 / 1M input {name}</p>",
            "<p>{name} Input: TBD, $10.10 / 1M tokens output</p><p>{name} output: $10.10</p>",
            "<p>{name} Input: TBD, $0.21 / 1M cached input</p><p>{name} output: $10.10</p>",
            "<p>{name} Input: TBD, $0.21 / 1M cached</p><p>{name} output: $10.10</p>",
            # 後ろのラベルは、コロンがあっても金額が続かなければ、手前の価格のもの。
            "<p>{name} $2.10 / 1M input</p><p>{name} Output: TBD, $2.10 / 1M input: standard</p>",
            "<p>{name} $2.10 / 1M input</p><p>{name} Output: TBD, $2.10 / 1M tokens input (text): TBD</p>",
            "<p>{name} Input: TBD, $10.10 / 1M output: standard</p><p>{name} output: $10.10</p>",
            "<p>{name} Input: TBD, $0.21 / 1M cached input: standard</p><p>{name} output: $10.10</p>",
            "<p>{name} $2.10 / 1M input</p><p>{name} Output: TBD, $2.10 / 1M input USD</p>",
            "<p>{name} $2.10 / 1M input</p><p>{name} Output: TBD, $2.10 / 1M input: USD $ TBD</p>",
            "<p>{name} $2.10 / 1M input</p><p>{name} Output: TBD, $2.10 / 1M input: (standard)</p>",
            "<p>{name} $2.10 / 1M input</p><p>{name} Output: TBD, $2.10 / 1M input: (text) $ TBD</p>",
            "<p>{name} Input: TBD, $10.10 / 1M output: (text) TBD</p><p>{name} output: $10.10</p>",
            # 後ろのラベルのコロン先読みは段落の終わりを越えて次段落の金額を借りない。
            "<p>{name} $2.10 / 1M input</p><p>{name} Output: TBD, $2.10 / 1M input:</p><p>$10.10</p>",
            "<p>{name} $2.10 / 1M input</p><p>{name} Output: TBD, $2.10 / 1M input: (text)</p><p>$10.10</p>",
            "<p>{name} Input: TBD, $10.10 / 1M output:</p><p>$2.10</p><p>{name} output: $10.10</p>",
            # モデル名と価格の間に、別の節の見出しがある。
            "<div>{name}</div><h2>Fees</h2><div>Input: $2.10</div><p>{name} output: $10.10</p>",
            "<div>{name}</div><h2>Fees</h2><div>$2.10 / 1M input</div><p>{name} output: $10.10</p>",
            "<h3>{name}</h3><h4 class=\"input\">Fine-tuning</h4><div>Input: $2.10</div><p>{name} output: $10.10</p>",
            "<h3>{name}</h3><h4>Input fees</h4><div>Input: $2.10</div><p>{name} output: $10.10</p>",
            "<h3>{name}</h3><h4>Input cost calculator</h4><div>Input: $2.10</div><p>{name} output: $10.10</p>",
            "<p>{name} input: $2.10</p><div>{name}</div><h2>Fees</h2><div>Output: $10.10</div>",
            # 標準の単位で始まっても、ほかの語が続く見出しと、別の単位の見出しは、別の節。
            "<div>{name}</div><h3>1M tokens free</h3><div>Input: $2.10</div><p>{name} output: $10.10</p>",
            "<div>{name}</div><h3>1M token context</h3><div>Input: $2.10</div><p>{name} output: $10.10</p>",
            "<div>{name}</div><h3>Get 1M tokens</h3><div>Input: $2.10</div><p>{name} output: $10.10</p>",
            "<div>{name}</div><h3>1M</h3><div>Input: $2.10</div><p>{name} output: $10.10</p>",
            "<div>{name}</div><h3>1M</h3><h3>Tokens</h3><div>Input: $2.10</div><p>{name} output: $10.10</p>",
            "<div>{name}</div><h3>1M requests</h3><div>Input: $2.10</div><p>{name} output: $10.10</p>",
            "<div>{name}</div><h3>1K tokens</h3><div>Input: $2.10</div><p>{name} output: $10.10</p>",
            "<div>{name}</div><h3>128M tokens</h3><div>Input: $2.10</div><p>{name} output: $10.10</p>",
            "<p>{name} input: $2.10</p><div>{name}</div><h3>1M tokens free</h3><div>Output: $10.10</div>",
            # 通貨の表記で始まっても、同じ見出しの中に金額が続かなければ、別の節。
            "<div>{name}</div><h3>USD pricing guide</h3><div>Input: $2.10</div><p>{name} output: $10.10</p>",
            "<div>{name}</div><h3>US regions</h3><div>Input: $2.10</div><p>{name} output: $10.10</p>",
            "<div>{name}</div><h3>USD</h3><div>$2.10 / 1M input</div><p>{name} output: $10.10</p>",
            "<div>{name}</div><h3>EUR $</h3><div>Input: $2.10</div><p>{name} output: $10.10</p>",
            # 表示されない部分の価格。
            "<div>{name}</div><template><p>Input: $2.10</p></template><p>{name} output: $10.10</p>",
            "<div>{name}</div><template><template></template><p>Input: $2.10</p></template><p>{name} output: $10.10</p>",
            "<script type='x'>'{name} input: $2.10'</script><p>{name} output: $10.10</p>",
            "<style>/* {name} input: $2.10 */</style><p>{name} output: $10.10</p>",
            "<p>{name} input: $2.10</p><!-- <p>{name} output: $10.10</p> -->",
            # 表示されない見出しを除いても、表示される見出しは節の境界のまま。
            "<div>{name}</div><template><h2>A</h2></template><h2>Fees</h2><div>Input: $2.10</div><p>{name} output: $10.10</p>",
        ],
    )
    def test_missing_price_is_not_taken_from_another_field(self, own):
        name = "GPT-6.2 Sol"
        with patch("scraper.providers.openai.get_page_text", return_value=own.format(name=name)):
            model = _find(openai.scrape(), name)
        assert (model.price_in, model.price_out) == openai._FALLBACKS[name]
        assert model.scrape_status == "fallback"

    # 見出しだけが別単価の区分を示す節の価格は、標準価格として採用しないこと。
    _TIER_ROWS = "<p>{name} input: $1.05 / 1M tokens</p><p>{name} output: $5.05 / 1M tokens</p>"
    _OTHER_ROWS = "<p>GPT-5.4 input: $1.25</p><p>GPT-5.4 output: $7.50</p>"
    _STANDARD_ROWS = "<p>{name} input: $3.10 / 1M tokens</p><p>{name} output: $15.10 / 1M tokens</p>"

    @pytest.mark.parametrize(
        ("page", "expected"),
        [
            ("<h2>Batch</h2>" + _TIER_ROWS, None),
            ('<h2 class="t"><span>Flex</span> processing</h2>' + _TIER_ROWS, None),
            # 下位の見出しは、上位の見出しの区分を引き継ぐ。
            ("<h2>Priority</h2><h3>Flagship models</h3>" + _TIER_ROWS, None),
            ("<h2>Batch</h2>" + _TIER_ROWS + "<h2>Standard</h2>" + _STANDARD_ROWS, (3.10, 15.10)),
            ("<h2>Standard</h2>" + _STANDARD_ROWS + "<h2>Batch</h2>" + _TIER_ROWS, (3.10, 15.10)),
            ("<h2>Models</h2><h3>Batch</h3>" + _TIER_ROWS + "<h2>API</h2>" + _STANDARD_ROWS, (3.10, 15.10)),
            ("<h2>Standard, Batch and Flex</h2>" + _STANDARD_ROWS, (3.10, 15.10)),
            ('<h2 id="batch-and-flex">Pricing</h2>' + _STANDARD_ROWS, (3.10, 15.10)),
            # 除いた節の前にあるモデル名を、後ろの節の価格と結び付けない。
            ("<div>{name}</div><h2>Batch</h2>" + _TIER_ROWS
             + "<h2>Fees</h2><div>Input: $9.05</div><p>{name} output: $15.10</p>", None),
            # 区分の節を囲む要素が閉じたら、見出しのない後ろのブロックは標準価格。
            ("<section><h2>Batch</h2>" + _TIER_ROWS + "</section><div>" + _STANDARD_ROWS + "</div>", (3.10, 15.10)),
            ("<section><h2>Batch</h2>" + _TIER_ROWS + "</section><div><h3>Models</h3>" + _STANDARD_ROWS + "</div>",
             (3.10, 15.10)),
            ("<div><div><h2>Batch</h2><p>Half price</p></div><div>" + _TIER_ROWS + "</div></div>" + _STANDARD_ROWS,
             (3.10, 15.10)),
            ("<ul><li><h3>Flex</h3>" + _TIER_ROWS + "</li><li>" + _STANDARD_ROWS + "</li></ul>", (3.10, 15.10)),
            ("<div>{name}</div><div><h2>Batch</h2>" + _TIER_ROWS
             + "</div><div>Input: $9.05</div><p>{name} output: $15.10</p>", None),
            # 節の途中の要素・スクリプト・コメント・下位の区分は、節の終わりではない。
            ("<section><h2>Batch</h2><div>" + _OTHER_ROWS + "</div><div>" + _TIER_ROWS + "</div></section>", None),
            ("<section><h2>Batch</h2>" + _OTHER_ROWS + "<script>'</section>'</script><!-- </section> -->" + _TIER_ROWS
             + "</section>", None),
            ("<h2>Batch</h2><h3>Flex</h3>" + _OTHER_ROWS + "<h3>Models</h3>" + _TIER_ROWS, None),
            # 価格を含まずに閉じた要素は、見出しの飾りで、節はまだ続いている。
            ("<div><h2>Batch</h2><p>Input and output from $1</p></div><div>" + _TIER_ROWS + "</div>", None),
            ("<div><h2>Batch</h2><p>$1 instead of $2</p></div><div>" + _TIER_ROWS + "</div>", None),
            ("<section><h2>Batch</h2></section>" + _TIER_ROWS, None),
            # 入力と出力をまとめて述べる説明文は、それぞれの価格ではない。
            ("<div><h2>Batch</h2><p>Input and output cost $1 instead of $2</p></div><div>" + _TIER_ROWS + "</div>", None),
            ("<div><h2>Batch</h2><p>Save on input and output: $1 off every $2</p></div><div>" + _TIER_ROWS + "</div>",
             None),
            ("<div><h2>Batch</h2><p>Input/output from $1, was $2</p></div><div>" + _TIER_ROWS + "</div><h2>Standard</h2>"
             + _STANDARD_ROWS, (3.10, 15.10)),
            ("<div><h2>Batch</h2><p>Was $4, now $2 for input &amp; output</p></div><div>" + _TIER_ROWS + "</div>", None),
            ("<section><h2>Batch</h2><p>Input and output cost $1 instead of $2</p></section><div>" + _TIER_ROWS + "</div>",
             None),
            ("<div><h2>Batch</h2><p><b>Cached</b> input: $0.10, output: $5.05</p></div><div>" + _TIER_ROWS + "</div>",
             None),
            # キャッシュの欄は、"Cache" でも "Cached" でも、標準の入力の価格ではない。
            ("<div><h2>Batch</h2><p>Cached input: $0.10</p><p>Output: $5.05</p></div><div>" + _TIER_ROWS + "</div>", None),
            ("<div><h2>Batch</h2><p>Cache input: $0.10</p><p>Output: $5.05</p></div><div>" + _TIER_ROWS + "</div>", None),
            ("<div><h2>Batch</h2><p><b>Cache</b> input: $0.10, output: $5.05</p></div><div>" + _TIER_ROWS
             + "</div><h2>Standard</h2>" + _STANDARD_ROWS, (3.10, 15.10)),
            # "Non-cache" は、キャッシュの欄ではなく標準の入力の価格。
            ("<div><h2>Batch</h2><p>Non-cache input: $1.05</p><p>Output: $5.05</p></div>" + _STANDARD_ROWS, (3.10, 15.10)),
            ("<div><h2>Batch</h2><p>No cache input: $1.05</p><p>Output: $5.05</p></div>" + _STANDARD_ROWS, (3.10, 15.10)),
            ("<div><h2>Batch</h2><p>Without cache input: $1.05</p><p>Output: $5.05</p></div>" + _STANDARD_ROWS,
             (3.10, 15.10)),
            ("<div><h2>Batch</h2><p>Input and output: $1</p><p>$2 / 1M tokens</p></div><div>" + _TIER_ROWS + "</div>",
             None),
            ("<div><h2>Batch</h2><p>Save up to $2</p><p>Input and output: $1</p></div><div>" + _TIER_ROWS + "</div>", None),
            ("<div><h2>Batch</h2><p>Output costs $1 per input, was $2</p></div><div>" + _TIER_ROWS + "</div>", None),
            ("<div><h2>Batch</h2><div>$1</div><div>$2</div></div><div>" + _TIER_ROWS + "</div>", None),
            # 節が、行・見出しと価格の列・価格が先の並びのどれで価格を示していても、要素が閉じれば終わる。
            ("<div><h2>Batch</h2><div>{name}</div><div>$1.05 / 1M input</div><div>$5.05 / 1M output</div></div>"
             + _STANDARD_ROWS, (3.10, 15.10)),
            ("<div><h2>Batch</h2><p>{name} <b>$</b>1.05&nbsp;/ 1M <i>input</i>, $5.05 / 1M output</p></div>"
             + _STANDARD_ROWS, (3.10, 15.10)),
            ("<div><h2>Batch</h2><div>Input (text) price</div><div>$1.05</div><div>Output per 1M tokens is US$5.05</div>"
             "</div>" + _STANDARD_ROWS, (3.10, 15.10)),
            ("<div><h2>Batch</h2><table><tr><th>Model</th><th>Input</th><th>Cached input</th><th>Output</th></tr>"
             "<tr><td>{name}</td><td>$1.05</td><td>$0.10</td><td>$5.05</td></tr></table></div>" + _STANDARD_ROWS,
             (3.10, 15.10)),
            # スクリプト・スタイル・テンプレート・コメントの中の価格は、節の価格ではない。
            ("<div><h2>Batch</h2><script type='x'>'Input $1 <b>Output</b> $2'</script></div><div>" + _TIER_ROWS + "</div>",
             None),
            ("<div><h2>Batch</h2><style>/* Input $1 Output $2 */</style></div><div>" + _TIER_ROWS + "</div>", None),
            ("<div><h2>Batch</h2><template><p>Input $1</p><p>Output $2</p></template></div><div>" + _TIER_ROWS + "</div>",
             None),
            ("<div><h2>Batch</h2><noscript><p>Input $1</p><p>Output $2</p></noscript></div><div>" + _TIER_ROWS + "</div>",
             None),
            ("<div><h2>Batch</h2><noscript><p>Input $1</p><p>Output $2</p></noscript></div><div>"
             + _TIER_ROWS + "</div><h2>Standard</h2>" + _STANDARD_ROWS, (3.10, 15.10)),
            ("<div><h2>Batch</h2><!-- <p>Input $1</p><p>Output $2</p> --></div><div>" + _TIER_ROWS + "</div>", None),
            ("<div><h2>Batch</h2><script>'Input $1'</script>" + _TIER_ROWS + "</div>" + _STANDARD_ROWS, (3.10, 15.10)),
            # hidden 属性の要素とその中身は表示されないため、節の境界判定に含めず Standard 価格を選ぶ。
            ("<div><h2>Batch</h2><div hidden><p>Input $1</p><p>Output $2</p></div></div><div>"
             + _TIER_ROWS + "</div>", None),
            ("<div><h2>Batch</h2><div hidden><p>Input $1</p><p>Output $2</p></div></div><div>"
             + _TIER_ROWS + "</div><h2>Standard</h2>" + _STANDARD_ROWS, (3.10, 15.10)),
            ('<div><h2>Batch</h2><section hidden="until-found"><div><p>Input $1</p><p>Output $2</p></div></section>'
             "</div><div>" + _TIER_ROWS + "</div><h2>Standard</h2>" + _STANDARD_ROWS, (3.10, 15.10)),
            ("<div hidden><h2>Batch</h2>" + _TIER_ROWS + "</div><div>" + _STANDARD_ROWS + "</div>", (3.10, 15.10)),
            ('<div><h2>Batch</h2><div data-hidden="false">' + _TIER_ROWS + "</div></div>" + _STANDARD_ROWS,
             (3.10, 15.10)),
            # 引用符付き属性内の `>` に続く擬似価格は節の価格とみなさず、実テキストの価格は認識する。
            ('<div><h2>Batch</h2><span title="a > Input $1 Output $2">Half price</span></div><div>'
             + _TIER_ROWS + "</div>", None),
            ("<section><h2>Batch</h2><div data-tip='a > Input $1 Output $2'>Half price</div></section><div>"
             + _TIER_ROWS + "</div>", None),
            ('<div><h2>Batch</h2><p data-tip="a > b">Input $1 Output $2</p></div>' + _STANDARD_ROWS, (3.10, 15.10)),
            # 見出しと一部の価格だけを囲む div が閉じても、区分の節は、それを囲む要素が閉じるまで続く。
            ("<section><div><h2>Batch</h2>" + _OTHER_ROWS + "</div><div>" + _TIER_ROWS + "</div></section>", None),
            ("<section><div><h2>Batch</h2>" + _OTHER_ROWS + "</div><div>" + _TIER_ROWS + "</div></section><div>"
             + _STANDARD_ROWS + "</div>", (3.10, 15.10)),
            ("<div><div><h2>Batch</h2>" + _OTHER_ROWS + "</div><div>" + _TIER_ROWS + "</div></div>" + _STANDARD_ROWS,
             (3.10, 15.10)),
            ("<ul><li><div><h3>Flex</h3>" + _OTHER_ROWS + "</div>" + _TIER_ROWS + "</li><li>" + _STANDARD_ROWS
             + "</li></ul>", (3.10, 15.10)),
            ("<section><h4>New</h4><script>'<h1>Input $1 Output $2</h1>'</script><div><h2>Batch</h2>" + _OTHER_ROWS
             + "</div>" + _TIER_ROWS + "</section>" + _STANDARD_ROWS, (3.10, 15.10)),
            ("<section><h2>Batch</h2>" + _OTHER_ROWS + "<div><h2>Flex</h2>" + _OTHER_ROWS + "</div>" + _TIER_ROWS
             + "</section>" + _STANDARD_ROWS, (3.10, 15.10)),
            # 外側の要素が、別の見出しや標準価格で始まる場合は、区分の節ではない。
            ("<section><h2>Pricing</h2><div><h3>Batch</h3>" + _TIER_ROWS + "</div>" + _STANDARD_ROWS + "</section>",
             (3.10, 15.10)),
            ("<section>" + _OTHER_ROWS + "<div><h2>Batch</h2>" + _TIER_ROWS + "</div>" + _STANDARD_ROWS + "</section>",
             (3.10, 15.10)),
            ("<div><section><h2>Batch</h2>" + _TIER_ROWS + "</section>" + _STANDARD_ROWS + "</div>", (3.10, 15.10)),
        ],
    )
    def test_tier_section_is_not_standard(self, page, expected):
        name = "GPT-6.2 Sol"
        with patch("scraper.providers.openai.get_page_text", return_value=page.format(name=name)):
            model = _find(openai.scrape(), name)
        assert (model.price_in, model.price_out) == (expected or openai._FALLBACKS[name])
        assert model.scrape_status == ("success" if expected else "fallback")

    @pytest.mark.parametrize(
        ("snippet", "expected"),
        [
            ('<span title="a > Input $1 Output $2">Half price</span>', False),
            ("<div data-tip='a > Input $1 Output $2'>Half price</div>", False),
            ('<p data-tip="a > Input $1 Output $2">Note</p>', False),
            ('<div data-tip="a > b">Input $1 Output $2</div>', True),
            ("<p>Input $1 Output $2</p>", True),
            ("Input $1 Output $2", True),
            ("<p>Cached input $1 Output $2</p>", False),
            ("<p>Cache input $1 Output $2</p>", False),
            ("<p>Cache input $1 Input $3 Output $2</p>", True),
            ("<p>Non-cache input $1 Output $2</p>", True),
            ("<p>Non-cached input $1 Output $2</p>", True),
            ("<p>Non cached input $1 Output $2</p>", True),
            # インラインのタグの位置に入る空白で、ハイフンの前後が離れる。
            ("<p>Non-<b>cache</b> input $1 Output $2</p>", True),
            ("<p><b>Non</b>-cached input $1 Output $2</p>", True),
            ("<p><b>Non</b>-<b>cached</b> input $1 Output $2</p>", True),
            ("<p>Input (<b>non</b>-<b>cached</b>): $1 Output $2</p>", True),
            ("<p>No cache input $1 Output $2</p>", True),
            ("<p>No-<b>cached</b> input $1 Output $2</p>", True),
            ("<p>Without cache input $1 Output $2</p>", True),
            ("<p>Without <b>cached</b> input $1 Output $2</p>", True),
            ("<p>Volcano cache input $1 Output $2</p>", False),
            ("<p><b>Cached</b> input $1 Output $2</p>", False),
            ("<p>-<b>cache</b> input $1 Output $2</p>", False),
        ],
    )
    def test_has_rates_ignores_quoted_attribute_gt(self, snippet, expected):
        assert openai._has_rates(snippet) is expected

    @pytest.mark.parametrize(
        "layout",
        [
            "Input {note}: $1 Output: $2",
            "<p>Input {note} $1 / 1M tokens</p><p>Output $2 / 1M tokens</p>",
            "$1 / 1M {note} input, $2 / 1M output",
            "<table><tr><th>Input {note}</th><th>Output</th></tr><tr><td>$1</td><td>$2</td></tr></table>",
        ],
    )
    @pytest.mark.parametrize(
        ("note", "expected"),
        [
            ("(text)", True),
            ("(non-cached)", True),
            ("(uncached)", True),
            ("(no cache)", True),
            ("(without caching)", True),
            ("(cached)", False),
            ("(Cached)", False),
            ("(cache hit)", False),
            ("(text, cached)", False),
        ],
    )
    def test_has_rates_ignores_cached_qualifier(self, layout, note, expected):
        assert openai._has_rates(layout.format(note=note)) is expected

    # 前後に別モデルがあっても、自分のレコードの価格は取得できること。
    @pytest.mark.parametrize("name", ["GPT-6.3 Astra", "GPT-6.2 Astra", "GPT-6.2 Sol", "GPT-6.1 Terra"])
    @pytest.mark.parametrize(
        "own",
        [
            "<p>{name} $3.10 / 1M tokens input</p><p>{name} output cost is $15.10</p>",
            "<p>{name} $3.10 per million tokens input</p><p>{name} output $15.10</p>",
            "<p>Input $3.10 {name}</p><p>Output $15.10 {name}</p>",
            "<tr><td>Input</td><td>$3.10</td><td>{name}</td></tr>"
            "<tr><td>Output</td><td>$15.10</td><td>{name}</td></tr>",
            "<div>{name}</div><div>$3.10 / 1M input</div><div>{name} output $15.10<br>GPT-5.2 TBD</div>",
            # 同じブロックで同じモデル名が繰り返されても、価格は自分のもの。
            "<p>{name} $3.10 / 1M input, {name} output $15.10</p>",
            "<p>{name} output $15.10, {name} $3.10 / 1M input</p>",
            "<p>Input $3.10 {name}, Output $15.10 {name}</p>",
            # ラベルが価格より前にある並び。cached の価格は標準入力として扱わない。
            "<p>{name} Input: $3.10 / 1M tokens Cached input: $0.31 / 1M tokens</p>"
            "<p>{name} output $15.10</p>",
            "<div>{name}</div><div>Input: $3.10</div><div>Cached input: $0.31</div>"
            "<div>{name} output: $15.10</div>",
            # `;` で区切られた別モデルのレコードは、手前の完全なレコードの価格を無効にしない。
            "<p>{name} $3.10 / 1M input, {name} output $15.10; GPT-5.4 $2.60 / 1M input, GPT-5.4 output $15.60</p>",
            "<p>{name} input: $3.10; GPT-5.4 input: $2.60</p><p>{name} output: $15.10; GPT-5.4 output: $15.60</p>",
            # 100 万トークン単位の表記ゆれ。
            "<p>{name} input: $3.10 / million tokens</p><p>{name} output: $15.10 / 1 million tokens</p>",
            "<p>{name} input: $3.10/MTok</p><p>{name} output: $15.10 per 1,000,000 tokens</p>",
            "<p>{name} input: $3.10&nbsp;/&nbsp;1M tokens</p><p>{name} output (per 1M tokens): $15.10</p>",
            # 価格の後ろの区分名が、次の欄のラベルである並び。
            "<p>{name} input: $3.10 / 1M tokens Batch input: $1.55 / 1M tokens</p>"
            "<p>{name} output: $15.10 / 1M tokens Batch: $7.55</p>",
            # 区分が cached の欄に付いている並び。
            "<p>{name} input: $3.10 / 1M tokens, Cached input (Batch): $0.31</p><p>{name} output: $15.10</p>",
            # `/` は単位だけでなく、入力と出力の区切りにも使われる。
            "<p>{name} input $3.10 / output</p><p>{name} output $15.10 / input</p>",
            # 価格の単位ではない `/` と per。
            "<p>{name} (text/image) input: $3.10 / 1M tokens</p><p>{name} (text/image) output: $15.10 / 1M tokens</p>",
            "<p>{name} input: $3.10 / 1M tokens (text/image)</p>"
            "<p>{name} output: $15.10 / 1M tokens, 60 requests per minute</p>",
            # 単位や区分が、後ろの別レコードにだけ付いている並び。
            "<p>{name} input: $3.10</p><p>{name} output: $15.10</p><p>Batch and Flex are billed per 1K tokens</p>",
            # 出力の手前にある、金額のない入力・cached のラベル。
            "<p>{name} input: $3.10</p><p>{name} cached input TBD, output: $15.10</p>",
            # 出力の単位の後ろに、次の欄の入力ラベルが続く並び。
            "<p>{name} output: $15.10 / 1M tokens Input: $3.10 / 1M tokens</p><p>{name} input: $3.10</p>",
            "<table><tr><td>{name}</td><td>Output</td><td>$15.10 / 1M tokens</td><td>Input</td><td>$3.10</td></tr></table>"
            "<p>{name} input: $3.10</p>",
            # 入力の単位の後ろに、次の欄のラベルが続く並び。
            "<p>{name} input: $3.10 / 1M tokens Output: $15.10</p><p>{name} output: $15.10</p>",
            "<p>{name} input: $3.10 / 1M tokens Cached input (Batch): $0.31</p><p>{name} output: $15.10</p>",
            "<p>{name} input: $3.10 / 1M tokens cached $0.31</p><p>{name} output: $15.10</p>",
            # 区分名が、価格とは別の後ろのブロックにある並び。
            "<div>{name} input: $3.10 / 1M tokens</div><div>Batch processing is available</div>"
            "<div>{name} output: $15.10 / 1M tokens</div><h3>Priority</h3>",
            "<div>{name}</div><div>Input: $3.10</div><div>Flex processing is available</div>"
            "<div>{name}</div><div>Output: $15.10</div><ul><li>Batch API</li></ul>",
            # 単位が、価格とは別の後ろのブロックの説明や価格に付いている並び。
            "<div>{name}</div><div>Input: $3.10</div><div>Per image pricing is separate</div>"
            "<div>{name} output: $15.10</div><div>Per image: $0.04</div>",
            "<div>Input $3.10 {name}</div><div>Per request fees apply</div>"
            "<div>Output $15.10 {name}</div><div>/ 1K requests: $5.00</div>",
            # モデル名や欄のラベルが見出しになっている並び。
            "<h3>{name}</h3><div>Input: $3.10</div><h3>{name}</h3><div>Output: $15.10</div>",
            "<h3>{name}</h3><h4>Input</h4><div>$3.10</div><h3>{name}</h3><h4><b>Output</b> tokens</h4><div>$15.10</div>",
            "<h2>{name}</h2><h3>Price</h3><div>Input:</div><div>$3.10 / 1M tokens</div>"
            "<h2>{name}</h2><h3>Pricing per 1M tokens</h3><div>Output:</div><div>$15.10</div>",
            "<h2>{name}</h2><h3>Input: $3.10</h3><h2>{name}</h2><h3>Output</h3><h4>$15.10</h4>",
            # 次の欄のラベルと金額が、ブロックで分かれている並び。
            "<p>{name} input: $3.10</p><div>{name} output: $15.10 / 1M tokens Input:</div><div>$3.10</div>",
            # 欄の見出しに cost が付いている並び。
            "<h3>{name}</h3><h4>Input cost</h4><div>$3.10</div><h3>{name}</h3><h4>Output <b>costs</b></h4><div>$15.10</div>",
            "<h3>{name}</h3><h4>Cost per 1M tokens</h4><div>Input: $3.10</div><h3>{name}</h3><h4>Cost</h4><div>Output: $15.10</div>",
            # 見出しの金額に、通貨の表記が付いている並び。
            "<h3>{name}</h3><h4>Input USD $3.10</h4><h3>{name}</h3><h4>Output <b>USD</b>&nbsp;<i>$15.10</i></h4>",
            "<h3>{name}</h3><h4>Input cost US$3.10</h4><h3>{name}</h3><h4>Output</h4><h5>USD $15.10</h5>",
            # 単位で始まる見出しでも、ほかの語が続けば、価格の単位ではない。
            "<h3>{name}</h3><div>Input: $3.10</div><h4>Per image pricing</h4>"
            "<h3>{name}</h3><div>Output: $15.10</div><h4>Per hour pricing is separate</h4>",
            "<h3>{name}</h3><div>Input: $3.10</div><h4>per 1M tokens</h4>"
            "<h3>{name}</h3><div>Output: $15.10</div><h4>/ 1M tokens</h4>",
            # 標準の単位だけの見出し。
            "<h3>{name}</h3><h4>1M tokens</h4><div>Input: $3.10</div><h3>{name}</h3><h4>1M tokens</h4><div>Output: $15.10</div>",
            "<h3>{name}</h3><h4><b>1</b> million&nbsp;tokens </h4><div>$3.10 / 1M input</div>"
            "<h3>{name}</h3><h4>1,000,000 <i>tokens</i></h4><div>Output: $15.10</div>",
            "<h3>{name}</h3><h4>1 MTok</h4><div>Input: $3.10</div><h3>{name}</h3><h4>One million tokens</h4><div>Output: $15.10</div>",
            "<h3>{name}</h3><h4>Input 1M tokens</h4><div>$3.10 input</div><h3>{name}</h3><h4>MTok</h4><div>Output: $15.10</div>",
            # 次の欄の金額で、$ と数字の間にタグや空白がある並び。
            "<p>{name} input: $3.10 / 1M tokens Output: $<b>15.10</b></p><p>{name} output: $15.10</p>",
            "<p>{name} input: $3.10 / 1M tokens Cached input: <b>$</b> 0.31</p><p>{name} output: $15.10</p>",
            "<p>{name} output: $15.10 / 1M tokens Input (text) $&nbsp;<span>3.10</span></p><p>{name} input: $3.10</p>",
            # 次の欄の金額に、通貨の表記が付いている並び。
            "<p>{name} input: $3.10 / 1M tokens Output: USD $15.10</p><p>{name} output: $15.10</p>",
            "<p>{name} output: $15.10 / 1M tokens Input USD: US$3.10</p><p>{name} input: $3.10</p>",
            "<p>{name} input: $3.10 / 1M tokens Cached input <b>USD</b>&nbsp;$0.31</p><p>{name} output: $15.10</p>",
            "<p>{name} input: $3.10 / 1M tokens Batch: USD $1.55</p><p>{name} output: $15.10</p>",
            # 区分の金額で、$ と数字の間にタグや空白がある並び。
            "<p>{name} input: $3.10 / 1M tokens Batch: USD <b>$</b>&nbsp;1.55</p><p>{name} output: $15.10 Flex: $.75</p>",
            "<p>{name} input: $3.10 / 1M tokens Batch input: $<b>1.55</b></p><p>{name} output: $15.10</p>",
            "<p>{name} input: $3.10 / 1M tokens Batch:&nbsp;<b>USD</b> $1.55</p><p>{name} output: $15.10</p>",
            # 次の欄の金額が、括弧で囲まれている並び。
            "<p>{name} output: $15.10 / 1M tokens Input ($3.10)</p><p>{name} input: $3.10 / 1M tokens Output: ($.75)</p>",
            "<p>{name} output: $15.10 / 1M tokens Input USD: (USD $<b>3.10</b> )</p><p>{name} input: $3.10</p>",
            "<p>{name} input: $3.10 / 1M tokens Output (text) ( $1,015.10 / 1M tokens)</p><p>{name} output: $15.10</p>",
            "<p>{name} input: $3.10 / 1M tokens Cached input: (text) ($0.31 per million)</p><p>{name} output: $15.10</p>",
            # 括弧の中の単位に、注記が付いている並び。
            "<p>{name} output: $15.10 / 1M tokens Input ($3.10 / 1M<sup>b</sup> tokens)</p><p>{name} input: $3.10</p>",
            "<p>{name} input: $3.10 / 1M<sup>1</sup> Output ($15.10 / 1M<sup><a>b</a>, <a>c</a></sup>)</p><p>{name} output: $15.10</p>",
            # 新しい単位の名前で始まる説明文も、価格の単位ではない。
            "<div>{name}</div><div>Input: $3.10</div><div>Per session pricing</div>"
            "<div>{name} output: $15.10</div><div>Per day limits apply</div>",
            # 句読点で終わる説明文も同じ。
            "<div>{name}</div><div>Input: $3.10</div><div>Per image pricing is separate.</div>"
            "<div>{name} output: $15.10</div><div>Per hour. Limits apply.</div>",
            "<div>{name}</div><div>Input: $3.10</div><div>Per minute limits apply to requests.</div>"
            "<div>{name} output: $15.10</div><div>Per image. Once a month.</div>",
            # ハイフンでつながる語や注記があっても、説明文は価格の単位ではない。
            "<div>{name}</div><div>Input: $3.10</div><div>Per on-demand session pricing is separate</div>"
            "<div>{name} output: $15.10</div><div>Per-minute limits apply</div>",
            "<div>Input $3.10 {name}</div><div>Per image (1024x1024) pricing is separate</div>"
            "<div>Output $15.10 {name}</div><div>Per hour [1] limits apply</div>",
            # 条件付きや説明文の並びでも、独立した説明文・次欄のラベルは価格の単位ではない。
            "<div>{name}</div><div>Input: $3.10</div><div>Per session pricing is separate</div>"
            "<div>{name} output: $15.10</div><div>Per container with 1 GB RAM pricing is separate</div>",
            "<div>{name}</div><div>Input: $3.10</div><div>Per session with volume discounts is separate</div>"
            "<div>{name} output: $15.10</div><div>Per session with 1 GB RAM. Limits apply.</div>",
            "<div>{name}</div><div>Input: $3.10</div><div>Per session. With 1 GB RAM included.</div>"
            "<div>{name} output: $15.10</div><div>Per container with 1 GB RAM: $0.03</div>",
            # 条件が 2 つ以上続いても、説明文と、自分の金額を持つ次の欄のラベルは、価格の単位ではない。
            "<div>{name}</div><div>Input: $3.10</div><div>Per container with 1 GB RAM with 2 CPUs pricing is separate</div>"
            "<div>{name} output: $15.10</div><div>Per container with 1 GB RAM with 2 CPUs: $0.03</div>",
            "<div>Input $3.10 {name}</div><div>Per image with HD quality with alpha. Limits apply.</div>"
            "<div>Output $15.10 {name}</div><div>Per container with 1 GB RAM with 2 CPUs ($0.03)</div>",
            "<div>{name}</div><div>Input: $3.10</div>"
            "<div>Per session with volume discounts our enterprise customers also negotiate directly</div>"
            "<div>{name} output: $15.10</div>",
            # 注記の後ろに自分の金額がある単位は、次の欄のラベル。
            "<div>{name}</div><div>Input: $3.10</div><div>Per image (HD): $0.04</div>"
            "<div>{name} output: $15.10</div><div>Per image ($0.04)</div>",
            # 標準の単位と、その前後の注記。
            "<p>{name} input: $3.10 [1] / 1M tokens (text/image)</p><p>{name} output: $15.10<sup>1</sup> / 1M tokens</p>",
            "<div>{name}</div><div>Input: $3.10</div><div>per 1M tokens (text) [1]</div>"
            "<div>{name} output: $15.10*</div><div>/ 1M tokens (standard)</div>",
            # 次の欄のラベルの注記が、コロンの後ろにある並び。
            "<p>{name} output: $15.10 / 1M tokens Input: (text) $3.10</p><p>{name} input: $3.10</p>",
            "<p>{name} input: $3.10 / 1M tokens Output: <i>(text)</i> USD $15.10</p><p>{name} output: $15.10</p>",
            "<p>{name} input: $3.10 / 1M tokens Cached input (text): (short) $0.31</p><p>{name} output: $15.10</p>",
            # 表示されない部分の見出しは、節の境界ではない。
            "<div>{name}</div><template><h2>Fees</h2></template><div>Input: $3.10</div>"
            "<div>{name}</div><script>'<h2>Fees</h2>'</script><div>Output: $15.10</div>",
            "<div>{name}</div><style>/* <h2>Fees</h2> */</style><div>Input: $3.10</div>"
            "<div>{name}</div><!-- <h2>Fees</h2> --><div>Output: $15.10</div>",
            "<div>{name}</div><template><template><p>A</p></template><h2>Fees</h2></template><div>Input: $3.10</div>"
            "<p>{name} output: $15.10</p>",
            # 名前が似ているだけの要素は、表示される。
            "<style-guide><p>{name} input: $3.10</p></style-guide><style></style>"
            "<template-card><p>{name} output: $15.10</p></template-card><template></template>",
            # 整形用の空白は、価格を探す範囲を使い切らない。
            "<div>{name}</div>\n" + " " * 100 + "<div>Input: $3.10</div><p>{name} output:" + "&nbsp;" * 30 + "$15.10</p>",
            # 標準の 100 万トークン単価が td セル内にある場合は引き続き採用する。
            "<table><tr><td>{name}</td><td>Input</td><td>$3.10 / 1M tokens</td></tr>"
            "<tr><td>{name}</td><td>Output</td><td>$15.10 / 1M tokens</td></tr></table>",
            "<table><tr><td>{name}</td><td>Input</td><td>$3.10</td><td>/ 1M tokens</td></tr>"
            "<tr><td>{name}</td><td>Output</td><td>$15.10</td><td>/ 1M tokens</td></tr></table>",
        ],
        ids=[
            "per-1m", "per-million", "reverse", "reverse-row", "split-divs",
            "repeated-name", "repeated-name-output-first", "repeated-name-reverse",
            "label-first", "label-first-split-divs", "semicolon-neighbor", "semicolon-label-first",
            "unit-million", "unit-mtok", "unit-nbsp-and-label", "next-field-tier", "cached-field-tier", "slash-separator",
            "slash-before-label", "prose-after-unit",
            "next-record-tier-and-unit", "label-before-output", "input-label-after-output", "input-cell-after-output",
            "output-label-after-input", "cached-label-after-input", "cached-price-after-input",
            "later-block-tier", "later-block-tier-split-divs",
            "later-block-unit", "later-block-unit-reverse", "model-heading", "field-heading", "price-heading",
            "price-in-heading", "next-field-split-divs",
            "cost-heading", "cost-only-heading", "currency-heading", "currency-heading-cost", "later-heading-unit", "standard-unit-heading",
            "unit-only-heading", "unit-only-heading-tags", "unit-only-heading-mtok", "unit-only-heading-label",
            "next-output-tag-in-price", "next-cached-tag-in-price", "next-input-space-in-price",
            "next-output-currency", "next-input-currency", "next-cached-currency", "next-tier-currency",
            "next-tier-tag-in-price", "next-tier-input-tag-in-price", "next-tier-inline-tag",
            "next-input-parenthesized", "next-input-parenthesized-currency", "next-output-parenthesized-unit",
            "next-cached-parenthesized-note",
            "next-input-parenthesized-annotated-unit", "next-output-parenthesized-annotated-units",
            "later-block-session-prose", "later-block-prose-period", "later-block-prose-unit-period",
            "later-block-prose-hyphen", "later-block-prose-note",
            "later-block-prose-session-separate", "later-block-prose-condition-sentence", "later-block-prose-period-and-label",
            "later-block-conditions-and-label", "later-block-conditions-and-parenthesized-price", "later-block-long-condition",
            "later-block-noted-label",
            "standard-unit-note", "standard-unit-note-split-divs",
            "next-input-note-after-colon", "next-output-note-after-colon", "next-cached-notes",
            "hidden-heading-template-script", "hidden-heading-style-comment", "hidden-heading-nested-template",
            "similar-element-names", "formatting-whitespace", "td-standard-per-1m", "td-split-standard-per-1m",
        ],
    )
    def test_complete_record_keeps_own_prices(self, name, own):
        html = (
            "<p>GPT-5.5 $5.50 / 1M tokens input</p><p>GPT-5.5 output $31.50</p>"
            + own.format(name=name)
            + "<p>GPT-5.4 $2.60 / 1M tokens input</p><p>GPT-5.4 output $15.60</p>"
        )
        with patch("scraper.providers.openai.get_page_text", return_value=html):
            model = _find(openai.scrape(), name)
        assert (model.price_in, model.price_out) == (3.10, 15.10)
        assert model.scrape_status == "success"


# --------------------------------------------------------------------------- #
# Google AI（Google AI ページのみ抽出。Vertex は常に fallback）
# --------------------------------------------------------------------------- #
class TestGoogle:
    def test_uses_fallback_for_all_models(self):
        """Google AI / Vertex AI は常に _FALLBACKS(SSoT) を採用する（ライブ抽出は無効）。

        料金ページは TOC 重複・ラベル無し価格・1モデル複数価格併記のため正規表現抽出が
        構造的に不安定（実測で正しく取れるモデルが 0 件で、近傍の無関係な額を誤取得する）。
        誤値を静かに混入させるより、WebSearch 確定値の _FALLBACKS を決定論的に採用する。
        価格改定は月次で _FALLBACKS を更新して反映する。

        Argon（2026-11-30）/ Flash（2026-12-31）のプロモ価格期限到来後は _resolve_price が
        標準価格へ切り替えるため、両プロモが有効な日付に固定しないと本テストは期限後に失敗する。
        境界値検証は test_flash_promo_* / test_argon_promo_* が別途担う。
        """

        with patch("scraper.providers.google._today_utc", return_value=date(2026, 11, 30)):
            models = google.scrape()
        # _FALLBACKS の値は 7-tuple（[0]=price_in, [1]=price_out）
        assert len(models) == len(google._FALLBACKS)
        for m in models:
            # 非推奨エイリアスはルーティング先モデルの価格を採用する
            fb = google._FALLBACKS[google._FLASH_ALIAS_TARGETS.get(m.name, m.name)]
            assert m.price_in == fb[0]
            assert m.price_out == fb[1]
            assert m.scrape_status == "fallback"

    def test_does_not_fetch_network(self):
        """Verify that Google scraping does not fetch page content."""
        with patch("scraper.providers.google.get_page_text") as mock_fetch:
            google.scrape()
        mock_fetch.assert_not_called()

    def test_flash_promo_price_on_expiry_date(self):
        """終了日(2026-12-31)当日はまだプロモ価格 $0.75/$3.75 を維持する（`>` 判定の境界値）。"""

        with patch("scraper.providers.google._today_utc", return_value=date(2026, 12, 31)):
            models = google.scrape()
        for name in google._FLASH_PROMO_NAMES:
            m = _find(models, name)
            assert m.price_in == 0.75
            assert m.price_out == 3.75

    def test_flash_promo_price_after_expiry(self):
        """終了日の翌日(2027-01-01)以降は標準価格 $1.50/$7.50 に切り替わる。"""

        with patch("scraper.providers.google._today_utc", return_value=date(2027, 1, 1)):
            models = google.scrape()
        for name in google._FLASH_PROMO_NAMES:
            m = _find(models, name)
            assert m.price_in == 1.50
            assert m.price_out == 7.50

    def test_argon_promo_price_on_expiry_date(self):
        """終了日(2026-11-30)当日の Gemini 4 Argon はまだプロモ価格 $2/$10 を維持する。"""

        with patch("scraper.providers.google._today_utc", return_value=date(2026, 11, 30)):
            models = google.scrape()
        m = _find(models, "Gemini 4 Argon")
        assert m.price_in == 2.00
        assert m.price_out == 10.00

    def test_argon_promo_price_after_expiry(self):
        """終了日の翌日(2026-12-01)以降の Gemini 4 Argon は標準価格 $4/$20 に切り替わる。"""

        with patch("scraper.providers.google._today_utc", return_value=date(2026, 12, 1)):
            models = google.scrape()
        m = _find(models, "Gemini 4 Argon")
        assert m.price_in == 4.00
        assert m.price_out == 20.00

    def test_argon_promo_expiry_uses_utc_date(self):
        """期限判定はホストのローカル日付ではなく UTC 日付で行う。

        UTC では 2026-12-01 だがローカルではまだ 2026-11-30 の瞬間でも、標準価格 $4/$20 に切り替わる。
        """

        class _FrozenDatetime(datetime):
            @classmethod
            def now(cls, tz=None):
                if tz is None:
                    return datetime(2026, 11, 30, 18, 30)
                return datetime(2026, 12, 1, 0, 30, tzinfo=tz)

            @classmethod
            def today(cls):
                return cls.now()

        with (
            patch("scraper.providers.google.datetime", _FrozenDatetime, create=True),
            patch("scraper.providers.google.date") as mock_date,
        ):
            mock_date.today.return_value = date(2026, 11, 30)
            models = google.scrape()
        m = _find(models, "Gemini 4 Argon")
        assert m.price_in == 4.00
        assert m.price_out == 20.00

    def test_deprecated_flash_aliases_route_to_newer_models(self):
        """3.7 / 3.5 Flash は提供終了ではなく非推奨エイリアス（後継モデルへ自動ルーティング）。"""
        expected = {
            "Gemini 3.7 Flash": (
                "非推奨エイリアス / Gemini 3.8 Flash へ自動ルーティング (提供終了ではない)",
                "Deprecated alias / auto-routes to Gemini 3.8 Flash (not shut down)",
            ),
            "Gemini 3.5 Flash": (
                "非推奨エイリアス / Gemini 3.6 Flash へ自動ルーティング (提供終了ではない)",
                "Deprecated alias / auto-routes to Gemini 3.6 Flash (not shut down)",
            ),
        }
        models = google.scrape()
        for name, (sub_ja, sub_en) in expected.items():
            m = _find(models, name)
            assert (m.tag, m.cls, m.sub_ja, m.sub_en) == ("Deprecated", "tag-leg", sub_ja, sub_en)

    def test_flash_35_alias_follows_36_price_through_promo_expiry(self):
        """3.5 Flash エイリアスは 3.6 Flash と同額で、2026-12-31 の期限後も同じく標準価格へ移る。"""
        cases = {date(2026, 12, 31): (0.75, 3.75), date(2027, 1, 1): (1.50, 7.50)}
        for today, expected in cases.items():
            with patch("scraper.providers.google._today_utc", return_value=today):
                models = google.scrape()
            alias = _find(models, "Gemini 3.5 Flash")
            target = _find(models, "Gemini 3.6 Flash")
            assert (alias.price_in, alias.price_out) == expected
            assert (alias.price_in, alias.price_out) == (target.price_in, target.price_out)

    def test_flash_37_alias_follows_38_price_through_promo_expiry(self):
        """3.7 Flash エイリアスは 3.8 Flash として課金されるため、期限後も 3.8 Flash と同じ標準価格へ移る。"""
        assert google._FLASH_ALIAS_TARGETS["Gemini 3.7 Flash"] == "Gemini 3.8 Flash"
        # 期限前は 3.6 Flash と異なる 3.8 Flash 価格を与え、3.7 が 3.6 ではなく 3.8 に追従することを区別する
        distinct_38 = (0.90, 4.20)
        patched = dict(google._FALLBACKS)
        patched["Gemini 3.8 Flash"] = distinct_38 + google._FALLBACKS["Gemini 3.8 Flash"][2:]
        assert distinct_38 != google._FALLBACKS["Gemini 3.6 Flash"][:2]
        cases = {date(2026, 12, 31): distinct_38, date(2027, 1, 1): (1.50, 7.50)}
        for today, expected in cases.items():
            with (
                patch("scraper.providers.google._today_utc", return_value=today),
                patch.dict(google._FALLBACKS, patched),
            ):
                models = google.scrape()
            alias = _find(models, "Gemini 3.7 Flash")
            target = _find(models, "Gemini 3.8 Flash")
            assert (alias.price_in, alias.price_out) == expected
            assert (alias.price_in, alias.price_out) == (target.price_in, target.price_out)

    def test_snapshot_resolves_all_prices_with_one_utc_date(self):
        """1回の scrape() 中に UTC 日付が変わっても、全モデルを同じ日付の料金で解決する。

        日付をモデルごとに取得すると、期限をまたいだ瞬間に非推奨エイリアスと後継モデルの価格が食い違う。
        """
        # 3.8 Flash を期限内の日付で解決した直後に、翌日へ変わる状況を再現する
        calls_through_38 = list(google._FALLBACKS).index("Gemini 3.8 Flash") + 1
        calls = 0

        def _rolling_today() -> date:
            nonlocal calls
            calls += 1
            return date(2026, 12, 31) if calls <= calls_through_38 else date(2027, 1, 1)

        with patch("scraper.providers.google._today_utc", side_effect=_rolling_today):
            models = google.scrape()

        for alias_name, target_name in google._FLASH_ALIAS_TARGETS.items():
            alias = _find(models, alias_name)
            target = _find(models, target_name)
            assert (alias.price_in, alias.price_out) == (target.price_in, target.price_out), alias_name
        assert calls == 1

    def test_omni_flash_ga_and_deprecated_preview(self):
        """Omni 1.1 Flash は 2026-12-10 に停止して 1.2 Flash へルーティングされ、Preview の後継も 1.2 Flash になる。"""
        expected = {
            "Gemini Omni 1.1 Flash": (
                1.50, 9.00, "Deprecated", "tag-leg",
                "非推奨 / 2026-12-10 停止 / Gemini Omni 1.2 Flash へ自動ルーティング",
                "Deprecated / shut down 2026-12-10 / auto-routes to Gemini Omni 1.2 Flash",
            ),
            "Gemini Omni Flash Preview": (
                1.50, 9.00, "Deprecated", "tag-leg",
                "非推奨 Preview / 2026-10-22以降に提供終了 / 後継は Gemini Omni 1.2 Flash",
                "Deprecated preview / shutdown on or after 2026-10-22 / replaced by Gemini Omni 1.2 Flash",
            ),
        }
        models = google.scrape()
        for name, values in expected.items():
            m = _find(models, name)
            assert (m.price_in, m.price_out, m.tag, m.cls, m.sub_ja, m.sub_en) == values


# --------------------------------------------------------------------------- #
# DeepSeek
# --------------------------------------------------------------------------- #
class TestDeepSeek:
    _HTML = (
        "<html><body>"
        "<p>DeepSeek-V3.2 $1.11</p>"
        "<p>DeepSeek-V3.2 output $2.22</p>"
        "</body></html>"
    )

    def test_success_extracts_prices(self):
        with patch("scraper.providers.deepseek.get_page_text", return_value=self._HTML):
            models = deepseek.scrape()
        v32 = _find(models, "DeepSeek-V3.2")
        assert v32.price_in == 1.11
        assert v32.price_out == 2.22
        assert v32.scrape_status == "success"
        assert v32.provider == "DeepSeek"

    def test_fallback_on_empty_html(self):
        with patch("scraper.providers.deepseek.get_page_text", return_value="<html></html>"):
            models = deepseek.scrape()
        _assert_all_fallback(models, deepseek._FALLBACKS, "DeepSeek")


# --------------------------------------------------------------------------- #
# xAI（"Grok 4.3" のみ。"Grok 4.1 Fast" を含めないことで key 衝突を回避）
# --------------------------------------------------------------------------- #
class TestXai:
    _HTML = (
        "<html><body>"
        "<p>Grok 4.3 $9.50</p>"
        "<p>Grok 4.3 output $25.00</p>"
        "</body></html>"
    )

    def test_success_extracts_prices(self):
        with patch("scraper.providers.xai.get_page_text", return_value=self._HTML):
            models = xai.scrape()
        grok43 = _find(models, "Grok 4.3")
        assert grok43.price_in == 9.50
        assert grok43.price_out == 25.00
        assert grok43.scrape_status == "success"
        assert grok43.provider == "xAI"

    def test_fallback_on_empty_html(self):
        with patch("scraper.providers.xai.get_page_text", return_value="<html></html>"):
            models = xai.scrape()
        _assert_all_fallback(models, xai._FALLBACKS, "xAI")

    def test_long_context_rate_threshold_is_inclusive(self):
        # $4/$12 の長文脈料金はプロンプト 200K トークン「以上」で適用される
        assert xai._SUB_JA["Grok 4.6"] == "前旗艦 / 500K ctx / 入力200K以上は $4/$12"
        assert xai._SUB_JA["Grok 4.5"] == "前々旗艦 / 500K ctx / 入力200K以上は $4/$12"
        assert xai._SUB_EN["Grok 4.6"] == "Prev flagship / 500K ctx / $4/$12 at 200K+ prompt tokens"
        assert xai._SUB_EN["Grok 4.5"] == (
            "Two gens back flagship / 500K ctx / $4/$12 at 200K+ prompt tokens"
        )


# --------------------------------------------------------------------------- #
# AWS（httpx + Pricing JSON。per-1M 単位・USE1 リージョンを模した JSON）
# --------------------------------------------------------------------------- #
class TestAws:
    # usd_per_unit * 1_000_000（desc に "1k"/"1,000" を含めない）
    _JSON = {
        "products": {
            "SKU_IN": {
                "attributes": {
                    "modelId": "amazon.nova-pro-v1:0",
                    "model": "Nova Pro",
                    "usagetype": "USE1-NovaPro-input-tokens",
                }
            },
            "SKU_OUT": {
                "attributes": {
                    "modelId": "amazon.nova-pro-v1:0",
                    "model": "Nova Pro",
                    "usagetype": "USE1-NovaPro-output-tokens",
                }
            },
        },
        "terms": {
            "OnDemand": {
                "SKU_IN": {
                    "T1": {
                        "priceDimensions": {
                            "PD1": {
                                "pricePerUnit": {"USD": "0.0000015"},
                                "description": "per 1M tokens input",
                            }
                        }
                    }
                },
                "SKU_OUT": {
                    "T1": {
                        "priceDimensions": {
                            "PD1": {
                                "pricePerUnit": {"USD": "0.0000050"},
                                "description": "per 1M tokens output",
                            }
                        }
                    }
                },
            }
        },
    }

    def _mock_resp(self, payload: dict) -> MagicMock:
        """
        Create a MagicMock that mimics an HTTP response whose json() call returns the given payload.
        
        Parameters:
            payload (dict): The JSON-like payload to be returned by the mock response's json() method.
        
        Returns:
            MagicMock: A mock response object whose json() returns `payload` and whose raise_for_status() is a no-op.
        """
        resp = MagicMock()
        resp.json.return_value = payload
        resp.raise_for_status.return_value = None
        return resp

    def test_success_parses_pricing_json(self):
        with patch("scraper.providers.aws.httpx.get", return_value=self._mock_resp(self._JSON)):
            models = aws.scrape()
        nova_pro = _find(models, "Amazon Nova Pro")
        assert nova_pro.price_in == 1.5  # 0.0000015 * 1_000_000
        assert nova_pro.price_out == 5.0  # 0.0000050 * 1_000_000
        assert nova_pro.scrape_status == "success"
        assert nova_pro.provider == "AWS"
        # JSON に含めなかった Nova Micro は fallback
        nova_micro = _find(models, "Amazon Nova Micro")
        assert nova_micro.scrape_status == "fallback"
        assert nova_micro.price_in == aws._FALLBACKS["Amazon Nova Micro"][0]

    def test_fallback_on_empty_json(self):
        with patch("scraper.providers.aws.httpx.get", return_value=self._mock_resp({})):
            models = aws.scrape()
        _assert_all_fallback(models, aws._FALLBACKS, "AWS")


# --------------------------------------------------------------------------- #
# Moonshot(Kimi)（"Kimi K3" のみ。key "kimi[-\s]?k3" は "Kimi K2.6" と衝突しない）
# --------------------------------------------------------------------------- #
class TestMoonshot:
    _HTML = (
        "<html><body>"
        "<p>Kimi K3 $9.99</p>"
        "<p>Kimi K3 output $44.44</p>"
        "</body></html>"
    )

    def test_success_extracts_prices(self):
        with patch("scraper.providers.moonshot.get_page_text", return_value=self._HTML):
            models = moonshot.scrape()
        k3 = _find(models, "Kimi K3")
        assert k3.price_in == 9.99
        assert k3.price_out == 44.44
        assert k3.scrape_status == "success"
        assert k3.provider == "Moonshot(Kimi)"

    def test_fallback_on_empty_html(self):
        with patch("scraper.providers.moonshot.get_page_text", return_value="<html></html>"):
            models = moonshot.scrape()
        _assert_all_fallback(models, moonshot._FALLBACKS, "Moonshot(Kimi)")

    @pytest.mark.parametrize(
        "html",
        [
            "<p>Kimi K3 input unavailable</p><p>Kimi K3 output $16.50</p>",
            # cached input の価格読み飛ばしが output を越えると、後続の batch 価格を入力単価として拾う。
            "<p>Kimi K3 input N/A cached input N/A output $16.50 (batch $8.25)</p>",
            "<p>Kimi K3 cached input N/A output $16.50 (batch $8.25)</p>",
            # cache-hit 入力だけのレコードで、ラベル末尾の input を手放して cache-hit 価格を標準入力にしない。
            "<p>Kimi K3 cache hit input $0.25 output $16.50</p>",
            "<p>Kimi K3 <span>cache</span> <span>hit</span> input $0.25 output $16.50</p>",
            # 標準 output が欠ける場合、別フィールドの batch 価格を output として公開しない。
            "<p>Kimi K3 input $3.25 output N/A batch $8.25</p>",
            "<p>Kimi K3 input $3.25 output <span>N/A</span> batch output $8.25</p>",
        ],
    )
    def test_output_only_price_preserves_fallback_pair(self, html):
        with patch("scraper.providers.moonshot.get_page_text", return_value=html):
            model = _find(moonshot.scrape(), "Kimi K3")
        assert (model.price_in, model.price_out) == moonshot._FALLBACKS["Kimi K3"]
        assert model.scrape_status == "fallback"

    def test_standard_input_skips_cached_price(self):
        for html in (
            '<p>Kimi K3 cached input $0.25 input $3.25 output $16.50</p>',
            # cached が価格なし（N/A）でも、後続の標準 input ラベルと価格を cached 扱いで飲み込まない。
            '<p>Kimi K3 cached input N/A input $3.25 output $16.50</p>',
            '<dl><dt>Kimi K3</dt><dd>cached input $0.25</dd><dd>input $3.25</dd><dd>output $16.50</dd></dl>',
            # cached と input の間のインライン HTML も cached ラベルとして読み飛ばす。
            '<p>Kimi K3 <span>cached</span> input $0.25 input $3.25 output $16.50</p>',
            '<td>Kimi K3</td><td>cached<br>input $0.25</td><td>input $3.25</td><td>output $16.50</td>',
            # batch input の価格も標準入力として拾わない。
            '<p>Kimi K3 batch input $1.60 input $3.25 output $16.50</p>',
            '<dl><dt>Kimi K3</dt><dd>batch input $1.60</dd><dd>input $3.25</dd><dd>output $16.50</dd></dl>',
            # cache-hit の入力価格が cache-miss より前にあっても、標準入力は cache-miss を選ぶ。
            '<p>Kimi K3 input (cache hit) $0.25 input (cache miss) $3.25 output $16.50</p>',
            '<td>Kimi K3</td><td>Cache Hit $0.25</td><td>Cache Miss $3.25</td><td>Output $16.50</td>',
            '<p>Kimi K3 cache-hit input $0.25 cache-miss input $3.25 output $16.50</p>',
            '<p>Kimi K3 <span>cache</span> <span>hit</span> input $0.25 input $3.25 output $16.50</p>',
            # cache-hit・cached・batch が同じレコードに並んでも標準入力だけを選ぶ。
            '<p>Kimi K3 cache hit $0.25 cached input $0.2 batch input $1.6 input $3.25 output $16.50</p>',
            # cached 価格を囲むタグの属性値（input-price 等）で cached の価格探索を打ち切らない。
            '<p>Kimi K3 cached input <span class="input-price">$0.25</span> input $3.25 output $16.50</p>',
            # 標準 input が cached input より先にあるレコードでも標準 input と output を正しく抽出する。
            '<p>Kimi K3 input $3.25 cached input $0.25 output $16.50</p>',
            # タグ属性内の output（data-label="output" 等）を標準 output ラベルと誤認しない。
            '<p>Kimi K3 <span data-label="output">input</span> $3.25 output $16.50</p>',
            '<p>Kimi K3 input $3.25 <span class="output-col">$9.99</span> output $16.50</p>',
            # output 価格を囲むタグ属性内の $ や batch/cached/input を誤認せず、可視の出力単価を選ぶ。
            '<p>Kimi K3 input $3.25 output <span data-price="$9.99" data-field="batch">$16.50</span></p>',
            # タグ属性内の別 Kimi モデル名をレコード境界と誤認せず、同一レコードの価格ペアを抽出する。
            '<p>Kimi K3 <span data-next="kimi-k2.6">input $3.25</span> <span data-alias="Kimi K2.7">output $16.50</span></p>',
            # タグ属性内の自モデル名・価格を可視レコードの開始位置と誤認せず、可視テキストの価格ペアを抽出する。
            '<p data-model="Kimi K3" data-in="$9.99" data-out="output $88.88">Kimi K3 input $3.25 output $16.50</p>',
        ):
            with patch("scraper.providers.moonshot.get_page_text", return_value=html):
                model = _find(moonshot.scrape(), "Kimi K3")
            assert (model.price_in, model.price_out, model.scrape_status) == (3.25, 16.50, "success")
            assert model.provenance is not None
            assert model.provenance.origin == "scraped"

    @pytest.mark.parametrize(
        "html",
        [
            # 複数空白・インラインタグで区切られた batch output を標準 output として拾わない。
            "<p>Kimi K3 input $3.25 batch  output $8.25 output $16.50</p>",
            "<p>Kimi K3 input $3.25 batch\n\toutput $8.25 output $16.50</p>",
            "<p>Kimi K3 input $3.25 <span>batch</span> output $8.25 output $16.50</p>",
            "<p>Kimi K3 input $3.25 batch<br> output $8.25 output $16.50</p>",
            "<p>Kimi K3 input $3.25 cached  output $0.50 output $16.50</p>",
        ],
    )
    def test_standard_output_skips_spaced_batch_output(self, html):
        with patch("scraper.providers.moonshot.get_page_text", return_value=html):
            model = _find(moonshot.scrape(), "Kimi K3")
        assert (model.price_in, model.price_out, model.scrape_status) == (3.25, 16.50, "success")
        assert model.provenance is not None
        assert model.provenance.origin == "scraped"

    def test_ignores_models_and_prices_inside_script_blocks(self):
        html = (
            "<script>var d = 'Kimi K3 input $1.11 output $2.22';</script>"
            "<p>Kimi K3 input $3.25 output $16.50</p>"
        )
        with patch("scraper.providers.moonshot.get_page_text", return_value=html):
            model = _find(moonshot.scrape(), "Kimi K3")
        assert (model.price_in, model.price_out, model.scrape_status) == (3.25, 16.50, "success")
        assert model.provenance is not None
        assert model.provenance.origin == "scraped"

    def test_ignores_models_and_prices_inside_html_comments(self):
        html = (
            "<!-- archived: Kimi K3 input $1.11 output $2.22 -->"
            "<p>Kimi K3 input $3.25 output $16.50</p>"
        )
        with patch("scraper.providers.moonshot.get_page_text", return_value=html):
            model = _find(moonshot.scrape(), "Kimi K3")
        assert (model.price_in, model.price_out, model.scrape_status) == (3.25, 16.50, "success")
        assert model.provenance is not None
        assert model.provenance.origin == "scraped"

    @pytest.mark.parametrize(
        "template",
        [
            "<template><p>a</p></template>",
            "<template><template><p>a</p></template><p>Kimi K3 input $1.11 output $2.22</p></template>",
            '<TEMPLATE id="o"><template></template><template>x</template>'
            "<p>Kimi K3 input $1.11 output $2.22</p></TEMPLATE >",
            # 属性値の中のタグ様文字列は開始・終了タグとして数えない
            '<template data-x="</template>"><p>Kimi K3 input $1.11 output $2.22</p></template>',
            '<div data-x="<template>"></div>',
        ],
    )
    def test_ignores_prices_inside_templates_including_nested(self, template):
        html = template + "<p>Kimi K3 input $3.25 output $16.50</p>"
        with patch("scraper.providers.moonshot.get_page_text", return_value=html):
            model = _find(moonshot.scrape(), "Kimi K3")
        assert (model.price_in, model.price_out, model.scrape_status) == (3.25, 16.50, "success")

    def test_prefers_complete_pair_from_single_mention_over_cross_mention(self):
        html = "<p>Kimi K3 promo $9.99</p><p>Kimi K3 input $3.25 output $16.50</p>"
        with patch("scraper.providers.moonshot.get_page_text", return_value=html):
            model = _find(moonshot.scrape(), "Kimi K3")
        assert (model.price_in, model.price_out, model.scrape_status) == (3.25, 16.50, "success")

    @pytest.mark.parametrize(
        "html",
        [
            # インライン HTML で区切られた次モデル名（Kimi K2.6）を越えて、その価格を K3 の output にしない。
            "<div>Kimi K3 input $3.25 <span>Kimi</span> <span>K2.6</span> "
            "input $0.95 output $4.00</div>",
            # HTML 空白エンティティ（&nbsp;）で区切られた次モデル名も境界とみなし、後続価格を K3 に漏らさない。
            "<div>Kimi K3 input $3.25 Kimi&nbsp;K2.6 input $0.95 output $4.00</div>",
        ],
    )
    def test_next_model_split_by_inline_tags_is_a_boundary(self, html):
        with patch("scraper.providers.moonshot.get_page_text", return_value=html):
            model = _find(moonshot.scrape(), "Kimi K3")
        assert (model.price_in, model.price_out) == moonshot._FALLBACKS["Kimi K3"]
        assert model.scrape_status == "fallback"

    def test_batch_input_row_output_is_not_standard_output(self):
        # batch input 行の output は batch 単価。標準 output は標準 input の行から選ぶ。
        html = (
            "<p>Kimi K3 batch input $1.60 output $8.25</p>"
            "<p>Kimi K3 input $3.25 output $16.50</p>"
        )
        with patch("scraper.providers.moonshot.get_page_text", return_value=html):
            model = _find(moonshot.scrape(), "Kimi K3")
        assert model.price_out != 8.25
        assert (model.price_in, model.price_out, model.scrape_status) == (3.25, 16.50, "success")

    def test_batch_input_after_standard_input_does_not_leak_output(self):
        # 標準 input の後に batch input が来る単一レコードでは、後続 output は batch 単価。
        html = "<p>Kimi K3 input $3.25 batch input $1.60 output $8.25</p>"
        with patch("scraper.providers.moonshot.get_page_text", return_value=html):
            model = _find(moonshot.scrape(), "Kimi K3")
        assert model.price_out != 8.25
        assert (model.price_in, model.price_out) == moonshot._FALLBACKS["Kimi K3"]

    @pytest.mark.parametrize(
        "batch_row",
        [
            # batch 行の後ろのタグ属性に input があっても、標準 input のラベルとはみなさない。
            '<p>Kimi K3 batch input $1.60 <span data-field="input">output</span> $8.25</p>',
            '<p>Kimi K3 batch input $1.60 <div class="input-col">output $8.25</div></p>',
        ],
    )
    def test_batch_row_tag_attribute_input_is_not_standard_input(self, batch_row):
        html = batch_row + "<p>Kimi K3 input $3.25 output $16.50</p>"
        with patch("scraper.providers.moonshot.get_page_text", return_value=html):
            model = _find(moonshot.scrape(), "Kimi K3")
        assert (model.price_in, model.price_out, model.scrape_status) == (3.25, 16.50, "success")

    @pytest.mark.parametrize(
        "cache_hit_row",
        [
            # cache-hit 注記にインライン HTML が含まれる行は標準 input として扱わない。
            "<p>Kimi K3 batch input $1.60 input <span>(cache hit)</span> $0.25 output $8.25</p>",
            "<p>Kimi K3 batch input $1.60 input (<span>cache hit</span>) $0.25 output $8.25</p>",
            "<p>Kimi K3 batch input $1.60 input (<span>cache</span>-<span>hit</span>) $0.25 output $8.25</p>",
        ],
    )
    def test_cache_hit_row_with_inline_html_is_not_standard_input(self, cache_hit_row):
        html = cache_hit_row + "<p>Kimi K3 input $3.25 output $16.50</p>"
        with patch("scraper.providers.moonshot.get_page_text", return_value=html):
            model = _find(moonshot.scrape(), "Kimi K3")
        assert (model.price_in, model.price_out, model.scrape_status) == (3.25, 16.50, "success")

    def test_std_input_ahead_fails_promptly_with_repeated_inline_tags(self):
        # 標準 input の先読みでインラインタグが連続しても、指数的に後戻りしない。
        import time

        pattern = (
            rf"Kimi K3{moonshot._OUTPUT_LABEL_GAP}{moonshot._OUTPUT_LABEL}"
            rf"{moonshot._OUTPUT_PRICE_GAP}\$([\d.]+)"
        )
        text = "<p>Kimi K3 batch input " + "<b>" * 24 + "N/A</p>"
        started = time.perf_counter()
        assert re.search(pattern, text, re.IGNORECASE | re.DOTALL) is None
        assert time.perf_counter() - started < 0.5

    def test_cached_input_gap_cannot_stop_inside_a_price(self):
        text = "Kimi K3 cached input $0.25 input $3.25 output $16.50"
        gap = rf"Kimi K3{moonshot._INPUT_PRICE_GAP}"
        assert re.match(gap + r"(?=5 input)", text) is None
        matched = re.match(gap + r"(?= input)", text)
        assert matched is not None
        assert matched.group() == "Kimi K3 cached input $0.25"

    def test_cached_input_gap_skips_label_words_in_inline_tag_attributes(self):
        gap = rf"Kimi K3{moonshot._INPUT_PRICE_GAP}\$([\d.]+)"
        for text in (
            '<p>Kimi K3 cached input <span data-field="output">$0.25</span> input $3.25</p>',
            '<p>Kimi K3 cached input <span class="input-price">$0.25</span> input $3.25</p>',
        ):
            matched = re.search(gap, text, re.IGNORECASE | re.DOTALL)
            assert matched is not None and matched.group(1) == "3.25", text

    def test_cached_input_separated_by_html_whitespace_entity_is_skipped(self):
        for html in (
            "<p>Kimi K3 Cached&nbsp;Input $0.25 / Input $3.25 / Output $16.50</p>",
            "<p>Kimi K3 Cached&#160;Input $0.25 / Input $3.25 / Output $16.50</p>",
            "<p>Kimi K3 Cache&nbsp;Hit&nbsp;Input $0.25 / Cache&nbsp;Miss $3.25 / Output $16.50</p>",
        ):
            with patch("scraper.providers.moonshot.get_page_text", return_value=html):
                model = _find(moonshot.scrape(), "Kimi K3")
            assert (model.price_in, model.price_out, model.scrape_status) == (3.25, 16.50, "success"), html

    def test_cached_input_gap_fails_promptly_with_repeated_inline_tags(self):
        # cached 価格が N/A でインラインタグが連続しても、タグの読み方が分岐して指数的に後戻りしない。
        import time

        gap = rf"Kimi K3{moonshot._INPUT_PRICE_GAP}\$([\d.]+)"
        text = "<p>Kimi K3 cached input " + "<b>" * 24 + "N/A</p>"
        started = time.perf_counter()
        assert re.search(gap, text, re.IGNORECASE | re.DOTALL) is None
        assert time.perf_counter() - started < 0.5

    def test_definition_list_extracts_sibling_definitions(self):
        html = "<dl><dt>Kimi K3</dt><dd>input $3.25</dd><dd>output $16.50</dd></dl>"
        with patch("scraper.providers.moonshot.get_page_text", return_value=html):
            model = _find(moonshot.scrape(), "Kimi K3")
        assert (model.price_in, model.price_out, model.scrape_status) == (3.25, 16.50, "success")

    def test_quoted_attribute_with_greater_than_is_not_price_text(self):
        html = (
            '<dl><dt>Kimi K3</dt><dd data-note="a > $9.99">input $3.25</dd>'
            '<dd title="x > $8.88">output $16.50</dd></dl>'
        )
        with patch("scraper.providers.moonshot.get_page_text", return_value=html):
            model = _find(moonshot.scrape(), "Kimi K3")
        assert (model.price_in, model.price_out, model.scrape_status) == (3.25, 16.50, "success")

    def test_definition_list_cannot_pair_prices_from_different_records(self):
        html = "<dl><dt>Kimi K3</dt><dd>input $3.25</dd><dt>Other</dt><dd>output $16.50</dd></dl>"
        with patch("scraper.providers.moonshot.get_page_text", return_value=html):
            model = _find(moonshot.scrape(), "Kimi K3")
        assert (model.price_in, model.price_out) == moonshot._FALLBACKS["Kimi K3"]
        assert model.scrape_status == "fallback"

    def test_attribute_containing_dt_or_tr_does_not_split_grouped_mentions(self):
        html = (
            '<p>Kimi K3 input $3.25</p>'
            '<p data-note="<dt><tr>">Kimi K3 output $16.50</p>'
        )
        with patch("scraper.providers.moonshot.get_page_text", return_value=html):
            model = _find(moonshot.scrape(), "Kimi K3")
        assert (model.price_in, model.price_out, model.scrape_status) == (3.25, 16.50, "success")

    def test_table_row_boundary_splits_repeated_mentions(self):
        html = (
            "<table>"
            "<tr><td>Kimi K3</td><td>input $3.25</td></tr>"
            "<tr><td>Kimi K3</td><td>output $16.50</td></tr>"
            "</table>"
        )
        with patch("scraper.providers.moonshot.get_page_text", return_value=html):
            model = _find(moonshot.scrape(), "Kimi K3")
        assert (model.price_in, model.price_out) == moonshot._FALLBACKS["Kimi K3"]
        assert model.scrape_status == "fallback"

    # "Kimi K2.7 Code" が "Kimi K2.7 Code Highspeed" の価格を拾わないこと。
    _OVERLAP_HTML = (
        "<html><body>"
        "<p>Kimi K2.7 Code Highspeed $1.95</p>"
        "<p>Kimi K2.7 Code Highspeed output $8.50</p>"
        "<p>Kimi K2.7 Code $0.99</p>"
        "<p>Kimi K2.7 Code output $4.50</p>"
        "</body></html>"
    )

    @pytest.mark.parametrize(
        ("name", "price_in", "price_out"),
        [
            ("Kimi K2.7 Code", 0.99, 4.50),
            ("Kimi K2.7 Code Highspeed", 1.95, 8.50),
        ],
    )
    def test_overlapping_names_keep_own_prices(self, name, price_in, price_out):
        with patch("scraper.providers.moonshot.get_page_text", return_value=self._OVERLAP_HTML):
            models = moonshot.scrape()
        m = _find(models, name)
        assert m.price_in == price_in
        assert m.price_out == price_out
        assert m.scrape_status == "success"

    def test_tag_attribute_model_name_is_not_matched_for_prices(self):
        html = (
            "<html><body>"
            "<p>Kimi K3</p>"
            '<p><span data-model="Kimi K3">input $99.00 output $199.00</span></p>'
            "</body></html>"
        )
        with patch("scraper.providers.moonshot.get_page_text", return_value=html):
            models = moonshot.scrape()
        m = _find(models, "Kimi K3")
        assert m.scrape_status == "fallback"
        assert (m.price_in, m.price_out) == moonshot._FALLBACKS["Kimi K3"]


# --------------------------------------------------------------------------- #
# Zhipu(GLM)（"GLM-5.2" のみ。key "glm-5\.2" は "GLM-4.6" と衝突しない）
# --------------------------------------------------------------------------- #
class TestZhipu:
    _HTML = (
        "<html><body>"
        "<p>GLM-5.2 $7.77</p>"
        "<p>GLM-5.2 output $22.22</p>"
        "</body></html>"
    )

    def test_success_extracts_prices(self):
        with patch("scraper.providers.zhipu.get_page_text", return_value=self._HTML):
            models = zhipu.scrape()
        glm = _find(models, "GLM-5.2")
        assert glm.price_in == 7.77
        assert glm.price_out == 22.22
        assert glm.scrape_status == "success"
        assert glm.provider == "Zhipu(GLM)"

    def test_fallback_on_empty_html(self):
        with patch("scraper.providers.zhipu.get_page_text", return_value="<html></html>"):
            models = zhipu.scrape()
        _assert_all_fallback(models, zhipu._FALLBACKS, "Zhipu(GLM)")

    # "GLM-5.3" が "GLM-5.3-Flash" の価格を拾わないこと。
    _OVERLAP_HTML = (
        "<html><body>"
        "<p>GLM-5.3-Flash $0.16</p>"
        "<p>GLM-5.3-Flash output $0.55</p>"
        "<p>GLM-5.3 $1.45</p>"
        "<p>GLM-5.3 output $4.45</p>"
        "</body></html>"
    )

    @pytest.mark.parametrize(
        ("name", "price_in", "price_out"),
        [
            ("GLM-5.3", 1.45, 4.45),
            ("GLM-5.3-Flash", 0.16, 0.55),
        ],
    )
    def test_overlapping_names_keep_own_prices(self, name, price_in, price_out):
        with patch("scraper.providers.zhipu.get_page_text", return_value=self._OVERLAP_HTML):
            models = zhipu.scrape()
        m = _find(models, name)
        assert m.price_in == price_in
        assert m.price_out == price_out
        assert m.scrape_status == "success"

    # 自分のレコードが不完全なとき、別モデルのレコードの価格で組を完成させないこと。
    @pytest.mark.parametrize(
        "html",
        [
            "<p>GLM-5.4 contact sales</p><p>GLM-5.3 output $4.45</p><p>GLM-5.3 $1.45</p>",
            "<p>GLM-5.4 $1.50</p><p>GLM-5.4 output TBD</p><p>GLM-5.3 output $4.45</p>",
            "<p>GLM-5.4 TBD</p><p>GLM-5.4 output $4.70</p>",
            "<p>GLM-5.4 cached input $0.26</p><p>GLM-5.4 output $4.70</p>",
            "<div>GLM-5.4 soon</div><div>GLM-OCR output $0.03</div>",
            "<div>GLM-5.4 soon</div><div>GLM 5.3 output $4.45</div>",
            "<tr><td>GLM-5.4</td><td>TBD</td></tr><tr><td>CogView-4</td><td>output $0.01</td></tr>",
            "<p>GLM-5.4-Air $0.20</p><p>GLM-5.4-Air output $1.10</p>",
            "<p>GLM-5.4 Air $0.20</p><p>GLM-5.4 Air output $1.10</p>",
            "<p>GLM-5.4&nbsp;Air $0.20</p><p>GLM-5.4&nbsp;Air output $1.10</p>",
            "<p>GLM-5.4V $0.30</p><p>GLM-5.4V output $0.90</p>",
            "<div>GLM-5.4 " + "note " * 40 + "output $4.70</div>",
        ],
        ids=[
            "neighbor-only", "neighbor-output", "own-output-only", "own-cached-only",
            "neighbor-unregistered", "neighbor-space-name", "neighbor-row-other-family",
            "variant-suffix", "variant-space", "variant-nbsp", "variant-letter", "distant-price",
        ],
    )
    def test_incomplete_record_keeps_fallback(self, html):
        with patch("scraper.providers.zhipu.get_page_text", return_value=html):
            model = _find(zhipu.scrape(), "GLM-5.4")
        assert (model.price_in, model.price_out) == zhipu._FALLBACKS["GLM-5.4"]
        assert model.scrape_status == "fallback"

    _LONG_ATTR = f'<span class="{"text-sm " * 30}">'

    @pytest.mark.parametrize(
        "html",
        [
            "<p>GLM-5.4 $1.50</p><p>GLM-5.4 output $4.70</p>"
            "<p>GLM-5.3 $1.45</p><p>GLM-5.3 output $4.45</p>",
            "<p>GLM-5.4-Air $0.20</p><p>GLM-5.4-Air output $1.10</p>"
            "<p>GLM-5.4 $1.50</p><p>GLM-5.4 output $4.70</p>",
            "<p>GLM-5.4, the new GLM flagship: $1.50</p><p>GLM-5.4 output $4.70</p>",
            "<p>GLM-5.4 input $1.50</p><p>GLM-5.4 output $4.70</p>",
            "<p>GLM-5.4&nbsp;Input: $1.50</p><p>GLM-5.4&nbsp;Output: $4.70</p>",
            "<p>GLM-5.4 Air $0.20</p><p>GLM-5.4 Air output $1.10</p>"
            "<p>GLM-5.4 $1.50</p><p>GLM-5.4 output $4.70</p>",
            f"<p>GLM-5.4 {_LONG_ATTR}$1.50</span></p>"
            f"<p>GLM-5.4 {_LONG_ATTR}output</span> {_LONG_ATTR}$4.70</span></p>",
        ],
        ids=[
            "before-neighbor", "after-variant", "family-name-in-text", "space-labels",
            "nbsp-labels", "after-space-variant", "long-tag-attributes",
        ],
    )
    def test_complete_record_keeps_own_prices(self, html):
        with patch("scraper.providers.zhipu.get_page_text", return_value=html):
            model = _find(zhipu.scrape(), "GLM-5.4")
        assert (model.price_in, model.price_out) == (1.50, 4.70)
        assert model.scrape_status == "success"


# --------------------------------------------------------------------------- #
# 3層フォールバックの優先順位
#
# 「スクレイプ成功 → 既存 JSON の値 → ハードコード値」の 2 層目は、本来
# **過去に実際にスクレイプ成功した値**を保持するためのもの。既存 JSON の値が
# 単なるフォールバック値の写し（scrape_status == "fallback"）だった場合にまで
# 優先してしまうと、_FALLBACKS 側の価格改定が永久に反映されなくなる。
# --------------------------------------------------------------------------- #
_FALLBACK_PRECEDENCE_CASES = [
    # (provider モジュール, 価格取得関数のパッチ先, existing の provider 文字列)
    (anthropic, "scraper.providers.anthropic.get_page_text", "Anthropic"),
    (openai, "scraper.providers.openai.get_page_text", "OpenAI"),
    (deepseek, "scraper.providers.deepseek.get_page_text", "DeepSeek"),
    (moonshot, "scraper.providers.moonshot.get_page_text", "Moonshot(Kimi)"),
    (xai, "scraper.providers.xai.get_page_text", "xAI"),
    (zhipu, "scraper.providers.zhipu.get_page_text", "Zhipu(GLM)"),
]

_STALE_IN = 999.01
_STALE_OUT = 999.02


def _stale_existing(
    provider: str,
    name: str,
    status: str,
    provenance: PriceProvenance | None = None,
) -> list[ApiModel]:
    """
    Build a one-element existing-model list carrying deliberately wrong prices.

    Parameters:
        provider (str): Provider string the target scraper filters on.
        name (str): Model name that must exist in the scraper's `_FALLBACKS`.
        status (str): `scrape_status` to stamp on the stale entry.
        provenance (PriceProvenance | None): 価格の出自。None なら旧スキーマ相当。

    Returns:
        list[ApiModel]: Single stale model usable as the `existing` argument.
    """
    return [
        ApiModel(
            provider=provider,
            name=name,
            tag="",
            cls="tag-bal",
            price_in=_STALE_IN,
            price_out=_STALE_OUT,
            sub_ja="",
            sub_en="",
            scrape_status=status,  # type: ignore[arg-type]
            provenance=provenance,
        )
    ]


@pytest.mark.parametrize(
    "module,patch_target,provider",
    _FALLBACK_PRECEDENCE_CASES,
    ids=[c[2] for c in _FALLBACK_PRECEDENCE_CASES],
)
def test_stale_fallback_existing_does_not_shadow_hardcoded_price(
    module, patch_target, provider
):
    """既存 JSON の値が fallback 由来なら _FALLBACKS のハードコード値が勝つ。"""
    name = next(iter(module._FALLBACKS))
    expected_in, expected_out = module._FALLBACKS[name]
    existing = _stale_existing(provider, name, "fallback")

    with patch(patch_target, return_value="<html></html>"):
        models = module.scrape(existing)

    m = _find(models, name)
    assert m.price_in == expected_in, f"{provider}/{name} price_in"
    assert m.price_out == expected_out, f"{provider}/{name} price_out"


@pytest.mark.parametrize(
    "module,patch_target,provider",
    _FALLBACK_PRECEDENCE_CASES,
    ids=[c[2] for c in _FALLBACK_PRECEDENCE_CASES],
)
def test_previously_scraped_existing_price_is_preserved(module, patch_target, provider):
    """既存 JSON の値がスクレイプ成功由来なら、その値を保持する（3層設計の本来の意図）。"""
    name = next(iter(module._FALLBACKS))
    existing = _stale_existing(provider, name, "success")

    with patch(patch_target, return_value="<html></html>"):
        models = module.scrape(existing)

    m = _find(models, name)
    assert m.price_in == _STALE_IN, f"{provider}/{name} price_in"
    assert m.price_out == _STALE_OUT, f"{provider}/{name} price_out"


def test_aws_stale_fallback_existing_does_not_shadow_hardcoded_price():
    """AWS は httpx 経由のため個別に検証する。"""
    name = next(iter(aws._FALLBACKS))
    expected_in, expected_out = aws._FALLBACKS[name]
    existing = _stale_existing("AWS", name, "fallback")

    with patch("scraper.providers.aws.httpx.get", side_effect=RuntimeError("offline")):
        models = aws.scrape(existing)

    m = _find(models, name)
    assert m.price_in == expected_in
    assert m.price_out == expected_out


def test_aws_previously_scraped_existing_price_is_preserved():
    name = next(iter(aws._FALLBACKS))
    existing = _stale_existing("AWS", name, "success")

    with patch("scraper.providers.aws.httpx.get", side_effect=RuntimeError("offline")):
        models = aws.scrape(existing)

    m = _find(models, name)
    assert m.price_in == _STALE_IN
    assert m.price_out == _STALE_OUT


# --------------------------------------------------------------------------- #
# 出自（provenance）の持ち越し
#
# `scrape_status` は「その実行でスクレイプが成功したか」しか表さないため、
# スクレイプが 2 回連続で失敗すると 1 回目で "fallback" へ落ちた過去の成功値が
# 2 回目で破棄され、ハードコード値まで巻き戻ってしまう。
# `ApiModel.provenance` はこれを防ぐ。ただしハードコード値が月次更新で
# 改定されていた場合は、そちらを優先する（2026-09-12 の設計判断を維持）。
# --------------------------------------------------------------------------- #
def _scraped_provenance(fb: tuple[float, float]) -> PriceProvenance:
    """記録時点のハードコード値が `fb` だったスクレイプ成功値の出自。"""
    return PriceProvenance(origin="scraped", fallback_in=fb[0], fallback_out=fb[1])


@pytest.mark.parametrize(
    "module,patch_target,provider",
    _FALLBACK_PRECEDENCE_CASES,
    ids=[c[2] for c in _FALLBACK_PRECEDENCE_CASES],
)
def test_scraped_provenance_survives_consecutive_failures(module, patch_target, provider):
    """2 回連続でスクレイプ失敗しても、過去のスクレイプ成功値は保持される。"""
    name = next(iter(module._FALLBACKS))
    # 1 回目の失敗で scrape_status は "fallback" に落ちているが、
    # provenance には出自が残っている状態。
    existing = _stale_existing(
        provider, name, "fallback", _scraped_provenance(module._FALLBACKS[name])
    )

    with patch(patch_target, return_value="<html></html>"):
        models = module.scrape(existing)

    m = _find(models, name)
    assert m.price_in == _STALE_IN, f"{provider}/{name} price_in"
    assert m.price_out == _STALE_OUT, f"{provider}/{name} price_out"
    assert m.provenance is not None and m.provenance.origin == "scraped"


@pytest.mark.parametrize(
    "module,patch_target,provider",
    _FALLBACK_PRECEDENCE_CASES,
    ids=[c[2] for c in _FALLBACK_PRECEDENCE_CASES],
)
def test_revised_hardcoded_price_beats_stale_scraped_value(module, patch_target, provider):
    """ハードコード値が改定されていれば、過去のスクレイプ成功値より優先される。"""
    name = next(iter(module._FALLBACKS))
    expected_in, expected_out = module._FALLBACKS[name]
    # 記録時点のハードコード値が現在と異なる = 月次更新で改定された
    existing = _stale_existing(
        provider, name, "fallback", _scraped_provenance((expected_in + 1, expected_out + 1))
    )

    with patch(patch_target, return_value="<html></html>"):
        models = module.scrape(existing)

    m = _find(models, name)
    assert m.price_in == expected_in, f"{provider}/{name} price_in"
    assert m.price_out == expected_out, f"{provider}/{name} price_out"


@pytest.mark.parametrize(
    "module,patch_target,provider",
    _FALLBACK_PRECEDENCE_CASES,
    ids=[c[2] for c in _FALLBACK_PRECEDENCE_CASES],
)
def test_fallback_run_stamps_hardcoded_provenance(module, patch_target, provider):
    """フォールバック出力には、その時点のハードコード値が出自として刻まれる。"""
    name = next(iter(module._FALLBACKS))
    fb_in, fb_out = module._FALLBACKS[name]

    with patch(patch_target, side_effect=RuntimeError("offline")):
        models = module.scrape(None)

    m = _find(models, name)
    assert m.provenance is not None
    assert m.provenance.origin == "hardcoded"
    assert (m.provenance.fallback_in, m.provenance.fallback_out) == (fb_in, fb_out)


def test_aws_scraped_provenance_survives_consecutive_failures():
    """AWS は httpx 経由のため個別に検証する。"""
    name = next(iter(aws._FALLBACKS))
    existing = _stale_existing(
        "AWS", name, "fallback", _scraped_provenance(aws._FALLBACKS[name])
    )

    with patch("scraper.providers.aws.httpx.get", side_effect=RuntimeError("offline")):
        models = aws.scrape(existing)

    m = _find(models, name)
    assert m.price_in == _STALE_IN
    assert m.price_out == _STALE_OUT
    assert m.provenance is not None and m.provenance.origin == "scraped"


def test_aws_revised_hardcoded_price_beats_stale_scraped_value():
    name = next(iter(aws._FALLBACKS))
    expected_in, expected_out = aws._FALLBACKS[name]
    existing = _stale_existing(
        "AWS", name, "fallback", _scraped_provenance((expected_in + 1, expected_out + 1))
    )

    with patch("scraper.providers.aws.httpx.get", side_effect=RuntimeError("offline")):
        models = aws.scrape(existing)

    m = _find(models, name)
    assert m.price_in == expected_in
    assert m.price_out == expected_out


def test_partial_extraction_falls_back_as_pair():
    """入出力の片方だけ抽出できた場合は混成ペアを作らず、ペアごと 2 層目へ落とす。

    片方だけ取れたときは、取れた側も誤抽出（キャッシュ価格や同じ行の別モデルの額）で
    あることが多い。混成ペアを出力すると pricing.json が汚染されるため、
    入出力とも fallback_map の値（ここでは過去のスクレイプ成功値）を使う。
    """
    name = "DeepSeek V4.1 Flash"
    fb_in, fb_out = deepseek._FALLBACKS[name]
    existing = _stale_existing(
        "DeepSeek", name, "fallback", _scraped_provenance((fb_in, fb_out))
    )

    # 入力価格だけ抽出できる HTML（"output" が無いため出力側は抽出失敗）
    partial_html = f"<html><body>{name} $0.44 per 1M tokens</body></html>"
    with patch("scraper.providers.deepseek.get_page_text", return_value=partial_html):
        first = deepseek.scrape(existing)

    m = _find(first, name)
    assert (m.price_in, m.price_out) == (_STALE_IN, _STALE_OUT), "混成ペアが出力されている"
    assert m.scrape_status == "fallback"
    assert m.provenance is not None
    assert m.provenance.origin == "scraped", "過去のスクレイプ成功値の出自が失われている"

    # 次回実行が完全に失敗しても、同じ 2 層目の値が維持される
    with patch(
        "scraper.providers.deepseek.get_page_text", side_effect=RuntimeError("offline")
    ):
        second = deepseek.scrape(first)

    m2 = _find(second, name)
    assert (m2.price_in, m2.price_out) == (_STALE_IN, _STALE_OUT)


# --------------------------------------------------------------------------- #
# Meta / Microsoft（Google と同じくライブ抽出なし。公式確認値の _FALLBACKS を固定採用）
# --------------------------------------------------------------------------- #
class TestMeta:
    # dev.meta.ai/docs/pricing-rate-limits（2026-12-19 確認。Standard モード）
    _EXPECTED = [
        ("Muse Wonder 1.0", 4.00, 20.00),
        ("Muse Spark 1.3", 1.25, 4.25),
        ("Muse Spark 1.2", 1.25, 4.25),
        ("Muse Spark 1.1", 1.25, 4.25),
        ("Muse Ember 1.1", 0.07, 0.35),
        ("Muse Ember 1.0", 0.10, 0.50),
    ]

    def test_returns_official_prices_in_order(self):
        """公式料金の全モデルを、表示順・価格とも完全一致で返す。"""
        # Arrange / Act
        models = meta.scrape()

        # Assert
        assert [(m.name, m.price_in, m.price_out) for m in models] == self._EXPECTED
        assert {m.provider for m in models} == {"Meta"}
        assert {m.scrape_status for m in models} == {"fallback"}
        assert all(m.provenance is not None and m.provenance.origin == "hardcoded" for m in models)

    def test_has_bilingual_labels(self):
        """tag / cls / sub_ja / sub_en が全モデルで空でない（日英ペア必須）。"""
        models = meta.scrape()
        for m in models:
            assert m.tag and m.cls and m.sub_ja and m.sub_en, m.name

    def test_does_not_fetch_network(self):
        """ライブ抽出を行わない（ページを取得しない）。"""
        with patch("scraper.providers.meta.get_page_text") as mock_fetch:
            meta.scrape()
        mock_fetch.assert_not_called()


class TestMicrosoft:
    # Microsoft Foundry ブログ（MAI-Thinking-1 は $2/$8 から。Preview）
    _EXPECTED = [
        ("MAI-Thinking-1", 2.00, 8.00),
    ]

    def test_returns_official_prices_in_order(self):
        """公式料金の全モデルを、表示順・価格とも完全一致で返す。"""
        # Arrange / Act
        models = microsoft.scrape()

        # Assert
        assert [(m.name, m.price_in, m.price_out) for m in models] == self._EXPECTED
        assert {m.provider for m in models} == {"Microsoft"}
        assert {m.scrape_status for m in models} == {"fallback"}
        assert all(m.provenance is not None and m.provenance.origin == "hardcoded" for m in models)

    def test_has_bilingual_labels(self):
        """tag / cls / sub_ja / sub_en が全モデルで空でない（日英ペア必須）。"""
        models = microsoft.scrape()
        for m in models:
            assert m.tag and m.cls and m.sub_ja and m.sub_en, m.name

    def test_does_not_fetch_network(self):
        """ライブ抽出を行わない（ページを取得しない）。"""
        with patch("scraper.providers.microsoft.get_page_text") as mock_fetch:
            microsoft.scrape()
        mock_fetch.assert_not_called()
