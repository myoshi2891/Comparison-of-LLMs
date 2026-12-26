"""Google AI Studio / Vertex AI 料金スクレイパー。

対象:
  - Google AI Studio: https://ai.google.dev/pricing
  - Vertex AI:        https://cloud.google.com/vertex-ai/generative-ai/pricing
"""

from __future__ import annotations
import logging
from datetime import date, datetime, timezone

from scraper.browser import get_page_text
from scraper.models import ApiModel, PriceProvenance

logger = logging.getLogger(__name__)

_URL_GOOGLE_AI = "https://ai.google.dev/pricing"
_URL_VERTEX = "https://cloud.google.com/vertex-ai/generative-ai/pricing"

# 3.6/3.7/3.8 Flash の $0.75/$3.75 特価はこの日付まで。以降は自動的に標準価格 $1.50/$7.50 へ切り替える。
_FLASH_PROMO_EXPIRY = date(2026, 12, 31)
_FLASH_PROMO_NAMES = {"Gemini 3.8 Flash", "Gemini 3.6 Flash"}
_FLASH_STANDARD_PRICE = (1.50, 7.50)

# 非推奨エイリアス・停止済みモデル → ルーティング先モデル（Flash 以外も含む。名前はテストが参照するため維持）。
# エイリアスは後継モデルとして課金されるため、価格（期限後の切り替えを含む）はルーティング先の _FALLBACKS から導出する。
_FLASH_ALIAS_TARGETS = {
    "Gemini 3.7 Flash": "Gemini 3.8 Flash",
    "Gemini 3.5 Flash": "Gemini 3.6 Flash",
    "Gemini 4 Argon": "Gemini 4 Carbon",              # 2026-12-15 停止
    "Gemini 2.5 Pro": "Gemini 3.8 Flash",             # 2026-12-01 停止
    "Gemini 2.5 Flash": "Gemini 3.5 Flash-Lite",      # 2026-12-01 停止
    "Gemini Omni 1.1 Flash": "Gemini Omni 1.2 Flash", # 2026-12-10 停止
}

# Gemini 4 Argon / Carbon の $2/$10 導入価格はこの日付まで。以降は標準価格 $4/$20。
# 切り替えは実行時判定のため、配信中の pricing.json へ反映するには 2026-12-01 以降に
# update.sh を実行して生成物をコミットする必要がある（月次更新で実施）。
_ARGON_NAME = "Gemini 4 Argon"
_ARGON_PROMO_EXPIRY = date(2026, 11, 30)
_ARGON_STANDARD_PRICE = (4.00, 20.00)


def _today_utc() -> date:
    # 実行ホストのタイムゾーン（JST 等）で期限判定が前倒しされないよう UTC 日付で判定する。
    return datetime.now(timezone.utc).date()


def _resolve_price(
    name: str, price_in: float, price_out: float, today: date
) -> tuple[float, float]:
    target = _FLASH_ALIAS_TARGETS.get(name)
    if target is not None:
        target_in, target_out = _FALLBACKS[target][:2]
        return _resolve_price(target, target_in, target_out, today)
    if name in _FLASH_PROMO_NAMES and today > _FLASH_PROMO_EXPIRY:
        return _FLASH_STANDARD_PRICE
    if name in {_ARGON_NAME, "Gemini 4 Carbon"} and today > _ARGON_PROMO_EXPIRY:
        return _ARGON_STANDARD_PRICE
    return price_in, price_out


