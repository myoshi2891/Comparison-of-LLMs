# Gemini Helium ベストプラクティス完全ガイド(中級〜上級者向け)

(最終更新日: 2026-12-29)

> **情報の基準日**: 2026年12月26日
> **対象読者**: Gemini API / Google AI Studio / Google Antigravity を使う中級〜上級の開発者
> **名称の注意**: 「Gemini 4 Helium」は発表前の噂で使われた呼び名です。正式名称は **Gemini Helium**、モデル ID は **`gemini-helium`** です([S1] [S15])。

### このガイドの読み方

| ラベル | 意味 |
|---|---|
| **公式** | Google の発表・ドキュメントに記載された内容 |
| **第三者** | 外部の測定・開発者の投稿に基づく内容 |
| **推奨** | 上記を根拠にした本ガイドの提案(自分の評価データで検証してください) |

`[S1]` などの番号は、末尾の「参考ソース」に対応します。

---

## 0. 3分でつかむ Gemini Helium

2026年12月18日に一般提供が始まったモデルで、Gemini 4 Hydrogen の後継です。大量処理、並列サブエージェント、日常的なコーディングや業務タスク向けに位置づけられています([S1] [S3])。

### 主な仕様(公式)

| 項目 | 内容 |
|---|---|
| モデル ID | `gemini-helium` |
| コンテキスト | 1,048,576 トークン(入力・思考・出力の**合算**) |
| 1リクエストの最大出力 | 65,536 トークン(long decode で最大 1,048,576) |
| 思考レベル | `minimal` / `low` / `medium` / `high`(既定) / `xhigh` |
| 入力 | テキスト、コード、画像、音声、動画、PDF、Office、OpenDocument |
| 出力 | テキストのみ |
| 知識カットオフ | 2026年3月(分野によってはさらに古い可能性) |
| リージョン(Cloud API) | `global`、`us`(`eu` は非対応) |
| 非対応 | 明示的キャッシュ、Live API、チューニング、画像・音声の生成 |

出典: [S2] [S4]

### Hydrogen からの主な変化

| 観点 | 変化 | 区分 |
|---|---|---|
| 効率 | 既定設定で Hydrogen の最高知能スコアに並び、出力トークンは40%超削減 | 公式 [S1] |
| コーディング | 社内テストで、依頼していない操作が半分未満、ファイル再読み込みが54%減 | 公式 [S1] |
| 思考レベル | `minimal` が追加(API のみ) | 公式 [S2] |
| 動画 | 処理モードの既定が `AUTO` | 公式 [S2] |
| PDF | 既定ではページ画像のみを送る | 公式 [S3] |
| 事実性 | ハルシネーション率が悪化(詳細は Step 6) | 第三者 [S7] [S8] |

---

## 1. 学習ロードマップ

```mermaid
flowchart TD
    A["Step 1: 使うべきか判断する"] --> B["Step 2: 最初の呼び出し"]
    B --> C["Step 3: 思考レベルを決める"]
    C --> D["Step 4: プロンプトとコンテキスト設計"]
    D --> E["Step 5: 構造化出力とツール利用"]
    E --> F["Step 6: ハルシネーション対策"]
    F --> G["Step 7: マルチモーダル入力"]
    G --> H["Step 8: 長文脈とキャッシュ"]
    H --> I["Step 9: マルチモデル構成"]
    I --> J["Step 10: エージェント開発ツール"]
    J --> K["Step 11: 移行"]
    K --> L["Step 12: セキュリティ"]
    L --> M["Step 13: コストと本番運用"]
```

---

## Step 1. 使うべきか判断する

### モデルの選び分け

| モデル | 向いている仕事 | 標準料金(入力 / 出力、100万トークン) |
|---|---|---|
| Gemini Helium | 日常コーディング、並列サブエージェント、文書・動画の大量処理 | $1.50 / $7.50 |
| Gemini Neon | 高度な推論、複雑なソフトウェア開発や知的業務 | $3 / $15 |
| Gemini Carbon | 難しい設計・デバッグ・科学・セキュリティ検証、長時間の調査 | $4 / $20 |
| Gemini 3.5 Flash-Lite | 大量の分類・ルーティング、1秒未満の応答目標 | 公式の料金表を参照 |

用途の区分は [S3]、Neon と Carbon の料金は [S11] を参照しています。料金は変わりやすいため、本番前に公式の料金ページで確認してください。

```mermaid
flowchart TD
    Q1{"EUリージョン、Live API、チューニングが必須か"}
    Q1 -->|"はい"| X["別のモデルを選ぶ"]
    Q1 -->|"いいえ"| Q2{"難しい設計や長時間の深い調査か"}
    Q2 -->|"はい"| N["Neon または Carbon"]
    Q2 -->|"いいえ"| Q3{"1秒未満の応答が必要な単純分類か"}
    Q3 -->|"はい"| F["3.5 Flash-Lite と Helium minimal を比較"]
    Q3 -->|"いいえ"| H["Gemini Helium"]
```

### ベンチマークの読み方

公式発表の主な数値です([S1])。

