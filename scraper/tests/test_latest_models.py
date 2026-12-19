"""Official standard text-token prices checked on 2026-11-13.

Sources: https://platform.claude.com/docs/en/about-claude/pricing
and https://aistudio.google.com/docs/pricing (not Batch/Flex/video prices).
"""

from datetime import date
from unittest.mock import patch

import pytest

from scraper.providers import anthropic, google, moonshot


@pytest.mark.parametrize(
    "module,name,prices,tag,cls",
    [
        (anthropic, "Claude Fable 5.2", (8.0, 40.0), "最上位 Flagship", "tag-flag"),
        (anthropic, "Claude Mythos 5.2", (8.0, 40.0), "Restricted", "tag-flag"),
        (google, "Gemini 4 Carbon", (2.0, 10.0), "最新 Flagship", "tag-flag"),
        (google, "Gemini 4 Hydrogen", (1.5, 7.5), "最新 Balanced", "tag-bal"),
        (google, "Gemini Omni 1.2 Flash", (1.5, 9.0), "Multimodal", "tag-bal"),
    ],
)
def test_latest_standard_text_prices(module, name, prices, tag, cls):
    """New models retain verified prices, bilingual notes and their provenance offline."""
    with (
        patch("scraper.providers.anthropic.get_page_text", side_effect=RuntimeError("offline")),
        patch("scraper.providers.google._today_utc", return_value=date(2026, 11, 13)),
    ):
        models = module.scrape()
    model = next((m for m in models if m.name == name), None)
    assert model is not None, name
    assert (model.price_in, model.price_out, model.tag, model.cls) == (*prices, tag, cls)
    assert model.sub_ja and model.sub_en
    assert model.scrape_status == "fallback"
    assert model.provenance is not None
    assert (model.provenance.origin, model.provenance.fallback_in, model.provenance.fallback_out) == (
        "hardcoded", *prices,
    )


@pytest.mark.parametrize("today,expected", [
    (date(2026, 11, 30), (2.0, 10.0)),
    (date(2026, 12, 1), (4.0, 20.0)),
])
def test_carbon_promo_boundary(today, expected):
    """Carbon switches to the announced standard price after November 30 UTC."""
    with patch("scraper.providers.google._today_utc", return_value=today):
        models = google.scrape()
    model = next((m for m in models if m.name == "Gemini 4 Carbon"), None)
    assert model is not None
    assert (model.price_in, model.price_out) == expected


@pytest.mark.parametrize("html", [
    # 入出力の両方を持たせ、混成ペアの棄却ではなくモデル名ガードで K3.1 の価格を拒否することを確かめる。
    "<p>Kimi K3.1 Pro input $2 output $10</p>",
    "<nav>Kimi K3</nav>" + "x" * 200 + "<p>Other output $0.95</p>",
    "<p>Kimi K3</p>\n<p>Other output $0.95</p>",
    "<tr><td>Kimi K3</td></tr>\n<tr><td>Other output $0.95</td></tr>",
    "Kimi K3\nKimi K2.6 output $0.95",
])
def test_kimi_k3_rejects_other_model_prices(html):
    """A newer dotted version or distant price must not contaminate K3 pricing."""
    with patch("scraper.providers.moonshot.get_page_text", return_value=html):
        model = next(m for m in moonshot.scrape() if m.name == "Kimi K3")
    assert (model.price_in, model.price_out, model.scrape_status) == (3.0, 15.0, "fallback")


def test_kimi_k3_extracts_multiline_prices():
    """Formatting whitespace within a bounded record preserves both live prices."""
    html = """
        <p>Kimi K3
            input
            $3.25</p>
        <p>Kimi K3
            output
            $16.50</p>
    """
    with patch("scraper.providers.moonshot.get_page_text", return_value=html):
        model = next(m for m in moonshot.scrape() if m.name == "Kimi K3")
    assert (model.price_in, model.price_out, model.scrape_status) == (3.25, 16.50, "success")


def test_kimi_k3_extracts_single_record_prices():
    html = '<p>Kimi K3 input $3.25 output $16.50</p>'
    with patch("scraper.providers.moonshot.get_page_text", return_value=html):
        model = next(m for m in moonshot.scrape() if m.name == "Kimi K3")
    assert (model.price_in, model.price_out, model.scrape_status) == (3.25, 16.50, "success")