_FALLBACKS: dict[str, tuple[float, float, str, str, str, str, str]] = {
    # name: (price_in, price_out, provider, tag, cls, sub_ja, sub_en)
    # https://aistudio.google.com/docs/pricing・/deprecations (2026-12-19, Standard text tokens)
    # Carbon の基準値は導入価格。2026-12-01 以降は _resolve_price が標準価格 $4/$20 を返す。
    "Gemini 4 Carbon":        (2.00, 10.00, "Google AI", "最新 Flagship", "tag-flag", "最上位推論 / 1M ctx / 標準価格 (導入価格は2026-11-30で終了)", "Top reasoning / 1M ctx / standard price (intro pricing ended 2026-11-30)"),
    "Gemini 4 Neon":          (3.00, 15.00, "Google AI", "最新 Pro", "tag-flag", "Gemini 4 世代 / 2026-11-18 リリース", "Gemini 4 generation / released 2026-11-18"),
    "Gemini Helium":          (1.50,  7.50, "Google AI", "最新 Balanced", "tag-bal", "2026-12-18 リリース", "Released 2026-12-18"),
    "Gemini 4 Hydrogen":      (1.50, 7.50, "Google AI", "最新 Balanced", "tag-bal", "高速・効率型 / 1M ctx / キャッシュ入力95%引き", "Fast and efficient / 1M ctx / 95% off cached input"),
    # 価格は _FLASH_ALIAS_TARGETS 経由で Carbon から導出する（下記の値は導入価格の写し）
    _ARGON_NAME:              (2.00,  10.00, "Google AI", "Deprecated", "tag-leg", "非推奨 / 2026-12-15 停止 / Gemini 4 Carbon へ自動ルーティング", "Deprecated / shut down 2026-12-15 / auto-routes to Gemini 4 Carbon"),
    "Gemini 3.1 Pro Preview": (2.00,  12.00, "Google AI", "Preview",  "tag-flag", "前世代 Pro / 1M ctx / 200K超は $4/$18", "Prev-gen Pro / 1M ctx / $4/$18 above 200K"),
    "Gemini 3.8 Flash":       (0.75,   3.75, "Google AI", "Stable", "tag-bal", "前世代Flash / 1M ctx / 2026-12-31までの特価 (以降 $1.5/$7.5)", "Previous-gen Flash / 1M ctx / promo through 2026-12-31 (then $1.5/$7.5)"),
    # 価格は _FLASH_ALIAS_TARGETS 経由で 3.8 Flash から導出する（下記の値は同額の写し）
    "Gemini 3.7 Flash":       (0.75,   3.75, "Google AI", "Deprecated", "tag-leg", "非推奨エイリアス / Gemini 3.8 Flash へ自動ルーティング (提供終了ではない)", "Deprecated alias / auto-routes to Gemini 3.8 Flash (not shut down)"),
    "Gemini 3.6 Flash":       (0.75,   3.75, "Google AI", "Fast",     "tag-bal",  "1M ctx / 2026-12-31までの特価 (以降 $1.5/$7.5)", "1M ctx / promo through 2026-12-31 (then $1.5/$7.5)"),
    "Gemini Omni 1.2 Flash":  (1.50,   9.00, "Google AI", "Multimodal", "tag-bal", "GA / テキスト出力 (動画出力は100万出力トークンあたり $12 / 最大15秒)", "GA / text output (video output $12 per 1M output tokens / up to 15 seconds)"),
    # 価格は _FLASH_ALIAS_TARGETS 経由で Omni 1.2 Flash から導出する（下記の値は同額の写し）
    "Gemini Omni 1.1 Flash":  (1.50,   9.00, "Google AI", "Deprecated", "tag-leg", "非推奨 / 2026-12-10 停止 / Gemini Omni 1.2 Flash へ自動ルーティング", "Deprecated / shut down 2026-12-10 / auto-routes to Gemini Omni 1.2 Flash"),
    # 提供終了日は「最短」の予告日（Google の deprecations ページ準拠）。実際の停止日は別途告知される。
    "Gemini Omni Flash Preview": (1.50,   9.00, "Google AI", "Deprecated", "tag-leg", "非推奨 Preview / 2026-10-22以降に提供終了 / 後継は Gemini Omni 1.2 Flash", "Deprecated preview / shutdown on or after 2026-10-22 / replaced by Gemini Omni 1.2 Flash"),
    # 価格は _FLASH_ALIAS_TARGETS 経由で 3.6 Flash から導出する（下記の値は同額の写し）
    "Gemini 3.5 Flash":       (0.75,   3.75, "Google AI", "Deprecated", "tag-leg", "非推奨エイリアス / Gemini 3.6 Flash へ自動ルーティング (提供終了ではない)", "Deprecated alias / auto-routes to Gemini 3.6 Flash (not shut down)"),
    "Gemini 3.5 Flash-Lite":  (0.30,   2.50, "Google AI", "Budget",   "tag-mini", "2026-07-21 新バジェット枠 / 1M ctx / 大量処理", "Jul 2026 new budget tier / 1M ctx / high-volume"),
    "Gemini 3.1 Flash-Lite":  (0.25,   1.50, "Google AI", "Budget",   "tag-mini", "バジェット枠 / 1M ctx / 音声入力は $0.50 / 2027-05-07 提供終了予定 (後継 3.5 Flash-Lite)", "Budget tier / 1M ctx / audio input $0.50 / shutdown 2027-05-07 (successor 3.5 Flash-Lite)"),
    # 価格は _FLASH_ALIAS_TARGETS 経由で 3.8 Flash から導出する（下記の値は停止前の価格）
    "Gemini 2.5 Pro":         (1.25,  10.00, "Google AI", "Deprecated", "tag-leg", "非推奨 / 2026-12-01 停止 / Gemini 3.8 Flash へ自動ルーティング", "Deprecated / shut down 2026-12-01 / auto-routes to Gemini 3.8 Flash"),
    "Gemini 3 Flash Preview": (0.50,   3.00, "Google AI", "Legacy",   "tag-leg",  "レガシー Preview (料金表に残存)", "Legacy preview (still on the price list)"),
    # 価格は _FLASH_ALIAS_TARGETS 経由で 3.5 Flash-Lite から導出する（下記の値は同額の写し）
    "Gemini 2.5 Flash":       (0.30,   2.50, "Google AI", "Deprecated", "tag-leg", "非推奨 / 2026-12-01 停止 / Gemini 3.5 Flash-Lite へ自動ルーティング", "Deprecated / shut down 2026-12-01 / auto-routes to Gemini 3.5 Flash-Lite"),
    "Gemini 2.5 Flash-Lite":  (0.10,   0.40, "Google AI", "Budget",   "tag-mini", "超低コスト / 1M ctx",           "Ultra low cost / 1M ctx"),
    "Gemini 2.5 Pro (Vertex)":        (1.25,  10.00, "Vertex AI", "GCP Enterprise", "tag-vtx",
                                       "Vertex 料金 / GCP SLA / ≤200K", "Vertex pricing / GCP SLA / ≤200K"),
    "Gemini 2.5 Pro >200K (Vertex)":  (2.50,  15.00, "Vertex AI", "Long Context",   "tag-vtx",
                                       "200K超コンテキスト / VPC Controls", ">200K context / VPC Controls"),
    "Gemini 2.5 Flash (Vertex)":      (0.30,   2.50, "Vertex AI", "GCP Fast",       "tag-vtx",
                                       "同Google AI料金 / GCP課金 / 1M", "Same as Google AI / GCP billing / 1M"),
    "Gemini 2.5 Flash-Lite (Vertex)": (0.10,   0.40, "Vertex AI", "GCP Budget",     "tag-vtx",
                                       "最安 / GCP無料枠あり / 1M", "Lowest cost / GCP free tier / 1M"),
}