| ベンチマーク | Helium | Hydrogen |
|---|---|---|
| Artificial Analysis Intelligence Index v5.1(xhigh) | 55 | 50 |
| Code Arena: WebDev(Elo) | 1,755 | 1,699 |
| AutomationBench v1.5 | 52.0% | 44.0% [S4] |
| Agents' Last Exam | 74.3% | 67.3% |
| GraphWalks(256k〜1M トークン) | 86.8% | 58.5% |
| HLE-Diamond(xhigh) | 64.7% | 58.8% |

**推奨**: すべての指標で首位ではありません。たとえば Terminal-Bench 4.1 では、モデルカードの比較で Claude Sonnet 5.5 が上回ると報じられています([S13])。採用判断は自分のタスクの評価セットで行ってください。

---

## Step 2. 最初の呼び出し

公式は新しい Interactions API のクイックスタートを示しています。`GenerateContent` も使えます([S2] [S3])。

| API | 向いている場面 |
|---|---|
| Interactions API | サーバー側で会話状態を保持したい、非同期実行したい |
| GenerateContent | ステートレス処理、履歴を自分で管理したい |

```bash
pip install --upgrade google-genai
export GEMINI_API_KEY="your-api-key"
```

**Google Cloud 側の API を使う場合**: Step 7 の動画の例は、`genai.Client(enterprise=True, project=..., location=...)` で接続します。この例は `GEMINI_API_KEY` だけでは動きません。次の2つを用意してください。

- **ADC(アプリケーションのデフォルト認証情報)**([S2]): 手元の環境では `gcloud auth application-default login` で設定します。
- **バケットへのアクセス権**: `gs://` で指定するファイルを読み取れる権限です。

### Python

```python
from google import genai

client = genai.Client()  # 環境変数 GEMINI_API_KEY を読み込む

first = client.interactions.create(
    model="gemini-helium",
    input="Go でスレッドセーフなトークンバケット式レートリミッターを書いてください。",
    generation_config={"thinking_level": "medium"},
)
if first.status != "completed":
    raise RuntimeError(f"1回目の応答が完了しませんでした(status: {first.status}, id: {first.id})")
print(first.output_text)

# 会話の継続(状態と thought signature はサーバー側で保持される)
second = client.interactions.create(
    model="gemini-helium",
    input="並行アクセスとバースト上限を検証するテストを追加してください。",
    previous_interaction_id=first.id,
)
print(second.output_text)
```

### TypeScript

Python とは別のパッケージです。先にインストールします。

```bash
npm install @google/genai
```

```typescript
import { GoogleGenAI } from "@google/genai";

const client = new GoogleGenAI({});

const design = `
- API サーバー3台が、それぞれのメモリでトークンバケットを管理する
- 上限は API キーごとに毎分100リクエスト、バーストは20リクエスト
- 上限を超えたリクエストには、本文のない 429 を返す
`;

const interaction = await client.interactions.create({
  model: "gemini-helium",
  input: `次のレート制限の設計について、弱点を3つ挙げてください。\n${design}`,
  generation_config: { thinking_level: "medium" },
});

if (interaction.status !== "completed") {
  throw new Error(
    `応答が完了しませんでした(status: ${interaction.status}, id: ${interaction.id})`,
  );
}
if (!interaction.output_text?.trim()) {
  throw new Error(`応答本文が空でした(id: ${interaction.id})`);
}
console.log(interaction.output_text);
```

### REST

```bash
curl "https://generativelanguage.googleapis.com/v1beta/interactions" \
  -H "x-goog-api-key: $GEMINI_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "model": "gemini-helium",
    "input": "冪等性キーの役割を簡潔に説明してください。",
    "generation_config": {"thinking_level": "low"}
  }'
```

---

## Step 3. 思考レベルを設計する(最重要)

思考レベルは、品質・速度・コストを左右する主な調整手段です([S3])。

### 使い分け

| レベル | 主な用途 | 注意 |
|---|---|---|
| `minimal` | 抽出、分類、ルーティング、即応チャット | Antigravity では選べない。事実質問には不向き |
| `low` | 要約、軽いツール呼び出し、大量処理 | 事実性の確認が必要 |
| `medium` | 対話型コーディング、UI 試作、computer use | Hydrogen の medium とは調整が異なるため再測定 |
| `high`(既定) | 複雑なコーディング、エージェント実行、文書分析 | まずここから始める |
| `xhigh` | `high` で解けない難問 | 遅く、トークンも多い |

出典: [S2] [S3]

### コストとスコアの実測(第三者)

Artificial Analysis の測定値を紹介する記事によるものです([S7] [S8] [S9])。

| 設定 | 指数スコア | 1タスクあたりコスト |
|---|---|---|
| Helium `high` | 50 | $2.28 |
| Helium `xhigh` | 55 | $3.80 |
| Hydrogen `xhigh`(参考) | 50 | $3.61 |

`minimal` の指数スコアは21と報じられています([S8])。レベルを下げると能力も大きく変わります。

前世代 Hydrogen の例ですが、Simon Willison 氏の SVG 生成テストでは、`high` が出力5,311トークン(3.99セント)、`xhigh` が31,477トークン(23.61セント)でした([S10])。1つの例でも約6倍の差が出ています。

### 決め方