# --------------------------------------------------------------------------- #
# 2026-12-19 確認の公式料金・非推奨情報（Standard テキストトークン）
# Sources: aistudio.google.com/docs/pricing, aistudio.google.com/docs/deprecations,
# developers.openai.com/api/docs/pricing, developers.openai.com/api/docs/deprecations,
# platform.claude.com/docs/en/about-claude/model-deprecations,
# docs.z.ai/guides/overview/pricing, dev.meta.ai/docs/pricing-rate-limits,
# platform.kimi.ai/docs/pricing
# --------------------------------------------------------------------------- #
from scraper.providers import meta, openai, zhipu  # noqa: E402

_DEC_19 = date(2026, 12, 19)


def _scrape_offline(module, today=_DEC_19):
    """ネットワークを遮断し、Google の期限判定日を固定して scrape する。"""
    with patch("scraper.providers.google._today_utc", return_value=today):
        if not hasattr(module, "get_page_text"):
            return module.scrape()
        with patch.object(module, "get_page_text", side_effect=RuntimeError("offline")):
            return module.scrape()


def _get(models, name):
    model = next((m for m in models if m.name == name), None)
    assert model is not None, name
    return model


@pytest.mark.parametrize(
    "module,name,prices,tag,cls",
    [
        (google, "Gemini Helium", (1.5, 7.5), "最新 Balanced", "tag-bal"),
        (google, "Gemini 4 Neon", (3.0, 15.0), "最新 Pro", "tag-flag"),
        (openai, "GPT-6.3 Astra", (8.0, 40.0), "最新 Flagship", "tag-flag"),
        (openai, "GPT-6.2 Astra", (8.0, 40.0), "Flagship", "tag-flag"),
        (openai, "GPT-6.2 Sol", (2.0, 10.0), "Balanced", "tag-bal"),
        (openai, "GPT-6.1 Terra", (1.0, 5.0), "Balanced", "tag-bal"),
        (openai, "GPT-5.6 Sol", (5.0, 30.0), "Flagship", "tag-flag"),
        (zhipu, "GLM-5.4", (1.4, 4.4), "最新 Flagship", "tag-oss"),
        (meta, "Muse Ember 1.1", (0.07, 0.35), "Budget", "tag-mini"),
        (meta, "Muse Ember 1.0", (0.10, 0.50), "Budget", "tag-mini"),
    ],
)
def test_december_official_prices(module, name, prices, tag, cls):
    """12月に公式料金表で確認した新モデル・価格訂正を、日英注記と出自つきでオフライン再現する。"""
    model = _get(_scrape_offline(module), name)
    assert (model.price_in, model.price_out, model.tag, model.cls) == (*prices, tag, cls)
    assert model.sub_ja and model.sub_en
    assert model.scrape_status == "fallback"
    assert model.provenance is not None
    assert (model.provenance.origin, model.provenance.fallback_in, model.provenance.fallback_out) == (
        "hardcoded", *prices,
    )


def test_gpt_5_6_sol_note_drops_obsolete_price_cut():
    """GPT-5.6 Sol の Standard は $5/$30。$4/$20 への値下げ注記は残さない。"""
    model = _get(_scrape_offline(openai), "GPT-5.6 Sol")
    assert "$4/$20" not in model.sub_ja
    assert "$4/$20" not in model.sub_en


@pytest.mark.parametrize(
    "module,name,tag,shutdown",
    [
        # OpenAI: 提供終了済み
        (openai, "GPT-5", "Retired", "2026-12-11"),
        (openai, "GPT-5 Mini", "Retired", "2026-12-11"),
        (openai, "GPT-5 Nano", "Retired", "2026-12-11"),
        (openai, "GPT-5 Pro", "Retired", "2026-12-11"),
        (openai, "o3", "Retired", "2026-12-11"),
        (openai, "o3-pro", "Retired", "2026-12-11"),
        (openai, "o1", "Retired", "2026-10-23"),
        (openai, "o4-mini", "Retired", "2026-10-23"),
        (openai, "GPT-4.1 Nano", "Retired", "2026-10-23"),
        (openai, "GPT-4o-latest", "Retired", "2026-02-17"),
        # OpenAI: 終了予定
        (openai, "GPT-4o", "Deprecated", "2027-01-14"),
        (openai, "GPT-4o Mini", "Deprecated", "2027-01-14"),
        (openai, "GPT-4.1", "Deprecated", "2027-01-14"),
        (openai, "GPT-4.1 Mini", "Deprecated", "2027-01-14"),
        (openai, "GPT-5.3 Codex", "Deprecated", "2027-04-01"),
        (openai, "GPT-5.4 Nano", "Deprecated", "2027-04-01"),
        (openai, "GPT-5.1", "Deprecated", "2027-04-01"),
        # Anthropic
        (anthropic, "Claude Opus 4.5", "Deprecated", "2027-01-22"),
        (anthropic, "Claude Sonnet 4.5", "Retired", "2026-11-30"),
    ],
)
def test_lifecycle_labels_with_shutdown_dates(module, name, tag, shutdown):
    """提供終了・終了予定のモデルは削除せず、tag-leg と終了日（日英）で示す。"""
    model = _get(_scrape_offline(module), name)
    assert (model.tag, model.cls) == (tag, "tag-leg")
    assert shutdown in model.sub_ja
    assert shutdown in model.sub_en


