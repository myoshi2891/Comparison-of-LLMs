"""Anthropic 公式料金ページスクレイパー。

対象: https://www.anthropic.com/pricing
"""

from __future__ import annotations
import logging

from scraper.browser import get_page_text, extract_price, sanity_check
from scraper.models import ApiModel
from scraper.provenance import FallbackResolver

logger = logging.getLogger(__name__)

_URL = "https://www.anthropic.com/pricing"
_CLAUDE_SONNET_5_5 = "Claude Sonnet 5.5"
_CLAUDE_SONNET_5 = "Claude Sonnet 5"
_CLAUDE_FABLE_5 = "Claude Fable 5"
_CLAUDE_FABLE_51 = "Claude Fable 5.1"
_CLAUDE_FABLE_52 = "Claude Fable 5.2"
_CLAUDE_MYTHOS_52 = "Claude Mythos 5.2"
_CLAUDE_OPUS_5_5 = "Claude Opus 5.5"
_CLAUDE_OPUS_5 = "Claude Opus 5"
_CLAUDE_OPUS_4_5 = "Claude Opus 4.5"
_CLAUDE_SONNET_4_5 = "Claude Sonnet 4.5"
_CLAUDE_HAIKU_5_5 = "Claude Haiku 5.5"

# フォールバック価格(ハードコード最終手段)
_FALLBACKS: dict[str, tuple[float, float]] = {
    # https://platform.claude.com/docs/en/about-claude/pricing (2026-12-19, Standard)
    _CLAUDE_FABLE_52:           (8.00, 40.00),
    _CLAUDE_MYTHOS_52:          (8.00, 40.00),
    _CLAUDE_FABLE_51:           (10.00, 50.00),
    _CLAUDE_FABLE_5:            (10.00, 50.00),
    _CLAUDE_OPUS_5_5:           (4.00,  20.00),
    _CLAUDE_OPUS_5:             (5.00,  25.00),
    "Claude Opus 4.8":          (5.00,  25.00),
    "Claude Opus 4.7":          (5.00,  25.00),
    "Claude Opus 4.6":          (5.00,  25.00),
    _CLAUDE_OPUS_4_5:           (5.00,  25.00),
    _CLAUDE_SONNET_5_5:         (2.00,  10.00),
    _CLAUDE_SONNET_5:           (2.00,  10.00),
    "Claude Sonnet 4.6":        (3.00,  15.00),
    _CLAUDE_SONNET_4_5:         (3.00,  15.00),
    _CLAUDE_HAIKU_5_5:          (0.10,   0.50),
    "Claude Haiku 4.5":         (1.00,   5.00),
    "Claude Haiku 3.5":         (0.80,   4.00),
    "Claude Opus 4.1 (Legacy)": (15.00, 75.00),
}