```mermaid
flowchart TD
    S["high で評価セットを実行"] --> Q{"品質基準を満たすか"}
    Q -->|"満たす"| D["medium, low の順に下げて再評価"]
    Q -->|"満たさない"| P["プロンプトと入力資料を見直す"]
    P --> R["high で再評価"]
    R --> Q2{"品質基準を満たすか"}
    Q2 -->|"満たす"| D
    Q2 -->|"満たさない"| X["xhigh または上位モデルを評価"]
    D --> F["基準を満たす最も低いレベルを採用"]
```

公式も、大きめの `max_output_tokens` で全レベルを評価し、基準を満たす最低レベルを選ぶよう案内しています([S3])。

### 評価スクリプトの例

```python
import time
from google import genai
from google.genai import types

client = genai.Client()

CASES = [
    {"prompt": "17 * 23 の答えを数字だけで返してください。", "expected": "391"},
    # 実際の業務データに近いケースを追加する
]

for level in ["MINIMAL", "LOW", "MEDIUM", "HIGH", "XHIGH"]:
    passed = output_tokens = 0
    elapsed = 0.0
    for case in CASES:
        start = time.perf_counter()
        res = client.models.generate_content(
            model="gemini-helium",
            contents=case["prompt"],
            config=types.GenerateContentConfig(
                thinking_config=types.ThinkingConfig(thinking_level=level),
                max_output_tokens=65536,
            ),
        )
        elapsed += time.perf_counter() - start
        usage = res.usage_metadata
        if usage is None:
            raise RuntimeError(f"usage_metadata が取得できませんでした(level={level})")
        output_tokens += (usage.candidates_token_count or 0) + (usage.thoughts_token_count or 0)
        passed += (res.text or "").strip() == case["expected"]

    print(f"{level:8} pass={passed}/{len(CASES)} out_tokens={output_tokens} sec={elapsed:.1f}")
```

---

## Step 4. プロンプトとコンテキストを設計する

### 基本原則

| 原則 | 内容 | 区分 |
|---|---|---|
| 明確で具体的に書く | 目的、範囲、前提を言葉にする。曖昧な形容詞は測れる条件に置き換える | 公式 [S6] |
| 必要な資料は渡す | 社内規程やデータは、モデルが知っている前提にしない | 公式 [S6] |
| 思考手順を細かく指示しない | 思考機能を使うなら、推論の進め方は指定せずに試す | 公式 [S6] |
| 感情的な圧力を避ける | お世辞や脅しなどは取り除く | 公式 [S6] |
| 詰め込みすぎない | 要約・抽出・翻訳・作文などは必要に応じて分割する | 公式 [S6] |
| 固定内容を先頭に置く | システム指示、ツール定義、参照資料を先頭にしてキャッシュを効かせる | 公式 [S2] |
| 完了条件を書く | 何を確認できたら終了かを示す | 推奨 |

### コーディング依頼テンプレート(推奨)

```markdown
## 目的
注文 API の二重決済を防ぐ。

## 範囲
- 変更してよい: src/payments/ 配下
- 変更してはいけない: DB スキーマ、公開 API の型

## 前提
- Go を使用。既存のロギング規約に従う。

## 完了条件
- 並行リクエストの再現テストが通る
- 既存テストがすべて通る

## 報告
- 変更点の要約
- 未検証の点と、置いた仮定
```

Helium は周辺コードを書き直さず、狙った変更にとどめる方向へ改善したとされています([S1])。それでも範囲の明記は有効です。

---

## Step 5. 構造化出力とツール利用

### 構造化出力

「JSON で返して」と文章で頼むのではなく、スキーマを指定します。公式は、生の JSON をプロンプトで要求すると、壊れたツール呼び出しや空応答が起こりうるとしています([S2])。

```python
from typing import Literal
from pydantic import BaseModel
from google import genai
from google.genai import types

class Ticket(BaseModel):
    category: Literal["billing", "bug", "feature", "other"]
    urgency: Literal["low", "medium", "high"]
    summary: str
    needs_human: bool

client = genai.Client()

res = client.models.generate_content(
    model="gemini-helium",
    contents="請求が2回されています。今日中に返金してください。",
    config=types.GenerateContentConfig(
        system_instruction="問い合わせを分類してください。判断材料が足りなければ needs_human を true にします。",
        response_mime_type="application/json",
        response_schema=Ticket,
        thinking_config=types.ThinkingConfig(thinking_level="LOW"),
    ),
)
print(res.parsed)
```

### function calling の必須ルール

| ルール | 理由 |
|---|---|
| `thought_signature` を元の `Part` のまま返す | 欠落や改変は HTTP 400 になる |
| 呼び出しと応答の `id`、`name`、順序を一致させる | 対応関係が必要 |
| 会話の末尾は user か function の応答にする | モデル応答の事前入力(prefill)は非対応 |
| ツールは必ず宣言する | 独自の生テキスト形式で呼ばせない |

出典: [S2] [S3]

```mermaid
flowchart TD
    U["ユーザー入力"] --> M["Helium が応答"]
    M --> C{"function call があるか"}
    C -->|"ない"| A["回答を返す"]
    C -->|"ある"| V{"許可されたツールと引数か"}
    V -->|"いいえ"| E["エラーをモデルに返す"]
    V -->|"はい"| W{"書き込みや送信を伴うか"}
    W -->|"はい"| H["人間の承認"]
    W -->|"いいえ"| T["ツールを実行"]
    H -->|"承認"| T
    H -->|"拒否"| E
    T --> R["結果を同じ id で返す"]
    E --> R
    R --> M
```

