# Gemini 4 Carbon 完全ガイド（中級〜上級者向け）

(最終更新日: 2026-11-16)

> **対象**: Gemini API / Google AI Studio / Gemini Enterprise Agent Platform（旧 Vertex AI 系）でエージェントや業務自動化を作る中級〜上級の開発者
> **モデルID**: `gemini-4-carbon`
> **調査基準日**: 2026年11月14日（一般提供開始 11月10日から4日後）
> **読み方**: Step 1 から順に読むと「選ぶ → 呼ぶ → 調整する → 移行する → 運用する」の流れで理解できます。各主張の末尾の `[S番号]` は、末尾「16. 補足」のソース一覧に対応します。

---

## 目次

1. [Carbonの位置づけ](#1-carbonの位置づけ)
2. [仕様と料金と提供面](#2-仕様と料金と提供面)
3. [性能をどう読むか](#3-性能をどう読むか)
4. [モデル選定](#4-モデル選定)
5. [最初のAPI呼び出し](#5-最初のapi呼び出し)
6. [thinking_levelの設計](#6-thinking_levelの設計)
7. [長い出力と長時間タスク](#7-長い出力と長時間タスク)
8. [Argonや3.xからの移行手順](#8-argonや3xからの移行手順)
9. [長期タスクのプロンプト設計](#9-長期タスクのプロンプト設計)
10. [マルチエージェント構成](#10-マルチエージェント構成)
11. [コストとレイテンシの最適化](#11-コストとレイテンシの最適化)
12. [セキュリティと信頼性](#12-セキュリティと信頼性)
13. [評価と本番導入の手順](#13-評価と本番導入の手順)
14. [よくある落とし穴](#14-よくある落とし穴)
15. [まとめ](#15-まとめ)
16. [補足 ベストプラクティスと根拠ソース](#16-補足-ベストプラクティスと根拠ソース)

---

## 0. この記事の信頼度ラベル

発表から日が浅いため、情報源ごとに信頼度が違います。本文では次のラベルを使います。

| ラベル | 意味 | 扱い方 |
|---|---|---|
| **公式** | Google / DeepMind / Google Cloud のブログ・ドキュメント | 仕様・料金・API挙動の根拠にする |
| **開発者発信** | 著名な開発者本人の投稿（Philipp Schmid、Simon Willison など） | 実運用の勘所として参考にする |
| **独立評価** | Artificial Analysis など第三者のベンチマーク | 公式数値と必ず突き合わせる |
| **二次情報** | 解説記事・まとめ・掲示板の報告 | 仮説として扱い、自社環境で再現する |

> **注意**: 順位や速度の数値は発表後も更新されます。本ガイドの数値は2026年11月14日時点の観測値です。意思決定の前に各ソースで再確認してください。

---

## 1. Carbonの位置づけ

Gemini 4 Carbon は、Google が「最も強いモデル」と位置づける Gemini 4 ファミリーの最上位です。コーディング、金融、法務、サイバーセキュリティ、科学といった複雑な実務で「深く掘る」仕事を想定しています [S5] [S6]。

### 1.1 Gemini 4 ファミリーの役割分担

| モデル | 位置づけ | 向く仕事 |
|---|---|---|
| **Gemini 4 Carbon** | 最上位。最難関タスク向け | 複雑なデバッグ、長時間の自律エンジニアリング、研究、深い調査 [S2] |
| **Gemini 4 Argon** | 大半の業務の標準 | 一般的なソフトウェア開発とナレッジワーク。応答が速く、1ターンあたりのトークン消費が少ない [S2] [S12] |
| **Gemini 4 Hydrogen** | 最も低コスト | 日常的なコーディングと軽量なエージェント作業（11月12日公開）[S12] [S19] |

Google は「Argon は大半の開発・業務に最適、Carbon は限界に挑むタスク向けで、より多くのトークンを使って徹底的に探索し検証ループを回す」と説明しています [S2]。つまり **Carbon は「常に最強だから使う」モデルではなく、「難しい仕事にだけ投入する」モデル** です。

### 1.2 リリースの流れ

```mermaid
flowchart LR
    A["10月中旬<br/>Gemini 4 Argon 公開"] --> B["10月28日<br/>Carbon 発表<br/>Fairwind限定提供"]
    B --> C["11月10日<br/>Carbon 一般提供"]
    C --> D["11月12日<br/>Hydrogen 公開"]
    D --> E["11月30日<br/>導入価格の期限"]
    E --> F["12月1日<br/>標準価格に移行<br/>入出力とも2倍"]
```

- 10月28日に発表された時点では、サイバー防御チーム向けの **Fairwind Program** 経由に限定されていました [S1]。
- 11月10日に開発者・企業・研究者・消費者へ拡大されました [S2]。
- 導入価格は **2026年11月30日まで** で、12月1日から2倍になります [S2] [S11]。

### 1.3 Carbon の「強み」を3行で

1. **長期（ロングホライズン）の自律作業**: Google社内では、数日にわたり行き詰まりを乗り越えて大規模コードベースの根本原因を特定・修正する事例が報告されています [S1]。
2. **サイバーセキュリティ**: 脆弱性の発見・悪用検証・修正の各段階で最先端の成績を主張しています [S1] [S2]。
3. **誠実さと範囲遵守**: 根拠のない主張の削減、曖昧さがあるときの確認、スコープ逸脱の抑制を重点的に改善したと説明されています [S1] [S2]。

---

## 2. 仕様と料金と提供面

### 2.1 仕様

| 項目 | 内容 | 出典 |
|---|---|---|
| モデルID | `gemini-4-carbon`（サイバー向け: `gemini-4-carbon-cyber-permissive`、Fairwind 承認プロジェクトのみ） | [S5] [S6] |
| ステータス | GA（リリース日 2026-11-10） | [S5] |
| コンテキスト | 入力・思考・出力で共有する **1,048,576 トークン** | [S3] [S5] |
| 最大出力 | long decode 利用時の 1,048,576 トークン枠から、入力トークン・思考トークン・関数呼び出しトークンをすべて差し引いた残りが見える出力の上限（例: 入力・思考・関数呼び出しが各 100,000 なら出力は最大 748,576） | [S3] [S6] |
| 入力モダリティ | テキスト、画像、音声、動画（Gemini API では PDF やコードも直接入力可）。出力はテキスト | [S3] [S5] |
| 思考レベル | `low` / `medium`（既定）/ `high`（cyber-permissive 版の既定） | [S6] [S7] |
| 対応機能 | Thinking、システム指示、構造化出力、暗黙的コンテキストキャッシュ、エージェント的な動画理解 | [S5] |
| 非対応（Agent Platform のモデルページ記載） | RAG Engine、チューニング、Gemini Live API | [S5] |
| 対応API | GenerateContent、Interactions、Count Tokens、Chat Completions | [S5] |
| 知識カットオフ | 2026年3月（二次情報） | [S17] |

> **ポイント**: 非対応機能は **提供面（Gemini API か Agent Platform か）で異なる** 可能性があります。導入前に、自分が使う面のモデルページで機能表を確認してください [S5] [S9]。

### 2.2 料金

| 区分（グローバルエンドポイントの標準料金） | 入力（100万トークン） | キャッシュ入力 | 出力（100万トークン） |
|---|---|---|---|
| 導入価格（〜2026-11-30、通常の `gemini-4-carbon`） | $2.00 | $0.10 | $10.00 |
| `gemini-4-carbon-cyber-permissive`（11月も導入割引なし） | $4.00 | $0.20 | $20.00 |
| 標準価格（2026-12-01〜） | $4.00 | $0.20 | $20.00 |

- 上表はグローバルエンドポイントの標準（Standard PayGo）料金です。Priority PayGo やリージョン指定（グローバル以外）のエンドポイントでは単価が高くなる場合があり、期間限定の優先料金が設定されることもあります。予算を立てる前に、利用する区分とリージョンの料金を[公式Agent Platform料金表](https://cloud.google.com/model-garden/pricing)で確認してください。
- キャッシュ入力は入力単価の **95% 割引** です [S1]。
- Cyber Permissiveは導入割引の対象外です（[公式Agent Platform料金表](https://cloud.google.com/model-garden/pricing)）。
- Argon と同じ単価ですが、**Carbon は1タスクあたりのトークン消費が多くなりがち** なので、実コストは単価だけでは決まりません [S12] [S17]。
- Simon Willison は「Argon と Carbon が同価格なのは分かりにくい」と指摘し、Argon は1ターンのトークン消費が少ないため実質的な差が出ると整理しています [S12]。

### 2.3 どこで使えるか

| 対象 | 入口 |
|---|---|
| 開発者 | Gemini API 有料枠（Google AI Studio、Android Studio） |
| 企業 | Gemini for business、Agent Platform、Antigravity、CodeMender |
| 一般ユーザー | Google AI Ultra 加入者向けに Gemini アプリ、AI Mode、Antigravity |
| 研究者 | 申請制で Antigravity の最上位利用枠を6か月無償（順次受け入れ） |
| サイバー防御 | Fairwind Program に申請（`cyber` 版） |

出典: [S2] [S3]。AI Pro 加入者は Argon が中心で、アプリ内の Carbon は Ultra 向けです [S17]。

---

## 3. 性能をどう読むか

### 3.1 Google が公表している主な数値（公式）

| 領域 | 指標 | 結果 | 出典 |
|---|---|---|---|
| 脆弱性発見 | SEC-bench Pro | 88.2% | [S1] |
| 脆弱性の悪用検証 | ExploitGym | 54.8% | [S1] |
| 修正（パッチ） | CWE-bench | 71.0% | [S1] |
| Web開発 | WebDev Arena | +89 Elo で 4位（1768） | [S1] |
| 不正行為抑制 | Terminal-Bench 4.0 | 成功した不正 0.0%、試行 0.4% | [S1] |
| プロンプトインジェクション | Gray Swan IPI | 攻撃成功率 0.0%（Argon は 0.7%） | [S1] |
| 根拠のない主張 | 社内テスト | Argon 比で約半減 | [S1] |
| 過剰実行 / 過少実行 | 社内テスト | それぞれ 26% / 29% 削減 | [S1] |
| エージェント誠実性 | 375タスク | 合格率 92%（Argon は 70%） | [S2] |
| 実務ベンチ | CursorBench 4.0、Perplexity WANDR、Zapier AutomationBench | 1位、次点の外部モデルよりタスク当たりコストが2倍以上低いと主張 | [S2] |

> **読み方の注意**: 上表の多くは Google 自身の測定です。サイバー系は **ガードレールなしの条件** で評価されたと明記されており、一般提供版の挙動とは異なります [S1]。

### 3.2 独立評価の見え方

| 評価者 | 観測値 | メモ |
|---|---|---|
| Artificial Analysis（Intelligence Index v5） | 発表時 59 で首位。その後の更新で 60、他モデルの追い上げにより順位は変動 | 順位は時期で変わるため、引用時は日付を添える [S14] [S17] |
| Artificial Analysis（Coding Agent Index） | Antigravity CLI 利用で 59（Claude Code + Opus 5.5 は 62） | コーディングエージェントでは首位ではない [S14] [S26] |
| Artificial Analysis（AA-Omniscience） | 正答率は Argon より約10ポイント向上。一方で **幻覚率は 4% から 11% に上昇** | それでも全モデル中2番目に低い水準 [S16] [S26] |
| ARC Prize / Vals AI / Arena | 項目により首位〜上位。ARC-AGI-3 では差を付けられたとの報告 | 二次情報経由。一次ページで再確認 [S17] |

### 3.3 速度と冗長性

- Artificial Analysis のデータでは、Carbon は **冗長（出力トークンが多い）側** に位置し、出力速度は計測により 80〜96 トークン/秒、High での最初の回答トークンまでの時間は 1分超と報告されています [S15] [S17]。
- Hacker News では「待ち時間が長く実用になりにくい」という報告と、「未完成の論文に他モデルが見落とした指摘をくれた」という肯定的な報告が混在しています [S17] [S28]。

### 3.4 読み取りのまとめ

```mermaid
flowchart TD
    A["ベンチマーク数値を見る"] --> B{"出典は誰か"}
    B -- "Google自身" --> C["上限値の目安として扱う<br/>条件 ガードレール有無を確認"]
    B -- "独立評価" --> D["順位より得点差とコストを見る<br/>測定日を記録"]
    B -- "掲示板 解説記事" --> E["仮説として扱う"]
    C --> F["自社タスクで再測定"]
    D --> F
    E --> F
    F --> G["採用判断"]
```

---

## 4. モデル選定

### 4.1 判断フロー

```mermaid
flowchart TD
    S["タスクの特性を確認"] --> Q1{"最難関タスクか<br/>長時間の自律作業 深い調査 複雑なデバッグ"}
    Q1 -- "いいえ" --> Q2{"コストと速度が最優先か"}
    Q2 -- "はい" --> H["Gemini 4 Hydrogen を検証"]
    Q2 -- "いいえ" --> A["Gemini 4 Argon を既定にする"]
    Q1 -- "はい" --> Q3{"誤答のコストが高いか"}
    Q3 -- "はい" --> V["Carbon に検証工程を併用<br/>幻覚率を自社データで測定"]
    Q3 -- "いいえ" --> C["Carbon を採用<br/>thinking_level は medium から"]
```

### 4.2 Argon と Carbon の使い分け早見表

| 観点 | Argon | Carbon |
|---|---|---|
| 位置づけ | 大半の開発・業務の標準 | 限界に挑むタスク専用 |
| トークン消費 | 少なめ | 多め（探索と検証ループを回す）|
| 応答速度 | 速い | 遅い傾向 |
| 幻覚率（AA-Omniscience） | 4% | 11% |
| 誠実性（エージェント誠実性ベンチ） | 70% | 92%（Google報告） |
| 切替コスト | － | Argon からはモデルID変更のみで移行可能 [S3] [S10] |

### 4.3 「2段構え」が基本戦略

Google の開発者ガイドは、**Carbon を計画・調整・最終検証に、実装の並列スライスを Argon や Gemini 3.8 Flash に委譲する** 構成を推奨しています [S3] [S4]。Philipp Schmid（Google AI Studio）も同様に、アーキテクチャとコードレビューに Carbon、並列編集に 3.8 Flash を当てる使い方を紹介しています [S10]。

---

## 5. 最初のAPI呼び出し

### 5.1 前提

- SDK は最新版へ。Interactions API の自動継続（automatic continuation）を使うには、Python `google-genai` 2.34.0 以上、JS/TS `@google/genai` 2.32.0 以上、Go 1.77.0 以上、Java 1.80.0 以上が目安です [S6]。
- Gen AI SDK の具体的な引数名は更新されるため、実装前に公式ドキュメントで確認してください。以下は考え方を示す最小例です。

### 5.2 Python（GenerateContent）

```python
from google import genai
from google.genai import types

client = genai.Client()  # 環境変数 GEMINI_API_KEY を使用

# 調査用の代表例。実際の調査では対象リポジトリの認証関連コードへ置き換える。
repository_code = '''
# auth/session.py
import asyncio
import secrets

sessions = {"old-token": {"user_id": "demo"}}

async def rotate_session(token):
    session = sessions.get(token)
    if session is None:
        raise ValueError("invalid session")
    await asyncio.sleep(0)  # 監査ログの非同期保存などによる待機を再現
    sessions.pop(token, None)
    new_token = secrets.token_urlsafe(32)
    sessions[new_token] = session
    return new_token
'''

response = client.models.generate_content(
    model="gemini-4-carbon",
    contents=f"次のリポジトリ抜粋の認証フローを調査してください。同じトークンで並行呼び出しした際の競合状態の根本原因と、最小限の修正案を示してください。\n\n{repository_code}",
    config=types.GenerateContentConfig(
        thinking_config=types.ThinkingConfig(thinking_level="medium"),
        # temperature / top_p / top_k は指定しない（無視され、警告になる）
    ),
)

print(response.usage_metadata)  # 思考トークンも課金対象なので、候補なしを含む失敗時も先に記録する
if not response.candidates:
    raise RuntimeError("応答に候補がありません")
finish_reason = response.candidates[0].finish_reason
if finish_reason == types.FinishReason.MAX_TOKENS:
    raise RuntimeError("MAX_TOKENSで中断しました。回答は未完了です。出力予算やタスク分割を見直してください。")
if finish_reason != types.FinishReason.STOP:
    # SAFETY・RECITATION などで止まった応答は、欠落や途中までの本文を表示せず失敗として扱う
    raise RuntimeError(f"応答は正常完了していません: {finish_reason}")
print(response.text)
```

### 5.3 チェックポイント

| 項目 | 推奨 | 理由 |
|---|---|---|
| `thinking_level` | まず `medium` | 既定値。Schmid も「ほぼすべてに medium を使う」と述べている [S10] |
| `temperature` など | 指定しない | Carbon では無視され、非推奨警告が出る [S3] [S7] |
| 使用量の記録 | `usage_metadata` を毎回保存 | 思考トークンも含め全トークンが課金される [S7] |
| Interactions API の値 | 小文字（`"low"` `"medium"` `"high"`） | Agent Platform のドキュメントに記載 [S6] |

---

## 6. thinking_levelの設計

`thinking_level` は **品質・遅延・トークン消費を決める最大のつまみ** です。Carbon は `low` / `medium` / `high` の3段階です [S6]。

### 6.1 目安表（公開情報から整理）

> 公式表の文言そのものではなく、公式ガイドと開発者の発言から編集者が整理した目安です。

| レベル | 向く場面 | 注意点 |
|---|---|---|
| `low` | 定型的な抽出、分類、短い変換（ただし Argon や Hydrogen の方が適する場合が多い） | Carbon を使う意義が薄れやすい |
| `medium`（既定） | 大半のコーディング、分析、エージェントの計画・レビュー | まずここから。オーケストレーター役にも推奨 [S3] [S10] |
| `high` | 難しいバグの根本原因調査、長大な証明、最終監査 | 遅延とコストが増える。Artificial Analysis では最上位の指数だが、1タスク当たりのコストも最大 [S15] |

Artificial Analysis の公開データでは、**Medium の方が High よりタスク当たりコストが低い**（$6.59 対 $7.76、標準価格換算）と報告されています [S15]。差が小さい場合は medium を既定にし、失敗したタスクだけ high で再実行する運用が合理的です。

### 6.2 選び方のフロー

```mermaid
flowchart TD
    S["新規タスク"] --> M["まず medium で実行"]
    M --> R{"品質は十分か"}
    R -- "はい" --> L{"単純で定型的か"}
    L -- "はい" --> LO["low または Argon を試す"]
    L -- "いいえ" --> K["medium を維持"]
    R -- "いいえ 推論不足の兆候" --> Hh["high に上げて再評価"]
    Hh --> HQ{"high の結果は品質要件を満たすか"}
    HQ -- "はい" --> R2{"コストと遅延は許容内か"}
    HQ -- "いいえ" --> D["タスク分割 または別モデルへ委譲"]
    R2 -- "はい" --> K2["high を採用"]
    R2 -- "いいえ" --> D
```

### 6.3 思考トークンの落とし穴

- Gemini 4 では **思考トークンや、グラウンディング利用時の内部ツール指示・関数宣言も含め、モデルが処理した全トークンが課金対象** です [S7]。ただし Google 検索グラウンディングが提供した入力トークンは入力課金の対象外と料金表に記載されています([公式Agent Platform料金表](https://cloud.google.com/vertex-ai/generative-ai/pricing))。11.2節の試算はこの分を区別せず含めるため、グラウンディング利用時は実際より高めに出ます。
- 思考が長くなって出力上限に達し、回答が途中で切れる問題が起こり得ます。Argon の long decode ガイドは、無効のままだと `MAX_TOKENS` による不完全な生成が増える可能性を指摘しています [S21]。次章で対策します。

---

## 7. 長い出力と長時間タスク

### 7.1 統合された 100万トークン枠

Carbon（と Argon）では、入力・思考・出力が **1つの 1M トークン枠を共有** します。通常の1リクエストの出力上限（ストリーミングで約64K、非ストリーミングREST で約32K）を超える必要があるときは **long decode** を使います [S3] [S6] [S21]。

### 7.2 long decode の要点

| 項目 | 内容 | 出典 |
|---|---|---|
| 何をするか | 1回の生成を複数セグメントに分け、1,048,576 トークン枠から入力と思考の分を除いた残りまで出力を継続する | [S6] |
| 使う手順 | Agent Platform では **`v1beta1` エンドポイント**を使う（`v1` は非対応。Gen AI SDK は `http_options` で `api_version='v1'` を指定しない限り `v1beta1`）。SDK の既定の出力枠は、ストリーミングと、自動継続が有効な `v1beta1` の非ストリーミング `generate_content` では 65,536、`automatic_continuation=False` の非ストリーミング `generate_content` では 1 セグメント 32,768。1 回の応答がこの枠を超えるときだけ `max_output_tokens` を枠より大きく設定し、ストリーミングで切断からの再開が必要な場合は SDK の自動継続を無効にし、7.3節のチェックポイント付きループ（未確定 parts を破棄し、保存済み `continuation_token` で再送）で継続する（切断時の再開を要しない非ストリーミング呼び出しに限り SDK の自動継続に任せてよい）。**SDK を使わない非ストリーミング REST の直接呼び出しでは 1 セグメント上限が 32,768 であり、`max_output_tokens` を上げるだけでは足りない**。最初のリクエストは `continuation_token` なしで送り、`finishReason` が `CONTINUATION` の応答で返された `continuation_token` を付けて同じリクエストを再送するクライアント側の継続ループを実装する（7.3節のフロー。引数名は[公式Long Decode](https://ai.google.dev/gemini-api/docs/generate-content/long-decode)で確認） | [S6] [S7] |
| 自動継続 | 現行 SDK では**既定で有効**（例: GenerateContent は Python `google-genai` 2.30.1 以上）。`v1` を使っている場合は SDK の更新や継続の有効化だけでは足りず、エンドポイントの変更が必要 | [S6] |
| 向く用途 | 複数ファイルの差分生成、長大なテストスイート、長い証明、出力上限で打ち切られる評価ハーネス | [S3] [S6] |
| 向かない用途 | 遅延に敏感なリクエスト（数分かかることがある） | [S6] [S21] |
| 注意 | 古い SDK や OpenAI 互換レイヤーでは継続トークンで長い応答を取得できない | [S6] |
| 注意 | `promptTokenCount` はターンを重ねて累積的に増える | [S21] |
| データ保持 | `generateContent` / `streamGenerateContent` 経由の long decode は ZDR 対応と案内されているが、これらのメソッドを使うだけでゼロデータ保持（ZDR）が保証されるわけではない。Carbon 既定の永続キャッシュ（durable caching）、Agent Platform における派生キャッシュデータの最大24時間保持、グラウンディング利用時の保持など、プロジェクト設定と適用される保持条件を必ず確認する | [S6] [S7] [S21] |

> **誤解しやすい点**: long decode は「回答を長くする」機能ではなく、**モデルが考える余地を増やして完結した回答を返させる** 機能です。推論の深さは `thinking_level` で制御します [S6]。

### 7.3 判断フロー

```mermaid
flowchart TD
    A["1回の応答で必要な出力量"] --> M{"呼び出し方式"}
    M -- "ストリーミング" --> B{"64K トークンを超えるか<br/>または思考で上限に達しがちか"}
    M -- "非ストリーミング SDK<br/>5章の generate_content" --> SV{"api_version と自動継続の設定"}
    SV -- "v1beta1 で自動継続が有効（SDK 既定）" --> SB{"65,536 トークンを超えるか<br/>または思考で上限に達しがちか"}
    SV -- "v1beta1 で automatic_continuation=False（手動呼び出し）" --> SM{"1 セグメント上限の 32,768 トークンを超えるか<br/>または思考で上限に達しがちか"}
    SV -- "api_version='v1'（long decode 非対応）" --> SV1{"32,768 トークンを超えるか<br/>または思考で上限に達しがちか"}
    SB -- "いいえ" --> C["通常の generate_content"]
    SB -- "はい" --> D
    SM -- "いいえ" --> C
    SM -- "はい" --> D
    SV1 -- "いいえ" --> C
    SV1 -- "はい（v1beta1 へ変更する）" --> D
    M -- "非ストリーミング REST" --> NB{"32,768 トークンを超えるか<br/>または思考で上限に達しがちか"}
    NB -- "いいえ" --> NR["通常の非ストリーミング REST<br/>generateContent をそのまま呼び出す"]
    NB -- "はい" --> D
    M -- "非ストリーミング Interactions" --> IB{"65,536 トークンを超えるか<br/>または思考で上限に達しがちか"}
    IB -- "いいえ" --> IM{"自前フォアグラウンドループで<br/>32,768 トークン超により継続が必要か"}
    IM -- "いいえ（SDK 既定の自動継続を含む）" --> NI["通常の非ストリーミング Interactions<br/>interactions.create をそのまま呼び出す"]
    IM -- "はい（32,768 トークンで継続が必要）" --> ACC
    IB -- "はい" --> D
    B -- "いいえ" --> SAPI{"どのAPIのストリーミングか"}
    SAPI -- "GenerateContent" --> CS["通常のストリーミング<br/>SDK の generate_content_stream または REST の streamGenerateContent で逐次出力し<br/>現在のモデルターンの出力partsを蓄積(新ターン開始時に空にする)"]
    CS --> CSEND{"最終チャンクの finishReason は何か"}
    CSEND -- "STOP" --> CSFC{"現在のモデルターンの蓄積partsに<br/>functionCallがあるか(過去ターンは判定しない)"}
    CSFC -- "はい" --> CSACT["各functionCallを承認ゲートに通す 12.2節<br/>承認したものだけ実行し functionResponse を返す<br/>拒否は拒否結果を functionResponse として返す<br/>現在のモデルターンのpartsを会話履歴に保持し次の通常ストリーミングを送る<br/>function_calling_config の mode ANY など強制モードを設定した場合は<br/>強制された呼び出しの完了後に、allowed_function_names がある場合は許可リストを維持したまま mode VALIDATED など非強制モードへ切り替え、<br/>許可リストがない場合は外すか mode AUTO へ切り替えて送る(AUTO や未設定ならそのまま再送)"]
    CSACT --> CS
    CSFC -- "いいえ" --> CSDONE["蓄積した現在ターンのpartsを会話履歴に保持して完了<br/>(表示は思考サマリーでないtextパートだけを結合)"]
    CSEND -- "MAX_TOKENS や異常終了" --> CSERR["未完了失敗として扱う(部分出力を完了扱いにしない)"]
    SAPI -- "Interactions" --> SACC
    B -- "はい" --> D{"遅延に敏感か"}
    D -- "はい" --> E["タスクを分割して対応"]
    D -- "いいえ" --> F["long decode を使う<br/>v1beta1 と max_output_tokens を設定"]
    F --> API{"どのAPIで呼び出すか"}
    API -- "GenerateContent" --> GACC["現在のモデルターンの各セグメントの出力partsを順に蓄積(新しいモデルターンの開始時に蓄積を空にする)<br/>自前ストリームは新しいcontinuation_tokenが届くたびに未確定バッファのpartsを確定蓄積へ移してから最新continuation_tokenをチェックポイント保存し<br/>チェックポイント後のpartsは次のチェックポイントまで未確定バッファへ分けて保持<br/>SDKのストリームでも自動継続を無効にし、このチェックポイント付き自前ループで継続する<br/>自前ループ(SDK・RESTとも)ではセグメントごとのusageを合算する"]
    GACC --> GDROP{"自前ストリームが<br/>finishReason 前に切断されたか"}
    GDROP -- "はい チェックポイントあり" --> GRES["未確定バッファのpartsを破棄し<br/>最新チェックポイントまでの蓄積は保持<br/>保存済みcontinuation_tokenで現在ターンのリクエスト(contents systemInstruction tools generationConfig と更新済みの toolConfig(function_calling_config を含む))を再送して再開"]
    GDROP -- "はい チェックポイントなし" --> GRST["未確定バッファを破棄し<br/>continuation_tokenなしで現在ターンのリクエスト(更新済みの toolConfig を含む)を最初から再送"]
    GRES --> GACC
    GRST --> GACC
    GDROP -- "いいえ" --> CONT{"finishReason は何か"}
    CONT -- "CONTINUATION" --> NEXT["未確定バッファを確定し最新continuation_tokenを更新<br/>現在ターンの contents systemInstruction tools<br/>generationConfig(maxOutputTokens と設定時の thinkingConfig を含む)と<br/>現在の toolConfig(function_calling_config を含む。ツール結果送信時に更新した場合はその更新済み設定)を<br/>毎hopそのまま再送し 最新の continuation_token を付ける"]
    NEXT --> GACC
    CONT -- "STOP" --> GCOMMIT["未確定バッファのpartsを確定蓄積へ移す"]
    GCOMMIT --> GFC{"現在のモデルターンの蓄積partsに<br/>functionCallがあるか(過去ターンは判定しない)"}
    GFC -- "はい" --> GACT["各functionCallを承認ゲートに通す 12.2節<br/>承認したものだけ実行し functionResponse を返す<br/>拒否は拒否結果を functionResponse として返す"]
    GACT --> GCALL["現在のモデルターンのpartsを会話履歴に保持して蓄積と保存済みcontinuation_tokenを空にし<br/>functionResponse を含めて次のリクエストを送る<br/>function_calling_config の mode ANY など強制モードを設定した場合は<br/>強制された呼び出しの完了後に、allowed_function_names がある場合は許可リストを維持したまま mode VALIDATED など非強制モードへ切り替え、<br/>許可リストがない場合は外すか mode AUTO へ切り替えて送る(AUTO や未設定ならそのまま再送)<br/>この結果送信で使った更新済み toolConfig(function_calling_config を含む)を現在の設定として保持し、後続の継続hop・リカバリでもそのまま再送する(元の ANY へ戻さない)<br/>(新しいターンで最初のチェックポイント前に切断された場合はチェックポイントなしとして再送)<br/>最終回答が得られるまで繰り返す"]
    GCALL --> GACC
    GFC -- "いいえ" --> GJOIN["蓄積した全セグメントのpartsを会話履歴に保持<br/>表示する回答は思考サマリーでないtextパートだけを結合"]
    GJOIN --> G["累積トークンと課金を監視"]
    CONT -- "MAX_TOKENS" --> MTOK{"continuation_token が返されたか"}
    MTOK -- "はい" --> RAISE["蓄積したpartsを保持し<br/>max_output_tokens を累積の上限として引き上げ<br/>現在ターンの各フィールド・更新済みの toolConfig(function_calling_config を含む)と<br/>同じ continuation_token で再開<br/>STOP までは部分出力を採用しない"]
    RAISE --> GACC
    MTOK -- "いいえ" --> GERR["未完了として扱い 部分出力を採用しない"]
    CONT -- "SAFETY など" --> GERR
    API -- "Interactions 非ストリーミング" --> ACC["終端状態のhop出力テキストとusageを蓄積<br/>(in_progress / queued の中間状態は蓄積しない)"]
    ACC --> IINT{"後続hopで応答前に<br/>ContinuationInterruptedErrorが送出されたか"}
    IINT -- "はい" --> IREC["例外のpartial_interaction(受信済み出力とusage)を保持<br/>例外のinteraction IDとcontinuation_tokenで再開<br/>store=Falseはこれまでの会話・ツール呼び出しと結果を含む現在ターンの完全な入力と<br/>元のモデル ツール system instruction(設定時) 現在の生成設定(ツール結果送信時に更新した場合はその更新済み設定)も再送<br/>再開手順・属性名は公式SDKで確認"]
    IREC --> ACC
    IINT -- "いいえ" --> IST{"status は何か<br/>requires_continuation と requires_action を完了扱いにしない"}
    IST -- "in_progress queued<br/>バックグラウンド実行" --> IPOLL["interactions.get で<br/>終端状態になるまでポーリング<br/>(途中のスナップショットは蓄積しない)"]
    IPOLL --> ICOLL["終端状態になった interaction の<br/>結合済み出力と usage を1回だけ蓄積"]
    ICOLL --> IST
    IST -- "requires_action" --> IACT["ツール呼び出しを承認ゲートに通す 12.2節"]
    IACT -- "承認" --> IRUN["クライアント側でツールを実行し<br/>毎回の結果送信リクエストでも同じtools宣言とsystem_instruction(設定時)・generation_configを再送する<br/>(ツールBなど別ツールへのアクセスとシステム指示・生成設定を後続ターンで維持)<br/>store=True はこのinteractionのidと同じtools宣言・system_instruction(設定時)・generation_configで結果を送る<br/>store=False は元の入力とこれまでの全ツール呼び出し・結果の会話履歴を累積し<br/>最新のmodelのstepsとfunction_result 同じtools宣言・system_instruction(設定時)・generation_configを含めて再送する<br/>tool_choice=any など強制モードを設定した場合は、許可リスト(tool_choice.allowed_tools.tools)があれば維持したまま mode を auto に変更し、なければ外すか auto へ切り替えて送る(auto や未設定ならそのまま再送)<br/>この結果送信で使った更新済み generation_config を現在の生成設定として保存し、後続の継続hop・リカバリでも同じ更新済み設定を使い続ける(元の any へ戻さない)"]
    IACT -- "拒否" --> IREJ["拒否をツール結果として送る 実行はしない<br/>送り方は承認時と同じくtools宣言・system_instruction(設定時)・generation_configを含めstoreで分ける<br/>tool_choice=any など強制モードを設定した場合は承認時と同様に非強制モードへ切り替え(許可リストがあれば維持)、<br/>更新済み generation_config を現在の生成設定として保存して後続の継続hop・リカバリでも使い続ける(元の any へ戻さない)"]
    IRUN --> ACC
    IREJ --> ACC
    IST -- "requires_continuation store=True<br/>automatic_continuation=False の自前ループ" --> ISS["previous_interaction_id と continuation_token に加え<br/>元のモデル 元のtools宣言(設定時) system instruction(設定時)<br/>max_output_tokens を含む現在の生成設定(更新済みの場合はその設定)を毎hop同じ設定で再送して継続を送る"]
    IST -- "requires_continuation store=False<br/>automatic_continuation=False の自前ループ" --> ISL["これまでの会話・ツール呼び出しと結果を含む現在ターンの完全な入力と<br/>同じモデル ツール system instruction(設定時) 現在の生成設定(更新済みの場合はその設定)に<br/>continuation_token を付けて毎hop同じ設定で再送する"]
    ISS --> ACC
    ISL --> ACC
    IST -- "completed" --> JOIN["蓄積した全hopの出力を結合して採用"]
    JOIN --> G
    IST -- "incomplete" --> IINC{"continuation_token が返されたか"}
    IINC -- "はい" --> IRES["蓄積したhopの出力を保持し<br/>max_output_tokens を累積の上限として引き上げ<br/>store=True は previous_interaction_id と continuation_token に加え 元のモデル ツール(設定時) system instruction(設定時) 現在の生成設定(更新済みの場合はその設定)を再送して継続<br/>store=False はこれまでの会話・ツール呼び出しと結果を含む現在ターンの完全な入力と 元のモデル ツール system instruction(設定時) 現在の生成設定(更新済みの場合はその設定)に continuation_token を付けて再送"]
    IRES --> ACC
    IINC -- "いいえ" --> ERR["例外として扱い 部分出力を採用しない"]
    IST -- "failed cancelled" --> ERR
    API -- "Interactions ストリーミング" --> SACC["modelの全step(thought stepとその署名を含む)を<br/>欠落・改変せず受信順に保持し、保持したstepから回答バッファとツール呼び出し状態を構築<br/>model_outputのstep.startに初期テキストがあればそのstepのstep.delta処理前に回答バッファへ追記し<br/>続くstep.deltaのうちdelta.typeがtextの差分を重複なく順に追記<br/>(thought_summaryのテキストは回答バッファに入れず必要なら別バッファへ保存)<br/>ストリームされたツール呼び出しは回答バッファとは別に<br/>保持したstepから各呼び出しのID・ツール名・引数デルタを蓄積して承認ゲート前に再構築<br/>usageはhop内で累積値なので最新値だけ保持<br/>最後に受信したevent_idを受信位置のカーソルとして保存<br/>continuation_tokenを受け取ったら それを発行したinteractionのidと組にして<br/>チェックポイントとして別に保存"]
    SACC --> SDROP{"ストリームが終了イベントの前に切断されたか"}
    SDROP -- "はい" --> SUSE["中断したhopで最後に受け取ったusageは暫定値として保持<br/>同じバックグラウンドinteractionを再開して最終usageを受け取ったら置き換え<br/>usageは累積値なので両方を合算しない<br/>後続のusageが届かなければ最後に受け取った値をそのinteractionの値とし<br/>受け取っていなければ usage 不明と記録"]
    SUSE --> SCP{"バックグラウンド実行か /<br/>continuation_tokenを保存済みか"}
    SCP -- "store=True バックグラウンド<br/>interaction.created 受信済み(ID取得済み)<br/>(トークン有無を問わず)" --> SLEI["受信済みの出力を保持し チェックポイントから再生成しない<br/>同じinteraction idへ 最後に受信したevent_idを<br/>last_event_idとして付けて再接続し それ以降のイベントだけを追記"]
    SCP -- "store=True バックグラウンド<br/>interaction.created 前に切断(ID未取得)" --> SBUNK["結果不明として扱う<br/>送信済みジョブはサーバー側で進行している可能性があるが<br/>interaction id 未取得のため再接続できない<br/>自動再送せず成否確認・運用判断へ回す"]
    SCP -- "フォアグラウンド store=True<br/>continuation_token保存済み" --> SRES["最新チェックポイント以降に受信した出力を破棄<br/>(再生成テキストはevent_idでは重複除去できない)<br/>hop 2 にチェックポイントがなければ hop 2 の出力をすべて破棄し hop 1 で保存した組を使う<br/>保存した組の発行元interaction id(previous_interaction_id)とcontinuation_tokenに加え<br/>元のモデル ツール(設定時) system instruction(設定時) 生成設定を再送して再開し追記"]
    SCP -- "フォアグラウンド store=False<br/>continuation_token保存済み" --> SSL["これまでの会話・ツール呼び出しと結果を含む現在ターンの完全な入力と<br/>モデル ツール system instruction(設定時) 生成設定に<br/>保存済みのcontinuation_tokenを付けて再送<br/>チェックポイント以降に受信した出力は破棄して再生成分で置き換える"]
    SCP -- "それ以外<br/>トークン未保存のフォアグラウンド等" --> SRST["完了済みのツール結果(function_result)を保持または<br/>永続的な冪等キー(idempotency key)で安全にリプレイ<br/>未完了分の未チェックポイント出力だけを破棄し<br/>continuation_tokenなしで再送"]
    SRES --> SACC
    SLEI --> SACC
    SSL --> SACC
    SRST --> SACC
    SDROP -- "いいえ 終了イベントを受信" --> SHOP["このhopの最終usageを確定し<br/>hopごとの最終値を合算する"]
    SHOP --> SST{"status は何か<br/>requires_continuation と requires_action を完了扱いにしない"}
    SST -- "requires_action" --> SACT["ツール呼び出しを承認ゲートに通す 12.2節"]
    SACT -- "承認" --> SRUN["保存済みのcontinuation_tokenと発行元interaction idをクリアしてから<br/>クライアント側でツールを実行し<br/>毎回の結果送信リクエストでも同じtools宣言とsystem_instruction(設定時)・generation_configを再送する<br/>store=True はこのinteractionのidと同じtools宣言・system_instruction(設定時)・generation_configで結果を送る<br/>store=False は元の入力とこれまでの全ツール呼び出し・結果の会話履歴を累積し<br/>受信したままの最新のmodelのsteps(thought stepと署名を含む)とfunction_result 同じtools宣言・system_instruction(設定時)・generation_configを含めて再送する<br/>tool_choice=any など強制モードを設定した場合は、許可リスト(tool_choice.allowed_tools.tools)があれば維持したまま mode を auto に変更し、なければ外すか auto へ切り替えて送る(auto や未設定ならそのまま再送)<br/>この結果送信で使った更新済み generation_config を現在の生成設定として保存し、後続の継続hop・リカバリでも同じ更新済み設定を使い続ける(元の any へ戻さない)"]
    SACT -- "拒否" --> SREJ["保存済みのcontinuation_tokenと発行元interaction idをクリアしてから<br/>拒否をツール結果として送る 実行はしない<br/>送り方は承認時と同じくtools宣言・system_instruction(設定時)・generation_configを含めstoreで分ける<br/>tool_choice=any など強制モードを設定した場合は承認時と同様に非強制モードへ切り替え(許可リストがあれば維持)、<br/>更新済み generation_config を現在の生成設定として保存して後続の継続hop・リカバリでも使い続ける(元の any へ戻さない)"]
    SRUN --> SACC
    SREJ --> SACC
    SST -- "requires_continuation" --> SAUTO{"SDKの自動継続を無効にしたか<br/>automatic_continuation=False"}
    SAUTO -- "いいえ 既定の自動継続" --> SWAIT["自前では次のhopを送らない<br/>SDKのストリームが継続するイベントを同じ蓄積に追記"]
    SWAIT --> SACC
    SAUTO -- "はい 自前ループ" --> SCONT["continuation_token で次のhopをストリーミングで送る<br/>store=True は previous_interaction_id に加え 元のモデル ツール(設定時) system instruction(設定時) 生成設定も毎hop再送する<br/>store=False は毎hop これまでの会話・ツール呼び出しと結果を含む現在ターンの完全な入力と モデル ツール system instruction(設定時) 生成設定を再送する<br/>新しいhopのイベントを同じ蓄積に追記"]
    SCONT --> SACC
    SST -- "completed" --> JOIN
    SST -- "incomplete" --> SINC{"continuation_token が返されたか"}
    SINC -- "はい" --> SIRES["蓄積した出力を保持し<br/>max_output_tokens を累積の上限として引き上げ<br/>continuation_token で次のhopをストリーミングで送る<br/>store=True は previous_interaction_id に加え 元のモデル ツール(設定時) system instruction(設定時) 生成設定も再送し store=False は元の入力 モデル ツール system instruction(設定時) 生成設定を再送"]
    SIRES --> SACC
    SINC -- "いいえ" --> ERR
    SST -- "failed cancelled" --> ERR
```

ストリーミングでは、`event_id` と `continuation_token` を別々の値として保存します。`event_id` は受信位置を示すカーソル、`continuation_token` は継続hopのチェックポイントです。hopごとにinteraction idが変わるため、`continuation_token` はそれを発行したinteractionのidと組にして保存します。`store=True` のバックグラウンド実行で `interaction.created` を受信済み（interaction id を取得済み）の場合は、interactionがサーバー側で進行しているため、チェックポイントの有無にかかわらず最初から再送したりチェックポイントから再生成したりせず、受信済みの出力を保持したまま同じinteraction idへ最後に受信した `event_id` を `last_event_id` として付けて再接続し、それ以降のイベントだけを追記します。一方、`interaction.created` を受信する前に切断された場合は別個の結果不明（unknown outcome）ケースとして扱います。送信済みのジョブがサーバー側で進行している可能性はありますが、interaction id を取得できていないためクライアントは再接続できません（再接続を前提とせず、無条件の自動再送も避けて運用側で成否を確認してください）。フォアグラウンド実行で `continuation_token` を保存済みなら、`store=True` でも `store=False` でもチェックポイント以降の出力は再生成され、`event_id` では再生成テキストの重複を除去できないため、チェックポイント以降に受信した出力を破棄してから再開分を追記します(`store=True` は保存した組の発行元interaction idと `continuation_token` を使い、切断した最新hopのidとは組み合わせません。hop 2 でまだチェックポイントを受け取っていなければ、hop 2 の出力をすべて破棄して hop 1 で保存した組から再開します。`store=False` は元の入力・モデル・ツール・system instruction(設定時)・生成設定に保存済みの `continuation_token` を付けて再送)。`continuation_token` 未保存のフォアグラウンド実行などで最初から再送せざるを得ない場合は、完了済みのツール実行の効果を失ったり二重実行したりしないよう、完了済みのツール結果(`function_result`)を保持して引き継ぐか、永続的な冪等キー(idempotency key)で安全にリプレイし、未完了の作業についてのみ未チェックポイントの出力を破棄して再送します。非ストリーミングの自動継続で後続hopの応答到着前に `ContinuationInterruptedError` が送出された場合も、最初から再送せず、例外の `partial_interaction` を保持したまま例外のinteraction IDと `continuation_token` で再開します(`store=False` は元の入力・モデル・ツール・system instruction(設定時)・生成設定も再送。対応する再開APIと属性名は公式SDKで確認してください)。終了イベントを受け取れなかったhopも課金され得るため、そのhopで最後に受け取ったusageを保持して合算に含め、一度も受け取っていなければ「usage不明」と記録して請求額で確認します(公式SDKはチェックポイント後に出力を受け取ってから切断された場合、重複を避けるため `ContinuationInterruptedError` を送出します)。usage はhop内で累積値なので各hopの最新値だけを保持し、hopごとの最終値を合算します。

GenerateContentで `MAX_TOKENS` に達した応答に `continuation_token` が付いている場合は、蓄積済みのpartsを保持したまま `max_output_tokens`(hopをまたいだ累積の上限)を引き上げ、同じトークンで再開します。`STOP` になるまで部分出力は採用せず、トークンがない場合は未完了として扱います。Interactions APIで `incomplete` になった場合も同様に、`continuation_token` が返されていれば完了済みのhopの出力を保持したまま `max_output_tokens` を引き上げて継続し、トークンがなければ未完了として例外にします。`failed` と `cancelled` は従来どおり例外です(再開の可否と引数は[公式Long Decode](https://ai.google.dev/gemini-api/docs/generate-content/long-decode)で確認してください)。

`requires_action` はモデルがツール呼び出しを求めた状態で、完了ではありません。12.2節の承認ゲートを通し、承認された場合だけクライアント側でツールを実行します。後続ターンでも他のツール(ツールBなど)を引き続き呼び出せるよう、結果を送るすべてのリクエストで元の同じ `tools` 宣言を再送します。ただし、`tool_choice="any"` や `function_calling_config` の `mode: ANY` のように関数呼び出しを強制するモードを設定していた場合、それを有効なまま結果(拒否結果を含む)を送ると、最終回答の代わりに再び関数呼び出しが強制されます。強制された呼び出しが完了したら、Interactions API で許可リスト(`tool_choice.allowed_tools.tools`)を設定している場合は `tool_choice.allowed_tools.tools` を維持したまま `mode` を `auto` に変更してください(`tool_choice` を削除したりトップレベルの `auto` へ切り替えたりすると許可リストの制限まで外れます)。GenerateContent API で `function_calling_config` に `allowed_function_names` を設定している場合は、設定を削除したり `AUTO` に切り替えたりせず、許可リストを維持したまま `mode: VALIDATED` などの非強制モードへ切り替えてください。許可リストを設定していない場合は、結果を送るリクエストで強制モードを外すか、`auto` / `AUTO` などの非強制モードへ切り替えてください。ツール結果送信リクエストで `generation_config`（`tool_choice` 等）や `toolConfig`（`function_calling_config` 等）を更新した場合は、その更新済み設定を現在の設定として保存し、後続の継続hopやリカバリでも同じ更新済み設定を再送してください（元の `any` / `ANY` に戻さないこと）。`auto` の場合や強制モードを設定していない場合は、従来どおり同じ設定をそのまま再送します。`store=True` では結果をこのinteractionの `id` と同じ `tools` 宣言とともに送り、`store=False` ではサーバーがツール呼び出しの履歴を復元できないため、元の入力・同じ `tools` 宣言・返されたmodelのsteps・`function_result` を次のリクエストにまとめて送ります。`requires_continuation` に対して `continuation_token` で手動の継続を送るのは、SDKの自動継続を `automatic_continuation=False` で無効にした自前ループに限ります。`incomplete` は終了状態なので、自動継続の設定にかかわらず、上の手順で `max_output_tokens` を引き上げて再開します。`store=False` の自前ループでは、サーバーに前のhopが残らないため、hopごとに元の入力・モデル・ツール・system instruction(設定時)・生成設定を毎回再送し、`continuation_token` を付けます(`store=True` は従来どおり `previous_interaction_id` を付けます)。自動継続が有効なままでは、SDKのストリームが次のhopを続けるため、自前で別のhopを開始しないでください。再接続の引数名・イベント形式・対応SDKバージョンは[公式Interactions Long Decode](https://ai.google.dev/gemini-api/docs/long-decode#client-side-continuation)とストリーミングの公式ドキュメントで確認してください。

---

## 8. Argonや3.xからの移行手順

### 8.1 移行チェックリスト

| 項目 | Gemini 3.x | Gemini 4（Carbon） | 対応 |
|---|---|---|---|
| モデルID | `gemini-3.1-pro-preview` など | `gemini-4-carbon` | 文字列を差し替え [S6] [S7] |
| Argon からの移行 | － | **モデルID変更のみ**で同じ thinking 制御・1M枠・価格 | 差し替えて評価 [S3] |
| `thinking_budget` | レベルにマップされていた | Agent Platform では **HTTP 400**、Gemini API の開発者ガイドでは非推奨の警告 | `thinking_level` に置換 [S3] [S7] [S8] |
| `thinking_level="MINIMAL"` | 対応 | **HTTP 400** | `LOW` を使用 [S7] [S8] |
| `temperature` / `top_p` / `top_k` | 一部有効 | 無視され、警告 | 削除 [S3] [S7] |
| `frequency_penalty` / `presence_penalty` / `candidate_count` | 既存設定に残る場合あり | 両penaltyと `candidate_count > 1` は非対応 | penaltyを削除し、`candidate_count` は省略または1へ調整してから移行 [S7] |
| 明示的コンテキストキャッシュ | 対応するモデルあり | **Agent Platformでは非対応** | `cached_content` 参照を削除し、4,096トークン以上の共有・静的コンテンツをプロンプト先頭へ置いて暗黙的キャッシュを利用 [S7] |
| `thought_signature` と会話履歴 | モデルごとの要件に従う | 過去のfunctionCall・最終textを含む署名付きPartを保持。並列呼び出しの署名は最初のfunctionCallだけ | 応答のContentとPartをそのまま再送し、署名を兄弟呼び出しへコピーしない。必要な署名の欠落・重複はHTTP 400の原因 [S7] |
| 履歴の編集・prefill | 構成による | 署名は会話prefixに結び付く。prefilled modelターンは非対応 | prefillを削除してmodelターン末尾のまま送信しない。履歴圧縮や編集で会話prefixが変わる場合は、`prefix_mismatch_behavior="DROP"` を指定する（Python `google-genai` での対応可否はインストール済みSDKの型定義で確認）か、新しい会話・セッションを開始する（新しい会話は以前の履歴を引き継がないため、古い署名はコピーせず、前のタスク文脈を新しいuserターンに要約として引き継ぐ） [S7] |
| トークン課金 | 一部のみ課金 | **全トークン課金**（思考、内部ツール指示を含む） | 予算とアラートを再設計 [S7] |
| 長い出力 | 上限内 | long decode が必要な場合あり | `v1beta1` を使い、`max_output_tokens` をセグメント上限より大きく設定 [S6] |

> **差異に注意**: `thinking_budget` の扱いは、Agent Platform のドキュメント（400エラー）と Gemini API の開発者ガイド（警告）で記述が異なります [S3] [S8]。**どちらの面でも通るよう、移行時に確実に削除** してください。

並列functionCallのPartを別々のmodelターンへ分割したり、最初の署名を兄弟Partへ複製したりしないでください。元のContent内のPart順序と署名を保持し、各ツール結果のID・名前・順序を呼び出しへ対応付けます。以前の会話prefixを変更したまま古い署名を送信すると、既定のERROR動作ではHTTP 400になり得ます([公式移行ガイド](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/migrate)、[thought signatures](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/thinking/thought-signatures))。

### 8.2 移行フロー

```mermaid
flowchart TD
    S["移行開始"] --> SDK["SDK を最新版に更新"]
    SDK --> ID["モデルIDを gemini-4-carbon に変更"]
    ID --> TB["thinking_budget と MINIMAL を除去<br/>thinking_level に置換"]
    TB --> SP["temperature top_p top_k を削除"]
    SP --> NP["frequency_penalty presence_penalty を削除<br/>candidate_count は省略または1へ調整"]
    NP --> LD{"長い出力が必要か"}
    LD -- "はい" --> LDON["long decode を設定<br/>v1beta1 と max_output_tokens"]
    LD -- "いいえ" --> EV
    LDON --> EV["自社評価セットで比較"]
    EV --> CAN["一部トラフィックでカナリア配備"]
    CAN --> FULL["問題なければ全量切替"]
```

Google は、コーディングエージェントに `gemini-api-dev` スキルを入れて「コードベースを `gemini-4-carbon` に移行して」と依頼する方法も案内しています [S4]。ただし自動移行の結果は、上のチェックリストで必ず人が確認してください。

---

## 9. 長期タスクのプロンプト設計

Google の開発者ガイドが示す実践パターンを、実装観点で整理します [S3] [S4]。

### 9.1 パターン1: 長い実行の前に意図を揃える

Carbon は長時間、自律的に作業できます。だからこそ **走り出す前** にゴールと成功条件を確認させます。

```markdown
## 目的
決済APIのタイムアウト時に二重課金が起きる問題を根本原因から修正する。

## 成功条件
- 再現テストが追加され、修正後に通ること
- 既存テストが全て通ること
- 公開APIの互換性を壊さないこと

## 制約
- 変更は `payments/` 配下に限定する
- 本番設定ファイルには触れない

## 最初にやること
実装に入る前に、エッジケースと成功条件について確認が必要な点を質問として列挙してください。
```

Carbon は曖昧さがあるとき、推測で進めずに関連ソースを調べて食い違いを提示する方向に調整されています [S1]。この性質を活かし、**質問を先に出させる** のが有効です。

### 9.2 パターン2: 実フィードバックループを与える

Google は、Carbon が **自分の変更を実際のフィードバック（テスト、ビルド、画面表示）で検証できるとき** に最も力を発揮すると説明しています [S4]。Web アプリ開発では、コードだけでなく描画された UI も確認しながら修正する挙動が紹介されています [S2]。

| 与えるもの | 例 |
|---|---|
| テスト実行手段 | `pytest`、`npm test` を実行できる権限 |
| ビルド検証 | 型チェック、リンター、CI の結果 |
| 視覚的検証 | ブラウザのスクリーンショット、レンダリング確認 |
| 受け入れ基準 | 成功条件を機械的に判定できる形で記述 |

### 9.3 パターン3: マルチモーダルをそのまま渡す

画像、音声、動画、PDF、コード、テキストを直接渡せます [S3]。図面、スキーマ図、グラフ入りの密な資料は、**文字起こししてから渡すよりも原本のまま** 渡す方が、図表の情報を保てます。Google は、図表・設計図・表を含む密なファイル上のエージェント推論を測る MKA ベンチマークを Artificial Analysis と共同で公開しています [S2]。

### 9.4 パターン4: 振り返りをさせる

複数ファイルにまたがる長い自律作業のあとは、差分を読むだけでは全体像をつかみにくくなります。Carbon に **インタラクティブな可視化（アーキテクチャ図、データフロー図、パイプラインの手順解説）** を作らせると、変更内容をすばやく把握できます [S3] [S4]。作業の途中で「ここまでの軌跡を見直して」と振り返りを促す使い方も紹介されています [S4]。

```markdown
ここまでの作業を振り返ってください。
1. 当初の目的と、現時点の差分のずれ
2. 試して失敗したアプローチとその理由
3. 残っているリスクと未検証の項目
最後に、変更全体を説明するデータフロー図をHTMLで作成してください。
```

### 9.5 パターン5: 他のモデルへの指示役にする

Carbon は、画像・動画・音声・音楽などを生成する **他の Gemini モデルへのプロンプトを書くのも得意** と紹介されています [S4]。素材生成の指示書づくりを Carbon に任せ、生成そのものは専用モデルに任せる構成が取れます。

---

## 10. マルチエージェント構成

### 10.1 基本構成

```mermaid
flowchart TD
    U["ユーザーの指示"] --> O["オーケストレーター<br/>Carbon medium または high"]
    O --> P["計画とインターフェース定義"]
    P --> W1["ワーカー A<br/>Argon または 3.8 Flash"]
    P --> W2["ワーカー B<br/>Argon または 3.8 Flash"]
    P --> W3["ワーカー C<br/>Argon または 3.8 Flash"]
    W1 --> V["検証役<br/>敵対的テスト"]
    W2 --> V
    W3 --> V
    V --> AU["Carbon が監査して統合"]
    AU --> D{"合格か"}
    D -- "いいえ" --> P
    D -- "はい" --> R["成果物と振り返りレポート"]
```

### 10.2 役割の割り当て

| 役割 | 推奨モデル | 根拠 |
|---|---|---|
| アーキテクチャ設計、タスク調整、最終検証 | Carbon（`medium` または `high`） | 深い推論が要る役割に配置 [S3] [S4] |
| 葉モジュールの移行、単体テスト作成、高頻度のチェック | Argon または Gemini 3.8 Flash | 並列実装の高速実行 [S3] [S4] |
| 敵対的検証 | 軽量モデルを複数 | 変更ごとに検証者がテストする設計 [S2] |

### 10.3 Google Antigravity の `/swarm`（プレビュー）

- 1つのプロンプトから **協調するエージェントチーム** を作り、進行状況をリアルタイムで追跡できます。作業は隔離されたワークスペースで並列に進みます [S2] [S3]。
- Schmid は、エージェント同士が **メッセージボード** で連絡する点を紹介しています [S10]。
- Antigravity のモデル選択には **Orchestrator** が追加され、Hydrogen と Carbon などの強力なモデルを組み合わせて、品質・効率・遅延のバランスを取ります（Ultra 向けは Orchestrator (Carbon) / (Argon)）[S19]。
- Antigravity SDK を使うと、役割ごとにどのモデルを使うかをプログラムで明示的に配線できます [S19]。

> **留意点**: The New Stack は、`/swarm` がエージェント間でコンテキストをどう共有するか、競合する変更をどう扱うか、どのタスクに Carbon が必要かをどう判断するかについて、Google がまだ十分に説明していないと指摘しています [S18]。プレビュー機能なので、重要なリポジトリでは **ブランチ隔離とレビューを前提** に使ってください。

### 10.4 Managed Agents での利用

Gemini API の Managed Agents でも `gemini-4-carbon` をモデルとして指定できます [S3] [S4]。

---

## 11. コストとレイテンシの最適化

### 11.1 コストを決める4要素

| 要素 | 内容 | 対策 |
|---|---|---|
| 単価 | 導入価格は 11月30日まで。12月1日から2倍 | 12月価格で予算を組む |
| トークン消費 | Carbon は探索と検証で多く使う | `medium` 既定、難所だけ `high` |
| キャッシュ | キャッシュ入力は95%割引。暗黙的キャッシュに対応 | 共通プレフィックス（システム指示、資料）を先頭に固定 [S1] [S5] |
| 役割分担 | 全工程を Carbon で回さない | 実装スライスは Argon / Flash へ |

### 11.2 コスト試算ヘルパー

```python
# 100万トークンあたりの単価（USD）
INTRO = {"in": 2.00, "cached": 0.10, "out": 10.00}      # 標準 Carbon の導入価格（〜2026-11-30）
STANDARD = {"in": 4.00, "cached": 0.20, "out": 20.00}   # 標準 Carbon の通常価格（2026-12-01〜）
# サイバー用途（gemini-4-carbon-cyber-permissive）は11月も導入割引なしで $4.00 / $0.20 / $20.00（STANDARD と同額）


def estimate_cost(usage, rates):
    """usage_metadata からトークン料金だけを概算する。

    前提: prompt_token_count にはキャッシュ分が含まれ、
    思考トークンは出力と同単価で課金されるものとして扱う。
    tool_use_prompt_token_count はすべて通常の入力単価で加算する。Google 検索グラウンディングが
    提供した入力トークンは課金対象外だが、usage_metadata でその分を区別する方法を確認できて
    いないため除外しない(グラウンディング利用時は実際より高めの見積りになる)。
    Google Searchの検索クエリなど、トークン以外のツール料金は含めない。
    実際の課金区分は公式料金ページで確認すること。
    """
    if usage is None:
        raise ValueError("usage_metadata is None; cannot estimate token cost")
    prompt_total = getattr(usage, "prompt_token_count", 0) or 0
    cached = getattr(usage, "cached_content_token_count", 0) or 0
    prompt = max(prompt_total - cached, 0)
    tool_prompt = getattr(usage, "tool_use_prompt_token_count", 0) or 0
    thoughts = getattr(usage, "thoughts_token_count", 0) or 0
    candidates = getattr(usage, "candidates_token_count", 0) or 0
    output = candidates + thoughts
    return ((prompt + tool_prompt) * rates["in"] + cached * rates["cached"] + output * rates["out"]) / 1_000_000


# 注意: 検索グラウンディングで提供されたトークンも tool_use_prompt_token_count に含めて課金扱いにする上振れ見積り
# 使い方: 標準 Carbon の11月の請求額を12月価格で再計算して予算を立てる
# cost_nov = estimate_cost(response.usage_metadata, INTRO)  # cyber-permissive には STANDARD を使う
# cost_dec = estimate_cost(response.usage_metadata, STANDARD)
```

### 11.3 レイテンシの扱い

- High では最初の回答トークンまで長い待ち時間が報告されています [S15] [S17]。**対話UIに直結させない** か、進捗表示とバックグラウンド実行を組み合わせてください。
- long decode は数分かかり得るため、遅延に敏感な経路では使いません [S6]。
- 非同期バッチ的な処理（夜間の調査、コードベース全体の監査）は Carbon の得意領域です。Google の事例にも、複数の夜間ループで大規模な再構築を行う例があります [S2]。

---

## 12. セキュリティと信頼性

### 12.1 Google の公表内容

| 項目 | 内容 | 出典 |
|---|---|---|
| 安全スタック | Argon と同じ多層構成（モデル学習、リアルタイムの悪用防御、プロンプトインジェクション耐性、思考過程の監視） | [S1] |
| 悪用対策 | 適応的レッドチーミングで攻撃経路の99%を遮断、1回あたりの突破率 0.8%（Argon は 3.1%） | [S2] |
| 外部テスト | Trajectory Labs が 132 時間・1.3万超のリクエストで新たな汎用ジェイルブレイクを確認せず | [S2] |
| 間接プロンプトインジェクション | Gray Swan IPI で攻撃成功率 0.0%。ただし **「改善の余地は残る」と Google 自身が明記** | [S2] |
| 利用条件 | Google Frontier Model として、サービス固有条件の第34条（不正利用モニタリング）の対象 | [S5] [S6] |
| 評価の範囲 | 新たな全面評価ではなく Argon の知見を引き継いだ部分がある（二次情報の読み解き） | [S17] [S24] |

### 12.2 実装側の防御設計

```mermaid
flowchart TD
    IN["外部コンテンツ<br/>Web PDF メール 顧客文書"] --> TR["信頼境界<br/>データとして扱い 指示として扱わない"]
    TR --> FLAG["外部コンテンツ読み込み済みフラグを記録<br/>タスク入力に外部コンテンツがあれば true"]
    FLAG --> LP["ツール権限を最小化"]
    LP --> RISK{"タスクに不可逆な操作を含むか<br/>金銭 データ削除 外部送信"}
    RISK -- "はい" --> HU["タスク開始前に人間の承認を必須にする"]
    RISK -- "いいえ" --> RUN["Carbon がタスクを進め<br/>ツール呼び出しを要求"]
    HU -- "承認済み" --> RUN
    RUN --> GATE{"呼び出しごとの承認ゲート<br/>金銭操作か データ削除か 外部送信か 本番デプロイか 不可逆か 範囲外か<br/>または外部コンテンツ読み込み済みフラグが true か<br/>金銭操作 データ削除 外部送信は可逆性など他の条件によらず常に承認対象"}
    GATE -- "はい" --> HU2["この呼び出しを人間が承認"]
    GATE -- "いいえ" --> EXEC["最小権限の範囲で実行"]
    HU2 -- "承認済み" --> EXEC
    HU2 -- "拒否" --> RUN
    EXEC --> LOG["全ツール呼び出しをログ記録"]
    LOG --> READ{"ツール結果に外部コンテンツを含むか"}
    READ -- "はい" --> SET["フラグを true にする<br/>以降は範囲内 可逆 非由来の操作も承認対象"]
    READ -- "いいえ" --> NEXT
    SET --> NEXT{"タスク完了か"}
    NEXT -- "いいえ" --> RUN
    NEXT -- "はい" --> AUD["定期的に監査"]
```

| 対策 | 内容 |
|---|---|
| 最小権限 | 読み取り専用から始め、書き込みは対象を限定 |
| 人間の承認 | タスク開始前の判定に加え、ツール呼び出しごとに承認ゲートを通す。金銭、削除、外部送信、本番デプロイ、外部コンテンツを読んだ後の操作は必ず人間の承認を挟む |
| 出典の確認 | 事実の主張には根拠を出させ、独立ソースで検証する |
| ログと監査 | プロンプト、ツール呼び出し、出力を記録して追跡可能にする |

### 12.3 「誠実さ」と「幻覚率」を両方見る

Google は誠実性ベンチ（375タスク）で合格率 92%、データが欠けているときに埋めずに指摘する挙動を強調しています [S2]。一方、Artificial Analysis の知識系ベンチでは **幻覚率が Argon より上がった** と報告されています [S16] [S26]。両者は測っているものが異なります（前者は欠損データや方法論の欠陥への対応、後者は知識問題で「分からない」と言うべき場面での誤答）。**法務・医療・金融のように誤答が高くつく用途では、自社データで幻覚率を測定してから採用してください。**

---

## 13. 評価と本番導入の手順

### 13.1 導入フロー

```mermaid
flowchart TD
    A["実タスク 20〜50件を収集"] --> B["正解基準と失敗ケースを定義"]
    B --> C["現行モデルと Carbon を同条件で実行"]
    C --> D["正答 幻覚 トークン 遅延 コストを記録"]
    D --> E["12月の標準価格で再計算"]
    E --> F{"目標を満たすか"}
    F -- "はい" --> I["監視 ログ 人間承認を設計して有効化"]
    F -- "いいえ" --> H["タスク分割 設定見直し 別モデル検討"]
    H --> C
    I --> G["承認制御の下で一部トラフィックを試験運用"]
    G --> J["段階的に拡大"]
```

### 13.2 評価シートの項目

| 項目 | 記録内容 |
|---|---|
| タスクID | 実際の業務から選ぶ。過去に失敗した5件と、誤答が高くつく5件を必ず含める |
| 設定 | モデル、`thinking_level`、long decode の有無 |
| 正確性 | 正解 / 部分的 / 不正解 |
| 幻覚 | 根拠のない事実を述べたか（有 / 無） |
| トークン | 入力、キャッシュ、思考、出力 |
| 時間 | 最初のトークンまで、完了まで |
| コスト | 導入価格と標準価格の両方で算出 |

### 13.3 運用開始後

1. **12月1日に価格が2倍になる** ことを、予算アラートに反映する。
2. 順位や速度は更新されるため、**月次で同じ評価セットを再実行** する。
3. プレビュー機能（`/swarm` など）は仕様変更を前提に、バージョンと設定を記録する。

---

## 14. よくある落とし穴

| 落とし穴 | 症状 | 対処 |
|---|---|---|
| 全タスクを Carbon で処理 | コストと遅延が膨らむ | Argon / Hydrogen を既定にし、難所だけ Carbon |
| `thinking_budget` を残したまま | HTTP 400 または警告 | `thinking_level` に置換 |
| `MINIMAL` を指定 | HTTP 400 | `low` に変更 |
| `temperature` を調整して品質を上げようとする | 効果なし | 削除し、プロンプトと `thinking_level` で制御 |
| 出力が途中で切れる | `MAX_TOKENS` で不完全 | `v1beta1` で long decode を使い、`max_output_tokens` を上げる |
| 導入価格のまま予算化 | 12月に請求が約2倍 | 標準価格で試算 |
| 古い順位表を引用 | 現状と食い違う | 測定日を明記し一次ページで確認 |
| 高い自律度で権限を広く与える | 想定外の操作や情報流出 | 最小権限と人間承認 |
| 幻覚率を確認せず法務・医療に投入 | 自信のある誤答 | 自社データで測定、検証工程を追加 |
| `/swarm` を本番リポジトリで直接実行 | 競合する変更 | ブランチ隔離とレビュー |

---

## 15. まとめ

1. **Carbon は「最難関専用」**。標準は Argon、低コスト用途は Hydrogen。判断は4章のフローで。
2. **thinking_level は `medium` から**。難所だけ `high`。`thinking_budget`、`MINIMAL`、サンプリングパラメータは使わない。
3. **長い仕事は long decode と実フィードバック**。意図の確認、テストやUI検証のループ、振り返りの可視化をセットで設計する。
4. **2段構えのマルチエージェント**。Carbon が計画と監査、Argon や Flash が並列実装。
5. **12月1日から単価は2倍**。トークン消費の多さも織り込んで、標準価格で試算する。
6. **数値は自社データで検証**。公式数値は上限の目安、独立評価は時期で変わる。誤答が高くつく用途では幻覚率を必ず測る。

---

## 16. 補足 ベストプラクティスと根拠ソース

> 以下は2026年11月14日時点で確認できたソースです。**著名な開発者の発信** を中心に、公式資料と独立評価を併記します。発表から数日のため、開発者による長期運用の知見はまだ少なく、今後の更新に注意してください。

### 16.1 補足のベストプラクティス（ソース付き）

| # | ベストプラクティス | 根拠 |
|---|---|---|
| 1 | Argon から Carbon への移行はモデルID変更のみで試し、まず `medium` で運用する | Philipp Schmid（Google AI Studio）[S10] / 公式ガイド [S3] |
| 2 | Carbon は計画・監査役、実装は軽量モデルに委譲する | 公式ガイド [S3] [S4]、Schmid [S10] |
| 3 | 価格は12月価格で予算化する。Argon と同価格でもトークン消費が違う点に注意 | Simon Willison [S11] [S12] |
| 4 | 幻覚率と誠実性は別指標。誤答が高くつく用途は自社データで測定する | Artificial Analysis [S16]、公式 [S2] |
| 5 | 長時間タスクの前に意図とエッジケースを質問させる | 公式ガイド [S3] [S4] |
| 6 | 変更を自分でテストできるフィードバックループを用意する | 公式ガイド [S4]、公式ブログ [S2] |
| 7 | 長い作業の後は可視化と振り返りで全体像を確認する | 公式ガイド [S3] [S4] |
| 8 | プレビュー機能（`/swarm`）は隔離とレビューを前提に使う | The New Stack [S18] |
| 9 | 順位は日付付きで引用し、一次ページで再確認する | Artificial Analysis の更新履歴 [S14] [S15]、レビュー記事 [S17] |
| 10 | 不可逆操作には人間の承認を入れ、プロンプトインジェクション対策を残す | 公式の留意点 [S2] |

### 16.2 ソース一覧

#### 公式

| ID | タイトル | URL |
|---|---|---|
| S1 | Gemini 4 Carbon: our next frontier model（Koray Kavukcuoglu、10月28日） | https://blog.google/innovation-and-ai/models-and-research/gemini-models/introducing-gemini-4-carbon/ |
| S2 | Gemini 4 Carbon is now available（Koray Kavukcuoglu、11月10日） | https://blog.google/innovation-and-ai/models-and-research/gemini-models/gemini-4-carbon-now-available/ |
| S3 | Gemini 4 Carbon: Developer Guide（Google AI Studio） | https://aistudio.google.com/learn/gemini-4-carbon-developer-guide |
| S4 | Google for Developers の同ガイド投稿 | https://x.com/googledevs/status/2120261599500161276 |
| S5 | Gemini 4 Carbon（Agent Platform モデルページ） | https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/gemini/4-carbon |
| S6 | Developer's guide to Gemini 4 Carbon（Agent Platform） | https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/guides/gemini-4-carbon |
| S7 | Get started with Gemini 4（Agent Platform） | https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/start/get-started-with-gemini-4 |
| S8 | Migrate to the latest Gemini models（Agent Platform） | https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/migrate |
| S9 | Gemini 4 Carbon（Gemini API モデルページ） | https://aistudio.google.com/docs/models/gemini-4-carbon |
| S19 | Gemini 4 Hydrogen and Orchestrator（Antigravity ブログ） | https://antigravity.google/blog/gemini-4-hydrogen-in-google-antigravity/ |
| S20 | Google 公式アカウントの提供開始告知 | https://x.com/Google/status/2120186185423159331 |
| S21 | Developer guide to Gemini 4 Argon Long Decode（Google Cloud Tech） | https://x.com/GoogleCloudTech/status/2110089253120041232 |
| S22 | Gemini 4 Argon: Developer Guide | https://aistudio.google.com/learn/gemini-4-argon-developer-guide |
| S23 | Fairwind Program | https://deepmind.google/fairwind-program/ |
| S24 | Gemini 4 Carbon Safety and Security report（PDF） | https://storage.googleapis.com/deepmind-media/gemini/gemini_4_carbon_safety_report.pdf |
| S25 | Gemini 4 Carbon Model Card（PDF） | https://storage.googleapis.com/deepmind-media/Model-Cards/Gemini-4-Carbon-Model-Card.pdf |

#### 開発者発信（著名な国際的開発者）

| ID | 発信者 | 内容 | URL |
|---|---|---|---|
| S10 | Philipp Schmid（Google AI Studio） | 開発者ガイドの紹介。Argon からはID変更のみ、ほぼ `medium`、`/swarm` で Carbon を設計・レビューに配置 | https://x.com/_philschmid/status/2120209233019019723 |
| S11 | Simon Willison | `llm-gemini` 0.36 のリリース。3段階の thinking の比較、価格が12月1日に倍増する点、Antigravity での検証 | https://simonwillison.net/2026/Nov/10/llm-gemini/ |
| S12 | Simon Willison | Gemini 4 の価格体系が分かりにくいという指摘（Hydrogen 公開日の記事） | https://simonwillison.net/2026/Nov/12/llm-gemini/ |
| S13 | Simon Willison | Carbon の SVG 生成と Three.js 検証の投稿 | https://x.com/simonw/status/2120258951594037732 |
| S29 | Zapier（二次情報経由） | AutomationBench レポート | https://zapier.com/es/benchmarks/gemini-carbon-4-report |

#### 独立評価・解説・コミュニティ

| ID | 内容 | URL |
|---|---|---|
| S14 | Artificial Analysis: Carbon が Intelligence Index v5 で首位（10月28日時点） | https://artificialanalysis.ai/articles/gemini-4-carbon-new-number-1 |
| S15 | Artificial Analysis: Carbon のモデルページ（速度、コスト、冗長性） | https://artificialanalysis.ai/models/releases/gemini-4-carbon |
| S16 | Artificial Analysis: AA-Omniscience（幻覚率） | https://artificialanalysis.ai/evaluations/omniscience |
| S17 | DEV Community: 公式主張、独立結果、初期ユーザーの声を分けて整理したレビュー | https://dev.to/hamzaahmadaslam/gemini-4-carbon-review-googles-claims-independent-results-and-what-testers-found-45lb |
| S18 | The New Stack: Carbon と `/swarm`、Signal の暗号の検証事例、未説明の点 | https://thenewstack.io/gemini-4-carbon-swarm/ |
| S26 | Trending Topics: Artificial Analysis の結果の要約 | https://www.trendingtopics.eu/gemini-4-carbon-dethrones-claude-opus-5-5/ |
| S27 | HackerNoon: 予算と運用への影響 | https://hackernoon.com/gemini-4-carbon-is-locked-heres-what-it-means-for-your-budget-and-your-patch-window |
| S28 | Hacker News の発表スレッド（S17 経由で確認） | https://news.ycombinator.com/item?id=50442303 |
| S30 | Bito: Carbon と Argon の比較（ベンダーによる検証、S17 経由） | https://bito.ai/blog/gemini-4-carbon-vs-gemini-4-argon-vs-gemini-3-1-pro/ |

### 16.3 情報の限界

- 発表から4日しか経っておらず、長期運用の知見、レート制限、リージョンの詳細は今後変わる可能性があります。
- Artificial Analysis の順位・速度・レイテンシは更新や計測条件で変動します（本ガイドでは 80〜96 トークン/秒、最初の回答トークンまで 1分超という幅を併記しました）。
- Agent Platform と Gemini API のドキュメントで記述が異なる箇所（`thinking_budget` の扱い、非対応機能）があります。実装前に、使用する提供面の最新ドキュメントを確認してください。
- 二次情報（S17 と、そこで引用されるベンダー検証・掲示板）は、一次ページで再確認できるまで仮説として扱ってください。

---

*作成日: 2026年11月14日 / 次回更新の目安: 12月1日の価格改定後、および `/swarm` の一般提供時*