def scrape(existing: list[ApiModel] | None = None) -> list[ApiModel]:
    """
    Builds pricing entries for supported Claude models from Anthropic's pricing page.
    
    Previously known Anthropic prices are preferred as fallbacks when provided. Models whose prices cannot be extracted or validated, and models absent from the scraped results, use fallback prices.
    
    Parameters:
        existing (list[ApiModel] | None): Previously known models whose Anthropic prices should be used as preferred fallbacks.
    
    Returns:
        list[ApiModel]: Model entries containing input and output prices and their scrape status.
    """
    logger.info("Anthropic: スクレイピング開始 %s", _URL)

    # 既存値をフォールバックとして使う（既存 JSON があれば）
    # 出自（provenance）ベースのフォールバック解決。判定ルールは provenance.py を参照。
    resolver = FallbackResolver.build("Anthropic", _FALLBACKS, existing)
    fallback_map = resolver.prices

    try:
        html = get_page_text(_URL, timeout_ms=40_000)
    except Exception as exc:
        logger.error("Anthropic: ページ取得失敗 %s", exc)
        return _build_models(resolver, "fallback")

    results: dict[str, tuple[float, float, str]] = {}

    # Claude Opus 4.6: $5 / $25
    in_price = extract_price(html, [
        r"opus[^\n]*?4\.6[^\n]*?\$\s*([\d.]+)",
        r"claude-opus-4[^\n]*?\$\s*([\d.]+)",
    ])
    out_price = extract_price(html, [
        r"opus[^\n]*?4\.6[^\n]*?\$[\d.]+[^\n]*?\$\s*([\d.]+)",
    ])
    fb_in, fb_out = fallback_map["Claude Opus 4.6"]
    pi, si = sanity_check(in_price, "Anthropic/Opus4.6/in", fb_in)
    po, so = sanity_check(out_price, "Anthropic/Opus4.6/out", fb_out)
    # 片側だけ抽出できた混成ペアは採用しない（取れた側も誤抽出のことが多い）
    if si != so:
        pi, po = fb_in, fb_out
    results["Claude Opus 4.6"] = (pi, po, si if si == so else "fallback")

    # Claude Sonnet 4.6: $3 / $15
    in_price = extract_price(html, [
        r"sonnet[^\n]*?4\.6[^\n]*?\$\s*([\d.]+)",
        r"claude-sonnet-4[^\n]*?\$\s*([\d.]+)",
    ])
    out_price = extract_price(html, [
        r"sonnet[^\n]*?4\.6[^\n]*?\$[\d.]+[^\n]*?\$\s*([\d.]+)",
    ])
    fb_in, fb_out = fallback_map["Claude Sonnet 4.6"]
    pi, si = sanity_check(in_price, "Anthropic/Sonnet4.6/in", fb_in)
    po, so = sanity_check(out_price, "Anthropic/Sonnet4.6/out", fb_out)
    # 片側だけ抽出できた混成ペアは採用しない（取れた側も誤抽出のことが多い）
    if si != so:
        pi, po = fb_in, fb_out
    results["Claude Sonnet 4.6"] = (pi, po, si if si == so else "fallback")

    # Claude Haiku 4.5: $1 / $5
    in_price = extract_price(html, [
        r"haiku[^\n]*?4\.5[^\n]*?\$\s*([\d.]+)",
        r"claude-haiku-4[^\n]*?\$\s*([\d.]+)",
    ])
    out_price = extract_price(html, [
        r"haiku[^\n]*?4\.5[^\n]*?\$[\d.]+[^\n]*?\$\s*([\d.]+)",
    ])
    fb_in, fb_out = fallback_map["Claude Haiku 4.5"]
    pi, si = sanity_check(in_price, "Anthropic/Haiku4.5/in", fb_in)
    po, so = sanity_check(out_price, "Anthropic/Haiku4.5/out", fb_out)
    # 片側だけ抽出できた混成ペアは採用しない（取れた側も誤抽出のことが多い）
    if si != so:
        pi, po = fb_in, fb_out
    results["Claude Haiku 4.5"] = (pi, po, si if si == so else "fallback")

    # 未スクレイプのモデルはフォールバック維持
    for name in _FALLBACKS:
        if name not in results:
            fb_in, fb_out = fallback_map.get(name, (0.0, 0.0))
            results[name] = (fb_in, fb_out, "fallback")

    return _build_models_from_results(results, resolver)


def _build_models(
    resolver: FallbackResolver, status: str
) -> list[ApiModel]:
    """
    Construct a list of ApiModel entries for all fallback models using provided prices and scrape status.
    
    Parameters:
        resolver (FallbackResolver): Fallback price/provenance resolver for the Anthropic provider.
        status (str): Scrape status value to assign to each ApiModel's `scrape_status` field.
    
    Returns:
        list[ApiModel]: ApiModel objects for every model key in the `_FALLBACKS` order with provider set to "Anthropic", metadata fields (`tag`, `cls`, `sub_ja`, `sub_en`) populated from module maps, prices taken from `resolver.prices`, and `scrape_status` set to `status`.
    """
    return [
        ApiModel(
            provider="Anthropic",
            name=n,
            tag=_TAG.get(n, ""),
            cls=_CLS.get(n, "tag-bal"),
            price_in=resolver.prices[n][0],
            price_out=resolver.prices[n][1],
            sub_ja=_SUB_JA.get(n, ""),
            sub_en=_SUB_EN.get(n, ""),
            scrape_status=status,  # type: ignore[arg-type]
            provenance=resolver.provenance(n, status == "success"),
        )
        for n in _FALLBACKS
    ]