### 安全なエージェントループ

次の例は読み取り専用ツールのみを扱います。引数の検証に使う `jsonschema` は、`pip install jsonschema` で追加します。

```python
from google import genai
from google.genai import types
from jsonschema import ValidationError, validate

client = genai.Client()

def get_order_status(order_id: str) -> dict:
    return {"order_id": order_id, "status": "shipped"}  # ダミー実装

ALLOWED = {"get_order_status": get_order_status}

declaration = types.FunctionDeclaration(
    name="get_order_status",
    description="注文番号から配送状況を取得する(読み取り専用)",
    parameters_json_schema={
        "type": "object",
        "properties": {"order_id": {"type": "string"}},
        "required": ["order_id"],
    },
)
SCHEMAS = {declaration.name: declaration.parameters_json_schema}
config = types.GenerateContentConfig(
    tools=[types.Tool(function_declarations=[declaration])],
    thinking_config=types.ThinkingConfig(thinking_level="MEDIUM"),
)

history = [types.Content(role="user", parts=[types.Part(text="注文 A-1001 の状況は?")])]

for _ in range(8):  # ループ回数に上限を設ける
    res = client.models.generate_content(model="gemini-helium", contents=history, config=config)
    if not res.candidates:  # プロンプトがブロックされると、候補は返らない
        reason = res.prompt_feedback.block_reason if res.prompt_feedback else None
        print(f"応答がありません(block_reason: {reason})")
        break
    candidate = res.candidates[0]
    # MAX_TOKENS などで途中で切れた応答は、回答にも履歴にも使わない
    if candidate.finish_reason != types.FinishReason.STOP:
        print(f"応答は完結していません(finish_reason: {candidate.finish_reason})")
        break
    history.append(candidate.content)  # thought_signature を含めてそのまま保持

    if not res.function_calls:
        print(res.text)
        break

    parts = []
    for call in res.function_calls:
        func, args = ALLOWED.get(call.name), call.args or {}
        try:
            if func:  # 宣言したスキーマに合わない引数では、ツールを実行しない
                validate(args, SCHEMAS[call.name])
            result = func(**args) if func else {"error": "許可されていないツールです"}
        except ValidationError as exc:
            result = {"error": f"引数がスキーマに合いません: {exc.message}"}
        except Exception as exc:
            result = {"error": str(exc)}
        parts.append(types.Part(function_response=types.FunctionResponse(
            id=call.id, name=call.name, response=result,
        )))
    history.append(types.Content(role="user", parts=parts))
else:
    print("上限に達したため停止しました")
```

---

## Step 6. ハルシネーション対策

### 何が起きているか(第三者)

AA-Omniscience は、検索を使わず記憶だけで難問に答えさせるテストです。ここでの「ハルシネーション率」は、正解できなかった問題のうち、「分からない」と控えずに誤答した割合です([S7])。全回答の誤り率ではありません。

| 設定 | ハルシネーション率 |
|---|---|
| Hydrogen(最上位設定) | 約8% |
| Helium `xhigh` | 約18% |
| Helium `low` | 約30% |
| Helium `minimal` | 約59% |

出典: [S7] [S8] [S9]。モデルカードも、ハルシネーションを既知の限界に挙げています([S4])。

### 対策(推奨)

1. 事実質問には `minimal` を使わない。
2. 2026年3月以降の情報が必要なら、Search グラウンディングを使う([S2] [S4])。
3. 社内情報は資料として渡し、「資料にない場合は不明と答える」と指示する。
4. 引用元を画面に表示し、重要な数値は元資料と照合する。
5. コードはテスト・型検査・静的解析で検証する。

```python
from google import genai
from google.genai import types

client = genai.Client()

res = client.models.generate_content(
    model="gemini-helium",
    contents="Gemini API の gemini-helium の最新の料金改定を、根拠とともに教えてください。",
    config=types.GenerateContentConfig(
        tools=[types.Tool(google_search=types.GoogleSearch())],
        system_instruction="確認できない事項は「確認できませんでした」と明記してください。",
    ),
)
if not res.candidates:  # プロンプトがブロックされると、候補は返らない
    reason = res.prompt_feedback.block_reason if res.prompt_feedback else None
    raise RuntimeError(f"応答がありません(block_reason: {reason})")
candidate = res.candidates[0]
if candidate.finish_reason != types.FinishReason.STOP:
    raise RuntimeError(f"応答は完結していません(finish_reason: {candidate.finish_reason})")
print(res.text)

meta = candidate.grounding_metadata
for chunk in (meta.grounding_chunks or []) if meta else []:
    if chunk.web:
        print(chunk.web.title, chunk.web.uri)
```

**注意**: AI Studio / Gemini API の無料枠では、Search グラウンディングは使えません。有料枠は月5,000件まで無料(Gemini 3 以降で共有)、超過分は1,000件あたり $14 です([S3])。この件数は、Gemini へのリクエスト数ではなく、モデルが実行した**検索クエリの数**です。1回のリクエストで複数の検索クエリが実行され、それぞれに課金されることがあります([S2] [S3])。リクエスト数だけでは費用を見積もれないため、1リクエストあたりの検索クエリ数も測ってください。

