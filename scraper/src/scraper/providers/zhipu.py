"""Zhipu(GLM) 料金スクレイパー。

対象: https://z.ai/pricing （国際版。bigmodel.cn は不可）
中国系 OSS 系ラボ。DeepSeek と同じ抽出パターン（cls="tag-oss"）。
"""

from __future__ import annotations
import logging

from scraper.browser import get_page_text, extract_price, model_key_pattern, sanity_check
from scraper.models import ApiModel
from scraper.provenance import FallbackResolver

logger = logging.getLogger(__name__)

_PROVIDER = "Zhipu(GLM)"
_URL = "https://z.ai/pricing"

_GLM_5_3 = "GLM-5.3"
_GLM_5_4 = "GLM-5.4"
_GLM_4_6 = "GLM-4.6"
_GLM_5_3_FLASHX = "GLM-5.3-FlashX"
_GLM_5_3_FLASH = "GLM-5.3-Flash"

# 別モデル名（本文中の "GLM flagship" 等は除く）とレコードの終端。ここを越えた価格は別レコードのもの。
_RECORD_END = r"\bglm(?!\s+[a-z])|</(?:p|tr|li|dl|section|article)\b|<dt\b"


def _gap(stop: str) -> str:
    """stop と $ を越えずに 80 単位まで読む断片を返す（長い属性で届かなくならないようタグは 1 単位と数える）。"""
    return rf"(?:(?!{stop})(?:<[^<>]*>|[^$<])){{0,80}}?"


# 標準入力の価格は output・cached のラベルを越えて探さない。
_INPUT_GAP = _gap(rf"{_RECORD_END}|\b(?:output|cached)\b")
_GAP = _gap(_RECORD_END)

# フォールバック価格（USD / 1M tokens）。https://docs.z.ai/guides/overview/pricing (2026-12-19)
_FALLBACKS: dict[str, tuple[float, float]] = {
    _GLM_5_4:         ( 1.40,  4.40),
    _GLM_5_3:         ( 1.40,  4.40),
    "GLM-5.2":        ( 1.40,  4.40),
    _GLM_4_6:         ( 0.60,  2.20),
    _GLM_5_3_FLASHX:  ( 0.37,  1.25),
    _GLM_5_3_FLASH:   ( 0.15,  0.50),
}
_TAG = {
    _GLM_5_4:         "最新 Flagship",
    _GLM_5_3:         "Stable",
    "GLM-5.2":        "Stable",
    _GLM_4_6:         "Budget",
    _GLM_5_3_FLASHX:  "Fast",
    _GLM_5_3_FLASH:   "Budget",
}
_CLS = {
    _GLM_5_4:         "tag-oss",
    _GLM_5_3:         "tag-oss",
    "GLM-5.2":        "tag-oss",
    _GLM_4_6:         "tag-oss",
    _GLM_5_3_FLASHX:  "tag-oss",
    _GLM_5_3_FLASH:   "tag-oss",
}
_SUB_JA = {
    _GLM_5_4:         "最新旗艦 / GLM-5.3 と同額 / キャッシュ入力 $0.26",
    _GLM_5_3:         "前世代旗艦 / OSS / 高コスパ",
    "GLM-5.2":        "前々世代旗艦 / OSS",
    _GLM_4_6:         "低コスト枠 / OSS / 前世代 (公式値へ修正)",
    _GLM_5_3_FLASHX:  "Flash の高速版 / OSS / 低遅延向け",
    _GLM_5_3_FLASH:   "最安クラス / OSS / 大量処理向け",
}
_SUB_EN = {
    _GLM_5_4:         "Latest flagship / same price as GLM-5.3 / cached input $0.26",
    _GLM_5_3:         "Prev flagship / OSS / cost-efficient",
    "GLM-5.2":        "Two gens back flagship / OSS",
    _GLM_4_6:         "Budget tier / OSS / prev-gen (corrected to official)",
    _GLM_5_3_FLASHX:  "Faster Flash variant / OSS / low latency",
    _GLM_5_3_FLASH:   "Cheapest class / OSS / high-volume",
}


def scrape(existing: list[ApiModel] | None = None) -> list[ApiModel]:
    """
    Extract Zhipu(GLM) model pricing and build API model records.
    
    Parameters:
    	existing (list[ApiModel] | None): Existing Zhipu(GLM) records used to supply prices if page retrieval fails.
    
    Returns:
    	list[ApiModel]: Model records with extracted prices or fallback prices.
    """
    logger.info("Zhipu(GLM): スクレイピング開始 %s", _URL)

    # 出自（provenance）ベースのフォールバック解決。判定ルールは provenance.py を参照。
    resolver = FallbackResolver.build(_PROVIDER, _FALLBACKS, existing)
    fallback_map = resolver.prices

    try:
        html = get_page_text(_URL, timeout_ms=40_000)
    except Exception:
        logger.exception("Zhipu(GLM): ページ取得失敗")
        return _build_fallback(resolver)

    models = []
    for name in _FALLBACKS:
        # ハードコード値ではなく fallback_map を見る（既存のスクレイプ成功値を尊重）
        fb_in, fb_out = fallback_map[name]
        # 未登録の派生版（"GLM-5.4-Air" / "GLM-5.4V" 等）は別モデルなので一致させない。
        key = model_key_pattern(name, _FALLBACKS) + r"(?![-.]?[a-z\d])"
        in_price = extract_price(html, [
            rf"{key}{_INPUT_GAP}\$([\d.]+)",
        ])
        out_price = extract_price(html, [
            rf"{key}{_GAP}\boutput\b{_GAP}\$([\d.]+)",
        ])
        pi, si = sanity_check(in_price, f"Zhipu/{name}/in", fb_in)
        po, so = sanity_check(out_price, f"Zhipu/{name}/out", fb_out)
        # 片側だけ抽出できた混成ペアは採用しない（取れた側も誤抽出のことが多い）
        if si != so:
            pi, po = fb_in, fb_out
        models.append(ApiModel(
            provider=_PROVIDER,
            name=name,
            tag=_TAG[name], cls=_CLS[name],
            price_in=pi, price_out=po,
            sub_ja=_SUB_JA[name], sub_en=_SUB_EN[name],
            scrape_status=si if si == so else "fallback",  # type: ignore[arg-type]
            provenance=resolver.provenance(name, si == "success" and so == "success", (pi, po)),
        ))
    return models


def _build_fallback(resolver: FallbackResolver) -> list[ApiModel]:
    """
    Build model records using the supplied fallback prices.
    
    Parameters:
    	resolver (FallbackResolver): Fallback price/provenance resolver for the Zhipu provider.

    Returns:
    	list[ApiModel]: Model records populated with fallback pricing and metadata.
    """
    return [
        ApiModel(
            provider=_PROVIDER,
            name=n, tag=_TAG[n], cls=_CLS[n],
            price_in=resolver.prices[n][0], price_out=resolver.prices[n][1],
            sub_ja=_SUB_JA[n], sub_en=_SUB_EN[n],
            scrape_status="fallback",
            provenance=resolver.provenance(n, False),
        )
        for n in _FALLBACKS
    ]