def scrape(existing: list[ApiModel] | None = None) -> list[ApiModel]:
    """
    Builds API model pricing data for Google AI and Vertex AI from configured fallback values.
    
    Parameters:
        existing: Ignored; retained for interface compatibility.
    
    Returns:
        list[ApiModel]: One model entry for each configured fallback, each with
            `scrape_status` set to `"fallback"`.
    """
    logger.info("Google AI / Vertex AI: フォールバック値を使用（ライブ抽出は無効）")

    # 実行中に UTC 日付が変わっても、エイリアスと後継モデルの価格が食い違わないよう1回だけ取得する。
    today = _today_utc()
    models: list[ApiModel] = []
    for name, (price_in, price_out, provider, tag, cls, sub_ja, sub_en) in _FALLBACKS.items():
        price_in, price_out = _resolve_price(name, price_in, price_out, today)
        models.append(
            ApiModel(
                provider=provider,
                name=name,
                tag=tag,
                cls=cls,
                price_in=price_in,
                price_out=price_out,
                sub_ja=sub_ja,
                sub_en=sub_en,
                scrape_status="fallback",
                # ライブ抽出を行わない設計のため、出自は常にハードコード値。
                provenance=PriceProvenance(
                    origin="hardcoded", fallback_in=price_in, fallback_out=price_out
                ),
            )
        )
    return models