有料枠の検索には、月間の無料件数とは別に、1日の上限もあります。既定では**1プロジェクトあたり1日1,500リクエスト**です。足りない場合は、AI Studio から引き上げを申請できます([S18])。

---

## Step 7. マルチモーダル入力

### 動画

既定の `AUTO` は、短い動画を1回で処理する `STATIC`、長い動画を複数回サンプリングする `AGENTIC` に振り分けます([S2])。

| 状況 | 指定 |
|---|---|
| 短い・長いが混在する | `AUTO`(既定) |
| `fps` や開始・終了位置を指定する | `STATIC` を明示 |
| 短くても動きが速い、数を数える | `AGENTIC` |

```python
from google import genai
from google.genai import types

# ADC と、バケットの読み取り権限が必要(Step 2 を参照)
client = genai.Client(enterprise=True, project="PROJECT_ID", location="global")

clip = types.Part(
    file_data=types.FileData(file_uri="gs://BUCKET_NAME/demo.mp4", mime_type="video/mp4"),
    media_processing="STATIC",
    video_metadata=types.VideoMetadata(fps=5, start_offset="30s", end_offset="60s"),
)

res = client.models.generate_content(
    model="gemini-helium",
    contents=[clip, "この区間の操作手順を時系列で列挙してください。"],
)
print(res.text)
```

落とし穴は次のとおりです。

- 古い SDK や直接の REST 呼び出しでは、省略時に `STATIC` になる場合があります。Cloud の Interactions API で `background=True` を使う場合も同じです([S2])。
- ステートレスな複数ターンでは、`AGENTIC` が返す処理ステップも次のターンに渡します([S3])。

### PDF と Office ファイル

- 処理オプションを省略した PDF は、288 DPI のページ画像のみが送られます。埋め込みテキストも必要なら `content_layers` に `page_image` と `page_text` を指定します。テキスト分は課金されます([S3])。
- `page_text` だけを指定すると、ページ画像は送られません([S3])。
- Cloud 側では `.docx`、`.pptx`、`.xlsx`、OpenDocument などを直接渡せます([S2])。

---

## Step 8. 長文脈・長大出力・キャッシュ

### コンテキスト予算

1,048,576 トークンは入力・思考・出力の合算です。`high` や `xhigh` の思考トークンも `max_output_tokens` に含まれます([S2])。

- `max_output_tokens` を低く固定しない。回答が途中で切れる原因になります。
- 圧縮(compaction)の閾値が低すぎると、ファイルを読み直すループが起こりえます([S2])。

### long decode(65,536 トークン超)

大規模な複数ファイル改修などに限って使います([S2])。非同期なら Interactions API で `background=True` と `store=True` を指定します。

```python
from google import genai
from google.genai import types

client = genai.Client()

stream = client.models.generate_content_stream(
    model="gemini-helium",
    contents="添付の設計に沿って、全モジュールの移行コードを生成してください。(設計本文をここに入れる)",
    config=types.GenerateContentConfig(
        max_output_tokens=256000,  # 65536 を超えると long decode が有効
        thinking_config=types.ThinkingConfig(thinking_level="HIGH"),
    ),
)
finish_reason = None
for chunk in stream:
    if chunk.text:
        print(chunk.text, end="", flush=True)
    if chunk.candidates and chunk.candidates[0].finish_reason:
        finish_reason = chunk.candidates[0].finish_reason

# STOP 以外(MAX_TOKENS など)や、終了理由が届かない場合は、途中で切れている
if finish_reason != types.FinishReason.STOP:
    print(f"\n[未完了] 出力は完結していません(finish_reason: {finish_reason})")
```

### 暗黙的キャッシュ

- 4,096 トークン以上の共通の先頭部分が、自動でキャッシュの**対象**になります。ヒットした分の読み取りは95%割引です([S2])。
- ヒットと割引は保証されません。保存はベストエフォートで、次のリクエストの前に破棄されることがあります([S17])。
- 明示的キャッシュ(`cached_content`)は使えません。
- 先頭部分に時刻やリクエスト ID など、毎回変わる値を混ぜないでください(推奨)。
- ヒット量は `usage_metadata.cached_content_token_count` で確認します。

---

## Step 9. マルチモデル構成

公式は、Neon や Carbon が計画と検証を担い、Helium が編集・調査・テストを並列実行する構成を案内しています([S1] [S3])。

```mermaid
flowchart TD
    G["目標と完了条件"] --> P["Neon: 計画とタスク分割"]
    P --> W1["Helium: 調査"]
    P --> W2["Helium: 実装"]
    P --> W3["Helium: テスト"]
    W1 --> V["Neon: 統合と検証"]
    W2 --> V
    W3 --> V
    V --> Q{"完了条件を満たすか"}
    Q -->|"いいえ"| P
    Q -->|"はい"| O["人間がレビュー"]
```

次のコードは、この構成のうち「計画 → 並列の提案 → 統合」だけを示す簡略版です。各ワーカーは作業の**提案を文章で返すだけ**で、図にある調査・実装・テストは実行しません。リポジトリの内容もツールも渡していないためです。実行させるには、関連ファイルの内容と、ファイル編集やテスト実行のツールをワーカーに渡し、Step 5 のエージェントループで動かします。