@pytest.mark.parametrize(
    "alias,target",
    [
        ("Gemini 4 Argon", "Gemini 4 Carbon"),
        ("Gemini 2.5 Pro", "Gemini 3.8 Flash"),
        ("Gemini 2.5 Flash", "Gemini 3.5 Flash-Lite"),
        ("Gemini Omni 1.1 Flash", "Gemini Omni 1.2 Flash"),
    ],
)
@pytest.mark.parametrize("today", [date(2026, 12, 15), _DEC_19, date(2027, 1, 1)])
def test_retired_google_models_route_to_successor(alias, target, today):
    """停止後の Google モデルは後継へ自動ルーティングされ、後継の価格（期限切替を含む）で課金される。"""
    models = _scrape_offline(google, today)
    routed, successor = _get(models, alias), _get(models, target)
    assert (routed.price_in, routed.price_out) == (successor.price_in, successor.price_out)
    assert (routed.tag, routed.cls) == ("Deprecated", "tag-leg")
    assert target in routed.sub_ja
    assert target in routed.sub_en


@pytest.mark.parametrize(
    "today,name,expected",
    [
        (_DEC_19, "Gemini 4 Argon", (4.0, 20.0)),
        (_DEC_19, "Gemini 2.5 Pro", (0.75, 3.75)),
        (date(2027, 1, 1), "Gemini 2.5 Pro", (1.5, 7.5)),
        (_DEC_19, "Gemini 2.5 Flash", (0.3, 2.5)),
        (_DEC_19, "Gemini Omni 1.1 Flash", (1.5, 9.0)),
    ],
)
def test_routed_google_prices(today, name, expected):
    model = _get(_scrape_offline(google, today), name)
    assert (model.price_in, model.price_out) == expected


def test_carbon_note_reflects_standard_price():
    """特価終了後の Carbon は $4/$20 で、注記に特価の表現を残さない。"""
    model = _get(_scrape_offline(google), "Gemini 4 Carbon")
    assert (model.price_in, model.price_out) == (4.0, 20.0)
    assert "特価" not in model.sub_ja
    assert "promo" not in model.sub_en


@pytest.mark.parametrize(
    "name,needle_ja,needle_en",
    [
        ("Gemini Omni Flash Preview", "Gemini Omni 1.2 Flash", "Gemini Omni 1.2 Flash"),
        ("Gemini 3.1 Flash-Lite", "2027-05-07", "2027-05-07"),
    ],
)
def test_google_lifecycle_notes(name, needle_ja, needle_en):
    model = _get(_scrape_offline(google), name)
    assert needle_ja in model.sub_ja
    assert needle_en in model.sub_en


def test_vertex_25_pro_no_longer_claims_parity_with_google_ai():
    """AI Studio の 2.5 Pro はルーティング済みのため、Vertex 側で「Google AIと同額」と書かない。"""
    model = _get(_scrape_offline(google), "Gemini 2.5 Pro (Vertex)")
    assert "Google AIと同額" not in model.sub_ja
    assert "Same as Google AI" not in model.sub_en


@pytest.mark.parametrize("name", ["Kimi K2.7 Code Highspeed", "Kimi K2.7 Code", "Kimi K2.6"])
def test_kimi_k2_retirement_notice(name):
    """K2 系は 2026年12月末までに提供終了予定（新規登録は 10/31 で停止）。"""
    model = _get(_scrape_offline(moonshot), name)
    assert "2026年12月末" in model.sub_ja
    assert "end of December 2026" in model.sub_en