def _build_models_from_results(
    results: dict[str, tuple[float, float, str]],
    resolver: FallbackResolver,
) -> list[ApiModel]:
    order = list(_FALLBACKS.keys())
    return [
        ApiModel(
            provider="Anthropic",
            name=n,
            tag=_TAG.get(n, ""),
            cls=_CLS.get(n, "tag-bal"),
            price_in=results[n][0],
            price_out=results[n][1],
            sub_ja=_SUB_JA.get(n, ""),
            sub_en=_SUB_EN.get(n, ""),
            scrape_status=results[n][2],  # type: ignore[arg-type]
            provenance=resolver.provenance(
                n, results[n][2] == "success", (results[n][0], results[n][1])
            ),
        )
        for n in order
        if n in results
    ]


_TAG = {
    _CLAUDE_FABLE_52:           "最上位 Flagship",
    _CLAUDE_MYTHOS_52:          "Restricted",
    _CLAUDE_FABLE_51:           "最上位 前世代",
    _CLAUDE_FABLE_5:            "最上位 前世代",
    _CLAUDE_OPUS_5_5:           "最新 Opus",
    _CLAUDE_OPUS_5:             "Stable",
    "Claude Opus 4.8":          "Stable",
    "Claude Opus 4.7":          "Stable",
    "Claude Opus 4.6":          "Stable",
    _CLAUDE_OPUS_4_5:           "Deprecated",
    _CLAUDE_SONNET_5_5:         "最新 Sonnet",
    _CLAUDE_SONNET_5:           "Stable",
    "Claude Sonnet 4.6":        "Stable",
    _CLAUDE_SONNET_4_5:         "Retired",
    _CLAUDE_HAIKU_5_5:          "最新 Haiku",
    "Claude Haiku 4.5":         "Fast",
    "Claude Haiku 3.5":         "Retired",
    "Claude Opus 4.1 (Legacy)": "Retired",
}
_CLS = {
    _CLAUDE_FABLE_52:           "tag-flag",
    _CLAUDE_MYTHOS_52:          "tag-flag",
    _CLAUDE_FABLE_51:           "tag-flag",
    _CLAUDE_FABLE_5:            "tag-flag",
    _CLAUDE_OPUS_5_5:           "tag-flag",
    _CLAUDE_OPUS_5:             "tag-flag",
    "Claude Opus 4.8":          "tag-flag",
    "Claude Opus 4.7":          "tag-flag",
    "Claude Opus 4.6":          "tag-flag",
    _CLAUDE_OPUS_4_5:           "tag-leg",
    _CLAUDE_SONNET_5_5:         "tag-flag",
    _CLAUDE_SONNET_5:           "tag-flag",
    "Claude Sonnet 4.6":        "tag-flag",
    _CLAUDE_SONNET_4_5:         "tag-leg",
    _CLAUDE_HAIKU_5_5:          "tag-mini",
    "Claude Haiku 4.5":         "tag-mini",
    "Claude Haiku 3.5":         "tag-leg",
    "Claude Opus 4.1 (Legacy)": "tag-leg",
}
_SUB_JA = {
    _CLAUDE_FABLE_52:           "最新最上位 / キャッシュ読取 $0.20 / Fast mode $16/$80",
    _CLAUDE_MYTHOS_52:          "検証プログラム認証組織限定 / キャッシュ読取 $0.20 / Fast mode $16/$80",
    _CLAUDE_FABLE_51:           "最上位モデル / 1M ctx / キャッシュ読取0.025x / 新トークナイザ",
    _CLAUDE_FABLE_5:            "最上位 前世代 / 1M ctx / 長期エージェント / 新トークナイザ",
    _CLAUDE_OPUS_5_5:           "現行フラッグシップ / 1M ctx / キャッシュ読取0.05x / Fast mode対応",
    _CLAUDE_OPUS_5:             "前世代フラッグシップ / 1M ctx / Fast mode対応 / 新トークナイザ",
    "Claude Opus 4.8":          "1M ctx / Adaptive thinking / Fast mode対応 / 新トークナイザ",
    "Claude Opus 4.7":          "SWE-bench 87.6% / コーディング特化 / 新トークナイザ",
    "Claude Opus 4.6":          "1M ctx / エージェントチーム / 旧トークナイザ",
    _CLAUDE_OPUS_4_5:           "非推奨 / 2027-01-22 提供終了予定 / 後継 Opus 5.5",
    _CLAUDE_SONNET_5_5:         "最新Sonnet / バランス型 / 新トークナイザ",
    _CLAUDE_SONNET_5:           "前世代Sonnet / 200K ctx / $2/$10 が恒久価格に確定",
    "Claude Sonnet 4.6":        "バランス最適 / 200K ctx / 前世代",
    _CLAUDE_SONNET_4_5:         "提供終了 (2026-11-30) / Bedrock のみ継続",
    _CLAUDE_HAIKU_5_5:          "最新Haiku / 100K超は $0.5/$2.5 / キャッシュ読取0.1x",
    "Claude Haiku 4.5":         "前世代Haiku / 高速・高ボリューム向け",
    "Claude Haiku 3.5":         "提供終了 (Bedrock/Google Cloud のみ継続)",
    "Claude Opus 4.1 (Legacy)": "提供終了 (Bedrock/Google Cloud のみ継続)",
}
_SUB_EN = {
    _CLAUDE_FABLE_52:           "Latest top-tier / cache reads $0.20 / Fast mode $16/$80",
    _CLAUDE_MYTHOS_52:          "Verified organizations only / cache reads $0.20 / Fast mode $16/$80",
    _CLAUDE_FABLE_51:           "Most capable / 1M ctx / 0.025x cache reads / new tokenizer",
    _CLAUDE_FABLE_5:            "Prev top-tier / 1M ctx / long-horizon agent / new tokenizer",
    _CLAUDE_OPUS_5_5:           "Current flagship / 1M ctx / 0.05x cache reads / Fast mode",
    _CLAUDE_OPUS_5:             "Prev flagship / 1M ctx / Fast mode / new tokenizer",
    "Claude Opus 4.8":          "1M ctx / Adaptive thinking / Fast mode / new tokenizer",
    "Claude Opus 4.7":          "SWE-bench 87.6% / coding-focused / new tokenizer",
    "Claude Opus 4.6":          "1M ctx / agent teams / previous tokenizer",
    _CLAUDE_OPUS_4_5:           "Deprecated / shutdown 2027-01-22 / successor Opus 5.5",
    _CLAUDE_SONNET_5_5:         "Latest Sonnet / balanced / new tokenizer",
    _CLAUDE_SONNET_5:           "Prev Sonnet / 200K ctx / $2/$10 now permanent",
    "Claude Sonnet 4.6":        "Optimal balance / 200K ctx / prev-gen",
    _CLAUDE_SONNET_4_5:         "Retired 2026-11-30 / Bedrock only",
    _CLAUDE_HAIKU_5_5:          "Latest Haiku / $0.5/$2.5 above 100K / 0.1x cache reads",
    "Claude Haiku 4.5":         "Prev Haiku / fast / high-volume use cases",
    "Claude Haiku 3.5":         "Retired (Bedrock / Google Cloud only)",
    "Claude Opus 4.1 (Legacy)": "Retired (Bedrock / Google Cloud only)",
}