```python
from concurrent.futures import ThreadPoolExecutor
from google import genai

client = genai.Client()

def completed(step: str, interaction):
    """完了した応答だけを返す。上限で切れた incomplete や failed は、後の手順に渡さず止める。"""
    if interaction.status != "completed" or not interaction.output_text:
        raise RuntimeError(f"{step}の応答を使えません(status: {interaction.status}, id: {interaction.id})")
    return interaction

plan = completed("計画", client.interactions.create(
    model="gemini-4-neon",
    store=True,
    input="REST の注文サービスを gRPC へ移行する計画を、独立した3タスクに分けてください。",
))

def propose(task_no: int) -> str:
    """計画のタスク1つについて、作業の提案を文章で返す(ファイルの編集やテストは行わない)。"""
    result = completed(f"タスク{task_no}の提案", client.interactions.create(
        model="gemini-helium",
        input=f"計画のタスク{task_no}だけについて、変更案とテスト案を提案してください。仮定と未検証点も書いてください。",
        previous_interaction_id=plan.id,
    ))
    return result.output_text

with ThreadPoolExecutor(max_workers=3) as pool:
    proposals = list(pool.map(propose, [1, 2, 3]))  # 1つでも完了しなければ、ここで例外になる

review = completed("統合", client.interactions.create(
    model="gemini-4-neon",
    input="次の提案を統合し、矛盾と不足を指摘してください。\n\n" + "\n\n---\n\n".join(proposals),
    previous_interaction_id=plan.id,
))
print(review.output_text)
```

設計上の注意は次のとおりです。

- モデルを切り替えると、前のモデルの thought signature は破棄されます。引き継ぐ内容は明示的な状態要約にします([S2])。
- 並列ワーカーには、編集するファイルを重ならないように割り当てます(推奨)。
- Hacker News では、大型モデルと小型モデルを組み合わせる構成の費用対効果を評価する声がありました([S12]。個人の感想です)。

---

## Step 10. エージェント開発ツールで使う

### Google Antigravity

- Helium を利用できます。ただし `minimal` は選べません([S2])。
- 公式は、並列サブエージェントと組み合わせると SWE-sweep の結果が伸びると報告しています(Antigravity CLI で 18.9%、Hydrogen は 13.5%)([S1])。

### コーディングエージェントで移行する

`gemini-api-dev` スキルを導入すると、次のように依頼できます([S3])。

```text
/gemini-api-dev migrate my app to Gemini Helium
```

### プロジェクトのルールファイル例(推奨)

```markdown
## 作業ルール
- 依頼された範囲だけを変更する。周辺のリファクタリングは提案にとどめる。
- 編集の前に、未確認の仮定を列挙する。
- 変更後はテストと型検査を実行し、結果をそのまま報告する。
- 削除、デプロイ、外部送信は、実行前に人間の承認を得る。
```

---

## Step 11. 移行ガイド

### パラメータの変化

| 項目 | 挙動 | 対応 |
|---|---|---|
| `thinking_budget` | Cloud 側では HTTP 400 | `thinking_level` に置き換える |
| `temperature`、`top_p` | 範囲内の値は無視(範囲外は 400) | 削除する |
| `top_k` | Interactions API では 400 | 削除する |
| `frequency_penalty`、`presence_penalty` | HTTP 400 | 削除する |
| モデル応答の prefill | HTTP 400 | user または function 応答で終える |
| `cached_content` | 非対応 | 暗黙的キャッシュに任せる |

出典: [S2] [S3]

```diff
 response = client.models.generate_content(
-    model="gemini-4-hydrogen",
+    model="gemini-helium",
     contents=conversation_history,
     config=types.GenerateContentConfig(
-        temperature=0.2,
         thinking_config=types.ThinkingConfig(
-            thinking_budget=8192,
+            thinking_level="HIGH",
         ),
     ),
 )
```

### チェックリスト

- [ ] モデル ID を `gemini-helium` に変更した
- [ ] `eu` エンドポイントに依存していないか確認した
- [ ] 非対応パラメータを削除した
- [ ] `medium` を使う処理を再測定した
- [ ] 3.x Flash からの移行では、既定が `medium` から `high` に変わる点を確認した
- [ ] 動画の `AUTO` と PDF の既定変更の影響を確認した
- [ ] 旧来の入力64K出力という前提をやめ、合算1Mで設計し直した
- [ ] long decode を使う場合は、Python SDK の `google-genai` を 2.34.0 以上に更新した(Cloud の案内。GenerateContent と Interactions API で共通)
- [ ] 動画の処理モードを省略して `AUTO` を既定にする場合は、`google-genai` を GenerateContent なら 3.7.0 以上、Interactions API なら 2.34.0 以上に更新した(Cloud の案内。どちらも SDK の版で、Python 本体の版ではない)
- [ ] Cloud の Interactions API で `background=True` を使い、動画を自動で振り分けたい場合は、動画の入力に `processing="auto"` を明示した(省略すると、`google-genai` が 2.34.0 以上でも `STATIC` になる [S2]。AI Studio の案内 [S3] では、`background` を使う場合も既定は `auto`)

出典: [S2] [S3]

---

## Step 12. セキュリティ

### プロンプトインジェクション

公式によると、Gray Swan の Indirect Prompt Injection Benchmark 2.0 で、15回の試行に対する攻撃成功率は1.3%です(Hydrogen は3.7%)([S1])。改善していますが、ゼロではありません。

この数値は、攻撃1件ごとの成功率ではありません。シナリオごとに「最大15種類の攻撃を1回ずつ試したとき、1つ以上が成功する確率」を求め、全シナリオで平均した値です([S16])。分母は攻撃の件数ではなく、シナリオの数です。Gray Swan の公開ページでは、Hydrogen の対象は67シナリオです。Helium のシナリオ数は、発表と安全性報告書の本文では確認できませんでした。

Simon Willison 氏は、次の3つが同時に揃う構成を「致命的な三要素(lethal trifecta)」と呼び、避けるよう勧めています([S14])。

| 要素 | 例 | 切り離し方(推奨) |
|---|---|---|
| 非公開データへのアクセス | メール、社内 DB | 最小権限、読み取り範囲の限定 |
| 信頼できない内容への接触 | Web ページ、受信メール、添付ファイル | 別のエージェントに隔離する |
| 外部への送信手段 | HTTP リクエスト、メール送信 | 送信先の許可リスト、人間の承認 |

```mermaid
flowchart TD
    A{"非公開データを読めるか"} -->|"はい"| B{"信頼できない内容を読むか"}
    A -->|"いいえ"| S["リスクは相対的に低い"]
    B -->|"はい"| C{"外部に送信できるか"}
    B -->|"いいえ"| S
    C -->|"はい"| D["危険: 構成を分割し、経路を断つ"]
    C -->|"いいえ"| S
```

### データと鍵の扱い

- AI Studio / Gemini API の**無料枠のデータは製品改善に使われます**。有料枠は使われません([S3])。機密データは無料枠に送らないでください。
- API キーはクライアント側のコードに埋め込まず、シークレット管理を使います(推奨)。
- 防御目的の「Helium for cyber」は、承認された Fairwind Program アカウント向けです([S1])。

---

## Step 13. コストと本番運用

### 料金(USD、100万トークンあたり)

| 区分 | 入力 | 出力(思考を含む) | キャッシュ読み取り |
|---|---|---|---|
| Standard | $1.50 | $7.50 | $0.075 |
| Batch / Flex | $0.75 | $3.75 | $0.0375 |
| Priority | $2.70 | $13.50 | $0.135 |

出典: [S3]

### 試算の例

入力20万トークン(うち18万がキャッシュ)、出力8,000トークンの場合です。

| 条件 | 1回の費用 |
|---|---|
| Standard、キャッシュなし | $0.3600 |
| Standard、キャッシュあり | $0.1035(約71%減) |
| Batch、キャッシュあり | 約 $0.0518 |

```python
def estimate_cost(prompt: int, cached: int, output: int, batch: bool = False) -> float:
    """prompt はキャッシュ分を含む。output は思考トークンを含む。"""
    in_rate, out_rate, cache_rate = (0.75, 3.75, 0.0375) if batch else (1.50, 7.50, 0.075)
    return ((prompt - cached) * in_rate + cached * cache_rate + output * out_rate) / 1_000_000

print(estimate_cost(200_000, 180_000, 8_000))              # 約 0.1035
print(estimate_cost(200_000, 180_000, 8_000, batch=True))  # 約 0.0518
```

### 本番チェックリスト(推奨)

- [ ] 単価ではなく「成功した1タスクあたりの費用」で比較している
- [ ] 思考レベルを処理の経路ごとに設定している
- [ ] 急がない処理は Batch か Flex に回している
- [ ] タイムアウト、指数バックオフ付きの再試行を実装している(モデルカードは遅延やタイムアウトの可能性に触れています [S4])
- [ ] 書き込み系ツールの再試行は冪等にしている
- [ ] エージェントのターン数と費用に上限がある
- [ ] モデルや設定を変えるたびに回帰評価を実行している

---

## アンチパターン早見表

| やりがちなこと | 問題 | 代わりに |
|---|---|---|
| すべて `xhigh` | 費用と待ち時間が増える | 評価して最低限のレベルを選ぶ |
| 事実質問に `minimal` | 誤答が増えやすい | `high` とグラウンディング |
| 「JSON で返して」だけ | 壊れた出力の原因になる | `response_schema` |
| 履歴から signature を削る | HTTP 400 | 応答の `content` をそのまま保持 |
| `video_metadata` を付けて `AUTO` を明示 | エラーや指定の無視が起こる | `STATIC` を明示 |
| 無料枠に機密データ | 製品改善に利用される | 有料枠を使う |
| モデル切り替えで思考の引き継ぎを期待 | signature は破棄される | 状態要約を渡す |

---

## 補足: 開発者・利用企業の声とその他のベストプラクティス

### 公式発表に掲載されたパートナーの声

Google が選んで掲載した事例のため、好意的な内容に偏る可能性があります([S1])。

| 発言者 | 要点 | 実践への示唆 |
|---|---|---|
| Nick Frolov 氏(JetBrains) | 社内評価で、medium は32〜39%少ないトークンで同等以上、high は最大55%削減 | レベルごとにトークン量を測り直す |
| David Petrou 氏(Continua AI) | レビュー判定では `low` でも Hydrogen を精度と速度で上回った | 検証タスクは低いレベルから試す価値がある |
| Brian Tanner 氏(Artificial Agency) | 軽い思考レベルでも Python のバグ修正課題をすべて解いた | 自社の課題で確認する |

### 独立した開発者の知見

| 知見 | ソース |
|---|---|
| 思考レベルで出力量と費用が大きく変わる(Hydrogen での実験) | Simon Willison [S10] |
| エージェントでは三要素の組み合わせを避ける | Simon Willison [S14] |
| 大型モデルと小型モデルの組み合わせは費用対効果が高いという感想 | Hacker News [S12] |
| 発表日の独自試験と公式資料の突き合わせ | OpenAgents [S7] |

### 本ガイドで確認できなかったこと

- Simon Willison 氏による Helium 単体の検証記事は、今回の調査では確認できませんでした。
- Artificial Analysis の数値は、同社ページを直接ではなく、紹介記事を通じて確認しています。
- コード例は公式ドキュメントと SDK の形式に基づきますが、実際の API では実行していません。

---

## 参考ソース

### 公式

| 番号 | 内容 | URL |
|---|---|---|
| [S1] | 発表ブログ(2026-12-18、12-23 更新) | https://blog.google/innovation-and-ai/models-and-research/gemini-models/introducing-gemini-helium/ |
| [S2] | Google Cloud 開発者ガイド | https://docs.cloud.google.com/gemini/platform/models/guides/gemini-helium |
| [S3] | AI Studio「What's new in Gemini Helium」(料金・移行) | https://aistudio.google.com/docs/whats-new-gemini-helium |
| [S4] | Google DeepMind モデルカード | https://deepmind.google/models/model-cards/gemini-helium/ |
| [S5] | Google Cloud モデル仕様ページ | https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/gemini/helium |
| [S6] | プロンプト設計戦略(Gemini 共通) | https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/prompts/prompt-design-strategies |
| [S17] | AI Studio: コンテキストキャッシュ | https://aistudio.google.com/docs/caching |
| [S18] | AI Studio: Google 検索によるグラウンディング | https://aistudio.google.com/docs/google-search |

### 第三者・開発者

| 番号 | 内容 | URL |
|---|---|---|
| [S7] | OpenAgents: 公式資料と独立測定の突き合わせ | https://openagents.org/blog/posts/2026-12-20-gemini-helium-explained |
| [S8] | DEV Community: 思考レベル別の比較 | https://dev.to/huang_stephen/gemini-helium-same-price-43-fewer-output-tokens-2npi |
| [S9] | BigGo Finance: Artificial Analysis の結果紹介 | https://finance.biggo.com/news/3f5cf853-1c70-4bc7-ac7e-0d93a73724a1 |
| [S10] | Simon Willison: xhigh の影響(Hydrogen) | https://simonwillison.net/2026/Nov/20/llm-gemini/ |
| [S11] | Simon Willison: Neon と料金の整理 | https://simonwillison.net/2026/Nov/18/llm-gemini/ |
| [S12] | Hacker News 発表スレッド | https://news.ycombinator.com/item?id=50953587 |
| [S13] | NYC Data Science Academy: ベンチマーク解説 | https://nycdatascience.com/learn/gemini-helium-explained/ |
| [S14] | Simon Willison: The lethal trifecta(2025-06) | https://simonwillison.net/2025/Jun/16/the-lethal-trifecta/ |
| [S15] | 噂の名称と正式名称の整理 | https://roo.beehiiv.com/p/gemini-4-helium |
| [S16] | Gray Swan: 間接プロンプトインジェクション評価の定義と結果 | https://grayswan.ai/hazards/prompt-injection |

### その他の参考

| 内容 | URL |
|---|---|
| Vercel AI Gateway の対応告知 | https://vercel.com/changelog/gemini-helium-now-available-on-ai-gateway |
| 9to5Google の発表記事 | https://9to5google.com/2026/12/18/gemini-helium/ |

[S1]: https://blog.google/innovation-and-ai/models-and-research/gemini-models/introducing-gemini-helium/
[S2]: https://docs.cloud.google.com/gemini/platform/models/guides/gemini-helium
[S3]: https://aistudio.google.com/docs/whats-new-gemini-helium
[S4]: https://deepmind.google/models/model-cards/gemini-helium/
[S5]: https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/gemini/helium
[S6]: https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/prompts/prompt-design-strategies
[S7]: https://openagents.org/blog/posts/2026-12-20-gemini-helium-explained
[S8]: https://dev.to/huang_stephen/gemini-helium-same-price-43-fewer-output-tokens-2npi
[S9]: https://finance.biggo.com/news/3f5cf853-1c70-4bc7-ac7e-0d93a73724a1
[S10]: https://simonwillison.net/2026/Nov/20/llm-gemini/
[S11]: https://simonwillison.net/2026/Nov/18/llm-gemini/
[S12]: https://news.ycombinator.com/item?id=50953587
[S13]: https://nycdatascience.com/learn/gemini-helium-explained/
[S14]: https://simonwillison.net/2025/Jun/16/the-lethal-trifecta/
[S15]: https://roo.beehiiv.com/p/gemini-4-helium
[S16]: https://grayswan.ai/hazards/prompt-injection
[S17]: https://aistudio.google.com/docs/caching
[S18]: https://aistudio.google.com/docs/google-search
