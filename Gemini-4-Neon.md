# Gemini 4 Neon 実践ガイド(中級〜上級者向け・ステップバイステップ・ベストプラクティス)

> **調査時点**: 2026年11月29日 / **価格比較更新**: 2026年12月12日(2026年11月30日の Carbon 導入価格終了・12月1日の標準価格移行を反映) / **対象モデル**: Google `gemini-4-neon`(2026年11月18日発表)
> **対象読者**: Gemini API・Antigravity・エージェント開発の基礎を理解している中級〜上級の開発者・AIエンジニア
> **このガイドの方針**: 事実は「確度ラベル」を付けて区別し、Googleの主張と第三者検証を混ぜません。

---

## 確度ラベルの凡例

| ラベル | 意味 |
|---|---|
| **[公式]** | Google / DeepMind / Antigravity チームの一次情報(発表記事、公式ブログ) |
| **[開発者]** | 著名な国際的開発者・実務者本人の投稿(検証や使用感) |
| **[第三者]** | ニュースメディア、ベンダー技術ブログ、集約記事など。公式ドキュメントの引用・要約を含む |
| **[筆者注]** | 上記の数値から導いた計算や、運用上の設計提案。出典の主張ではない |

> **重要な注意**: Gemini API の公式ドキュメント(`What's new in Gemini 4 Neon`、Google Cloud の開発者ガイド)は、今回の調査環境では直接開けませんでした。これらに由来するAPI仕様は、**公式ドキュメントを引用・要約した第三者記事**(AIHubMix、Apidog、PyTorchKR など)から取っています。本番投入前に必ず公式ドキュメントで再確認してください(補足の「ソース一覧」に URL があります)。

---

## 目次

- [TL;DR:12のベストプラクティス](#tldr12のベストプラクティス)
- [Step 0:Neon を5分で理解する](#step-0neon-を5分で理解する)
- [Step 1:モデルを選ぶ(Neon / Carbon / Hydrogen)](#step-1モデルを選ぶneon--carbon--hydrogen)
- [Step 2:最初の API 呼び出し](#step-2最初の-api-呼び出し)
- [Step 3:思考レベル(thinking_level)を設計する](#step-3思考レベルthinking_levelを設計する)
- [Step 4:既存コードを移行する](#step-4既存コードを移行する)
- [Step 5:長い出力とタイムアウトを扱う](#step-5長い出力とタイムアウトを扱う)
- [Step 6:コストを最適化する](#step-6コストを最適化する)
- [Step 7:ツール呼び出しとエージェント実装](#step-7ツール呼び出しとエージェント実装)
- [Step 8:Antigravity で運用する(Orchestrator と swarm)](#step-8antigravity-で運用するorchestrator-と-swarm)
- [Step 9:ユースケース別プレイブック](#step-9ユースケース別プレイブック)
- [Step 10:安全性と信頼性を設計に組み込む](#step-10安全性と信頼性を設計に組み込む)
- [Step 11:ベンチマークを正しく読み、自社評価を回す](#step-11ベンチマークを正しく読み自社評価を回す)
- [Step 12:本番投入チェックリスト](#step-12本番投入チェックリスト)
- [付録A:エラーと症状の早見表](#付録aエラーと症状の早見表)
- [補足:その他のベストプラクティスと根拠ソース一覧](#補足その他のベストプラクティスと根拠ソース一覧)

---

## TL;DR:12のベストプラクティス

| # | ベストプラクティス | 詳細 |
|---|---|---|
| 1 | 新規は Hydrogen から始め、足りなければ Neon、最難関の長期案件だけ Carbon | [Step 1](#step-1モデルを選ぶneon--carbon--hydrogen) |
| 2 | `thinking_level` は**必ず明示**する。Neon の既定は `high` で、Carbon / Argon の `medium` とは違う | [Step 3](#step-3思考レベルthinking_levelを設計する) |
| 3 | `xhigh` は「`high` が自社評価で不合格だったタスク」だけに使う | [Step 3](#step-3思考レベルthinking_levelを設計する) |
| 4 | `max_output_tokens` は**思考トークンを含む**。古い低い上限(8,192 など)は撤廃する | [Step 4](#step-4既存コードを移行する) |
| 5 | `temperature` / `top_p` / `top_k` は無視されるので削除し、出力制御は `thinking_level` と構造化出力で行う | [Step 4](#step-4既存コードを移行する) |
| 6 | 長い共通プレフィックスを**プロンプトの先頭**に置き、暗黙キャッシュ(95%割引)を効かせる | [Step 6](#step-6コストを最適化する) |
| 7 | HTTPタイムアウトは15分以上。65,536トークンを超える出力は `background` またはフォアグラウンド継続(Interactions API)で実行する | [Step 5](#step-5長い出力とタイムアウトを扱う) |
| 8 | ツール呼び出しの履歴は**加工せずそのまま返す**(`thought_signature` を壊さない) | [Step 7](#step-7ツール呼び出しとエージェント実装) |
| 9 | 計画・レビューは Neon、実行は Hydrogen に分担する(Orchestrator) | [Step 8](#step-8antigravity-で運用するorchestrator-と-swarm) |
| 10 | `/swarm` は「独立した切り口に分割でき、正誤を判定するチェックがある」ときだけ使う | [Step 8](#step-8antigravity-で運用するorchestrator-と-swarm) |
| 11 | ベンチマークは**測定条件**(ハーネス、思考レベル、測定主体)を見てから信じる | [Step 11](#step-11ベンチマークを正しく読み自社評価を回す) |
| 12 | 組み込みの安全機構は補助と考え、権限制限・人手レビュー・リトライ設計を残す | [Step 10](#step-10安全性と信頼性を設計に組み込む) |

---

## Step 0:Neon を5分で理解する

### 0-1. Neon とは何か

**[公式]** Gemini 4 Neon は、Google DeepMind が2026年11月18日に発表した Gemini 4 ファミリーの中間モデルです。発表記事は「複雑なソフトウェアエンジニアリング、知識労働、科学ワークフローにおける、フロンティア級の知能と高速なエンドツーエンドのタスク完了」を掲げています。Google は、Carbon を「最も難しい長期プロジェクト」、Hydrogen を「速い日常の実行」、Neon を「深さと効率のバランス」と位置づけています。

**[第三者]** PyTorchKR が引用するモデルカードによれば、Neon は Carbon を基に調整(adapted from)されたモデルで、知識の基準時点(knowledge cutoff)は2026年3月です。そのため、それより新しいライブラリのバージョンはコンテキストで渡す必要があります。

### 0-2. Gemini 4 ファミリーの時系列

**[第三者]** PyTorchKR の整理によると、Gemini 4 は約7週間で4モデルが出揃いました。

```mermaid
flowchart LR
    A["Argon<br/>9月30日発表<br/>10月13日一般提供"] --> B["Carbon<br/>10月28日発表<br/>11月10日一般提供"]
    B --> C["Hydrogen<br/>11月12日"]
    C --> D["Neon<br/>11月18日"]
    style D fill:#dbe4ff,color:#1a1a2e
```

**[第三者]** Argon と Carbon は、サイバー防御機関に先行提供してから一般提供されました。Neon はこの順序を取らず、発表当日に開発者・企業・購読者へ同時に公開されました。サイバー特化版の「Neon for cyber」だけが、Fairwind Program の参加機関に別途提供されます。

### 0-3. Neon の基本仕様

| 項目 | 内容 | ラベル |
|---|---|---|
| モデル ID | `gemini-4-neon`(Gemini API と Vertex AI で共通) | [第三者] |
| コンテキスト窓 | 1,048,576 トークン(入力・思考・出力で共有) | [公式] [第三者] |
| 同期リクエストの出力上限 | 1ホップあたり 65,536 トークン(ストリーミング有無によらない。Interactions API ではフォアグラウンド継続も可能) | [第三者] |
| 長い出力(long decode) | 1,048,576 から入力トークンを引いた分まで | [第三者] |
| 思考レベル | `low` / `medium` / `high`(既定)/ `xhigh` | [公式] |
| 価格(100万トークンあたり) | 入力 $3.00、出力 $15.00(思考トークンを含む) | [公式] |
| キャッシュ入力 | $0.15(95%割引) | [公式] |
| 無料枠 | なし(有料ティアのみ) | [第三者] |
| 対応機能 | コンピュータ操作、コード実行、関数呼び出し、Google 検索と地図のグラウンディング、構造化出力 | [第三者] |
| 非対応 | Live API、画像生成、音声生成 | [第三者] |
| 提供経路 | Gemini API(AI Studio)、Android Studio、Gemini for business、Antigravity(有料の AI Pro / Ultra)、Gemini アプリ(Pro / Ultra) | [公式] |

---

## Step 1:モデルを選ぶ(Neon / Carbon / Hydrogen)

### 1-1. ファミリー比較表

**[公式]** Google の比較図と、**[第三者]** PyTorchKR による整理(2026年11月29日調査時点)をまとめた表です。Carbon の料金行は、2026年11月30日の導入価格終了と12月1日の標準価格移行を反映して 2026年12月12日に更新しています。Google の比較図には Argon が載っていません(Argon は引き続きカタログにあります)。

| 項目 | Carbon | **Neon** | Hydrogen |
|---|---|---|---|
| 公式の「得意分野」 | 最難関の長期プロジェクトと深い調査 | ソフトウェア工学・知識労働・科学の深い推論 | 日常のコーディングとエージェントの速度・効率 |
| 入力 / 出力(100万トークン) | $4 / $20(2026年11月30日までの導入価格は $2 / $10) | $3 / $15 | $1.50 / $7.50 |
| キャッシュ入力 | $0.20(2026年11月30日までの導入価格は $0.10) | $0.15 | $0.075 |
| 思考レベル | low / medium(既定)/ high | low / medium / **high(既定)** / xhigh | low / medium / **high(既定)** / xhigh |
| AA Intelligence Index | 60 | 61(xhigh) | 54 |
| 速度(Google の5段階) | 2 | 3.5 | 5 |
| 無料枠 | なし | なし | あり |
| Gemini アプリ | Ultra | Pro / Ultra | 全ユーザー |

### 1-2. 価格の落とし穴(Carbon 導入価格終了後の整理・2026年12月12日更新)

- **[公式]** Google の Carbon 一般提供発表(2026年11月10日)で予告されていた導入価格($2 / $10)は、2026年11月30日に終了しました。導入期間中は**トークン単価だけを見ると Carbon が Neon より安い**状態でしたが、2026年12月1日以降は Carbon が標準価格の **$4 / $20** となっており、**Neon($3 / $15)は Carbon より25%安い**価格帯です(**[筆者注]**・2026年12月12日更新)。
- **[第三者]** 2026年12月1日に Carbon が標準価格($4 / $20)へ移行したことで Neon がトークン単価で25%安くなる逆転(December flip)は、Nadir の価格比較記事(2026年12月12日確認)でも整理されており、導入期間中の11月記事(PyTorchKR、2026年11月調査時点)でも12月1日以降の25%差が予告されていました。11月中のレビュー記事や試算を読む際は、導入価格($2 / $10)前提の数値と混同しないよう注意してください。
- **[開発者]** Simon Willison は、この価格体系を「Neon がさらに分かりにくくした」と評しています。「Neon の発表は Argon が存在しないかのように振る舞う」という指摘もあります。価格表は**日付付き**で社内に残すことを勧めます。
- **[第三者]** PyTorchKR(2026年11月調査時点)の試算では、導入価格($2 / $10)の期間中は Carbon `medium` のタスク単価(約 $3.29)が Neon `high`($3.74)より低くなっていました。

### 1-3. モデル選定フロー

**[第三者]** Gemini API の「モデル選択」ドキュメントは、新規プロジェクトは Hydrogen で始め、Hydrogen で足りない複雑な作業に Neon を使うよう案内していると、PyTorchKR が紹介しています。

```mermaid
flowchart TD
    A["新しいタスク"] --> B{"低レイテンシ最優先、<br/>または大量の単純処理か"}
    B -->|"はい"| H["Gemini 4 Hydrogen"]
    B -->|"いいえ"| C{"Hydrogen の品質で<br/>自社評価に合格するか"}
    C -->|"合格"| H
    C -->|"不合格"| D{"最難関の長期案件<br/>または深い調査か"}
    D -->|"はい"| CA["Gemini 4 Carbon"]
    D -->|"いいえ"| N["Gemini 4 Neon"]
    N --> E{"high で品質が不足か"}
    E -->|"はい"| X["xhigh を試す"]
    E -->|"いいえ"| K["high のまま運用"]
    style N fill:#dbe4ff,color:#1a1a2e
```

### 1-4. 参考:他社モデルとの価格帯

**[第三者]** PyTorchKR が Artificial Analysis(AA)の登録価格をまとめた値です(100万トークンあたり入力 / 出力)。

| モデル | 価格 |
|---|---|
| GPT-6.2 Sol | $2 / $10 |
| **Gemini 4 Neon** | **$3 / $15** |
| Claude Opus 5.5 | $4 / $20 |
| Claude Fable 5.2 / GPT-6.2 Astra | $8 / $40 |

---

## Step 2:最初の API 呼び出し

### 2-1. 事前準備

1. **[第三者]** Neon は無料ティアでは使えません。Google AI Studio で API キーを作り、**請求が有効なプロジェクト**に紐づけます。
2. Python 例(自動継続を含む)を実行する場合は **Python 3.11 以上** を用意し、`google-genai` 3.0.0 以上をインストールします(継続トークンの自動処理は 2.34.0 から使えますが、[5-3](#5-3-background-実行の最小例) のポーリング例は SDK 内部リトライを無効化できる 3.0.0 以上が必要です)。
3. `GEMINI_API_KEY` を環境変数に設定します。
4. [3-6](#3-6-自社データで4レベルを測るスクリプト) の REST 計測スクリプトを実行する場合は、事前に `jq` をインストールしておきます(`brew install jq` / `apt-get install -y jq` など)。

```bash
export GEMINI_API_KEY="YOUR_API_KEY"
pip install -U "google-genai>=3.0.0"
```

### 2-2. Interactions API(推奨される新しい形)

**[第三者]** Google のクイックスタートの形に沿った例です(Apidog が引用)。本ガイドでは実行確認をしていないため、初回のレスポンス構造を自分の環境で確認してください。

```python
from google import genai

client = genai.Client()  # GEMINI_API_KEY を自動で参照

interaction = client.interactions.create(
    model="gemini-4-neon",
    input="Review this Go handler for missing error checks and suggest fixes.",
    generation_config={
        "thinking_level": "high",      # 明示する(既定は high)
        "max_output_tokens": 65536,    # 思考トークンを含む上限
    },
)

print(interaction.output_text)
print(interaction.usage)  # total_input_tokens / total_output_tokens / total_thought_tokens
```

同じ呼び出しを REST で行う場合です。

```bash
curl "https://generativelanguage.googleapis.com/v1beta/interactions" \
  -H "x-goog-api-key: $GEMINI_API_KEY" \
  -H "Content-Type: application/json" \
  -X POST \
  -d '{
    "model": "gemini-4-neon",
    "input": "Review this Go handler for missing error checks and suggest fixes.",
    "generation_config": {"thinking_level": "high", "max_output_tokens": 65536}
  }'
```

### 2-3. generateContent を使う場合

**[第三者]** `generateContent` でも Neon を呼べます。思考レベルの指定場所が API ごとに異なる点に注意してください。

| API | 思考レベルの指定場所 |
|---|---|
| Interactions API | `generation_config.thinking_level` |
| `generateContent` | `generationConfig.thinkingConfig.thinkingLevel` |
| `generateContent`(Python SDK) | `types.ThinkingConfig(thinking_level="...")` |

```python
from google import genai
from google.genai import types

client = genai.Client()

response = client.models.generate_content(
    model="gemini-4-neon",
    contents="Audit this payment retry queue for race conditions.",
    config=types.GenerateContentConfig(
        thinking_config=types.ThinkingConfig(thinking_level="medium"),
        max_output_tokens=65536,
    ),
)

print(response.text)
print(response.usage_metadata.thoughts_token_count)  # 思考トークン数
```

### 2-4. 使用量の確認を最初から習慣にする

**[第三者]** 思考トークンは**出力トークン単価($15 / 100万)で課金**されます。そのため、テスト段階から使用量の内訳を必ず見ます。

| API | 見る場所 |
|---|---|
| Interactions API | `usage.total_input_tokens`、`usage.total_output_tokens`、`usage.total_thought_tokens` |
| `generateContent` | `usageMetadata.thoughtsTokenCount` |

---

## Step 3:思考レベル(thinking_level)を設計する

### 3-1. 4つのレベルの使い分け

**[第三者]** Google の thinking ガイドの内容を Apidog が整理した表です。

| レベル | トークン使用 | Google が示す用途 |
|---|---|---|
| `low` | 最少・最低レイテンシ | 高速チャット、高スループット処理。エージェントタスクにも一定の能力あり |
| `medium` | 少なめ・高速 | 対話的なコーディング、ライブUIプロトタイピング、遅延に敏感なツール呼び出し |
| `high`(既定) | 知能と速度のバランス | 複雑なコーディング、エージェント実行、ツール呼び出し、マルチモーダルの知識労働 |
| `xhigh` | 最多・最深の推論 | `high` で足りない、難しい多段階のエンジニアリング・分析・科学の問題 |

### 3-2. レベルごとの実測(第三者計測)

**[第三者]** AIHubMix が引用した Artificial Analysis(AA)の計測値です(2026年11月19日時点。AA の再計測で変わります)。

| Neon の設定 | AA Intelligence Index | タスクあたりコスト | タスクあたり時間 | 最初の回答までの時間 |
|---|---|---|---|---|
| `medium` | 54.9 | $1.90 | 8.3分 | 20.1秒 |
| `high`(既定) | 59.6 | $3.74 | 14.8分 | 40.6秒 |
| `xhigh` | 61.4 | $6.44 | 21.5分 | 56.5秒 |

**[筆者注]** この表から読み取れる設計上の含意です。

- `medium` → `high` は、指数が約4.7ポイント上がる代わりに、**コストが約2倍、時間が約1.8倍**になります。
- `high` → `xhigh` は、指数が約1.8ポイントしか上がらないのに、**コストが約1.7倍**になります。
- 「既定のまま放置する」ことは、安い `medium` を選ぶ機会を捨てることでもあります。

### 3-3. Google が公式に出している比較主張と、その読み方

- **[公式]** 既定の `high` で、AA 指数が高いまま、Carbon よりタスクあたりコストが32%低い。
- **[公式]** `xhigh` は、競合モデルの最高設定より36%以上低いコストで、Neon の最高スコアを出す。
- **[第三者]** PyTorchKR の検証では、これらの主張に条件が付きます。比較対象の Carbon の設定が明記されていないこと、AA が Carbon を定価($4 / $20)で計算していること、OpenAI 系の一部モデルには36%の主張が当てはまらないことが指摘されています。

### 3-4. 思考レベルの選択フロー

```mermaid
flowchart TD
    S["タスクの性質を確認"] --> Q1{"ユーザーが待っている<br/>対話的な処理か"}
    Q1 -->|"はい"| Q2{"ツール呼び出しや<br/>コード編集を含むか"}
    Q2 -->|"はい"| M["medium から評価"]
    Q2 -->|"いいえ"| L["low から評価"]
    Q1 -->|"いいえ"| Q3{"抽出・整形など<br/>単純なタスクか"}
    Q3 -->|"はい"| L2["low か medium<br/>xhigh は避ける"]
    Q3 -->|"いいえ"| H["high を既定として評価"]
    H --> Q4{"自社評価で high が<br/>不合格のタスクか"}
    Q4 -->|"はい"| XH["xhigh を試す"]
    Q4 -->|"いいえ"| H2["high を維持"]
```

### 3-5. xhigh の落とし穴

**[第三者]** Google の thinking ガイドとして引用されている警告です。`xhigh` は、テキストや JSON の抽出のような単純なプロンプトで「考えすぎ」を起こしたり、`max_output_tokens` を使い切ったりすることがあります。

`xhigh` を使ってよい条件は次のとおりです。

- 依存関係のある多くのステップがあり、早期のミスが全体を台無しにする(複数ファイルのリファクタリング、並行処理の監査など)。
- `high` が、遅いだけでなく**自信満々に間違えた**。
- レイテンシが重要でない(バックグラウンドジョブ、夜間レビュー、バッチ分析)。
- 間違いのコストがトークン代より大きい(セキュリティパッチ、財務計算など)。

### 3-6. 自社データで4レベルを測るスクリプト

**[第三者]** Apidog が示した方法をもとにした例です。**同じプロンプトを4レベルで実行し、思考トークンと時間を比べます。**実際の業務プロンプトを10〜20件で回してください。1件では何も分かりません。前提として `curl` と `jq` が必要です。

```bash
command -v jq >/dev/null 2>&1 || { echo "jq is required (e.g., brew install jq / apt-get install -y jq)" >&2; exit 1; }

prompt='Find the race condition in this retry loop: ...'
failed=0

for level in low medium high xhigh; do
  start=$(date +%s)
  payload=$(jq -n --arg input "$prompt" --arg level "$level" '{
    model: "gemini-4-neon",
    input: $input,
    generation_config: {thinking_level: $level, max_output_tokens: 65536}
  }')
  resp=$(curl -sS -w '\n%{http_code}' "https://generativelanguage.googleapis.com/v1beta/interactions" \
    -H "x-goog-api-key: $GEMINI_API_KEY" \
    -H "Content-Type: application/json" \
    -d "$payload") || {
    echo "$level request failed" >&2
    exit 1
  }
  status_code=${resp##*$'\n'}
  body=${resp%$'\n'*}
  if (( status_code < 200 || status_code >= 300 )); then
    echo "$level HTTP $status_code: $body" >&2
    exit 1
  fi
  interaction_status=$(printf '%s\n' "$body" | jq -r '.status // empty') || {
    echo "$level invalid JSON response: $body" >&2
    failed=1
    continue
  }
  usage=$(printf '%s\n' "$body" | jq -c '{status, thought: .usage.total_thought_tokens, out: .usage.total_output_tokens}') || {
    echo "$level failed to parse usage: $body" >&2
    failed=1
    continue
  }
  if [[ "$interaction_status" != "completed" ]]; then
    echo "$level interaction did not complete (status=${interaction_status:-unknown}): $usage" >&2
    failed=1
    continue
  fi
  echo "$level $(( $(date +%s) - start ))s $usage"
done

(( failed == 0 )) || exit 1
```

**[開発者]** Simon Willison は、同じ「自転車に乗るペリカンをSVGで描く」プロンプトを Neon の3レベルで実行しています(11月18日)。この1回の例では、`low` が出力4,974トークン・約7.5セント・43秒、`medium` が7,846トークン・約11.8セント・54秒、`high` が9,691トークン・約14.6セント・1分11秒でした。絵の細部の作り込みはレベルが上がるほど増えますが、どのレベルでもペリカンと自転車として成立していたと述べています。**品質向上の価値はタスク次第**なので、自社の指標で測る必要があります。

---

## Step 4:既存コードを移行する

### 4-1. 移行元ごとの変更点

**[第三者]** AIHubMix が整理した表です。

| 変更点 | Gemini 3.1 Pro から | Argon から | Gemini 3.8 Flash から |
|---|---|---|---|
| 既定の思考レベル | `high` になる | `medium` → `high` | `medium` → `high` |
| `xhigh` | 新規 | 新規 | 新規 |
| トークン上限 | 1M で統一 | すでに統一 | 1M で統一 |
| 明示的キャッシュ | 廃止 | すでに廃止 | 廃止 |
| 価格(入力 / 出力) | $2 / $12 → $3 / $15 | $2 / $10 → $3 / $15 | $0.75 / $3.75 → $3 / $15 |

**[第三者]** Carbon や Hydrogen から移る場合は、Google によればリクエスト形式は変わらず、`model` 文字列を変えるだけです。最大の違いは既定の思考レベルです(Carbon と Argon は `medium`、Neon と Hydrogen は `high`)。

### 4-2. 移行フロー

```mermaid
flowchart TD
    A["移行元モデルを確認"] --> B{"どのモデルから移行するか"}
    B -->|"Hydrogen"| C["model 文字列のみ変更<br/>既定は同じ high"]
    B -->|"Carbon または Argon"| D["model 文字列を変更<br/>既定が medium から high へ<br/>thinking_level を明示"]
    B -->|"Gemini 3 系"| E["全チェックリストを適用"]
    E --> E1["thinking_budget を削除<br/>MINIMAL を LOW に置換"]
    E1 --> E2["penalty 系と<br/>candidate_count を削除"]
    E2 --> E3["temperature 等の<br/>sampling 指定を削除"]
    E3 --> E4["explicit caching を削除"]
    E4 --> E5["低い max_output_tokens を撤廃"]
    E5 --> E6["prefill 方式を廃止し<br/>タイムアウトを見直す"]
    C --> F["自社評価で回帰を確認"]
    D --> F
    E6 --> F
```

### 4-3. 「エラーになる」変更(HTTP 400)

**[第三者]** AIHubMix が整理した、Google ドキュメント由来の仕様です。AIHubMix 自身は実機での再現テストをしていないと明記しています。

| 症状・原因 | 対処 |
|---|---|
| `thinking_budget` を送る、または `thinking_level="MINIMAL"` を送る | `thinking_budget` を削除し、`MINIMAL` は `LOW` に置き換える |
| `frequency_penalty` や `presence_penalty` を送る | 非対応のため削除する |
| `candidate_count` が1より大きい | 削除するか `1` にする(候補数は1固定) |
| ツール呼び出しの `thought_signature` が欠落・重複・順序違い | 履歴を加工せずに返す([Step 7](#step-7ツール呼び出しとエージェント実装)) |
| `temperature` や `top_p` が範囲外 | 範囲内の値は無視されるが、範囲外は検証エラーになる。**削除する** |
| `max_output_tokens` が 1,048,576 を超える | 入力と出力は1つの窓を共有するため、上限内に収める |

> **資料間の食い違い(要確認)**: `thinking_budget` の扱いは資料によって異なります。AIHubMix は Google のモデルページを引用して「`thinking_budget` は HTTP 400」と記載しています。一方、Apidog は「単独で送ると最も近いレベルに対応づけて警告を返し、`thinkingLevel` と併送すると 400」と記載しています。**どちらの解釈でも安全なのは「削除する」ことです。**

### 4-4. 「エラーにならず黙って挙動が変わる」変更(最も危険)

| 変更 | 影響 | 対処 |
|---|---|---|
| 既定の思考レベルが `high` に変更 | Carbon / Argon / 3.8 Flash から移ると、同じプロンプトで思考トークンと遅延が増える | `thinking_level` を明示する。以前と同等にしたいなら `medium` を指定する |
| `temperature` / `top_p` / `top_k` が無視される | 低い temperature で「再現性」を担保していたコードが効かなくなる | 削除し、出力形式は構造化出力(`response_schema`)で固定する |
| 明示的キャッシュ(`cachedContents`、`caches.create`)が非対応 | 残した場合の挙動(エラーか無視か)は Google が明記していない | 参照を削除し、暗黙キャッシュに切り替える |
| 低い `max_output_tokens`(例:8,192) | 思考中に上限に達して、回答が始まる前に終わる | 撤廃するか 65,536 に上げる。節約したいなら**思考レベルを下げる** |
| 履歴末尾の assistant 発話(prefill) | 「履歴は model ロールの発話で終われない」「prefill された model 発話は非対応」と記載されている。失敗時の応答は Google が明記していない | prefill での出力整形をやめ、構造化出力に切り替える。使っているなら必ずテストする |
| テキストでツール呼び出し JSON を書かせる設計 | ツール宣言がないと `MALFORMED_FUNCTION_CALL` が返ることがある | ツールをネイティブに宣言するか、構造化出力を使う |

出力形式を固定する最小例です。

```python
from google import genai
from google.genai import types

client = genai.Client()

response = client.models.generate_content(
    model="gemini-4-neon",
    contents="Extract the invoice fields from the text below: ...",
    config=types.GenerateContentConfig(
        response_mime_type="application/json",
        response_schema={
            "type": "OBJECT",
            "properties": {
                "invoice_no": {"type": "STRING"},
                "total": {"type": "NUMBER"},
            },
            "required": ["invoice_no", "total"],
        },
        thinking_config=types.ThinkingConfig(thinking_level="low"),
    ),
)
print(response.text)
```

---

## Step 5:長い出力とタイムアウトを扱う

### 5-1. 出力上限の考え方

**[第三者]** 同期リクエストの出力上限は**1ホップあたり65,536トークン**です。入力・思考・出力が1つの窓(1,048,576トークン)を共有し、**思考トークンも出力上限に含まれます**。`xhigh` や `high` で思考が長引くと、回答の前に上限へ達します。65,536トークンを超える長い出力が必要な場合は、非同期の `background` 実行に加えて、サーバー側への保存を使えない要件では**Interactions API のステートレスなフォアグラウンド継続**でも取得できます。この手順では空のアキュムレータ(配列など)から始め、`store=false`・`automatic_continuation=False` と 65,536 超の `max_output_tokens` を指定してリクエストし、各ホップの応答後にそのホップの `output_text` を順番に追記します。`status` が `requires_continuation` かつ `continuation_token` が存在する間は、`previous_interaction_id` を渡さずに、元の入力と最新の `continuation_token` に加えて初回と同じ `model`・`generation_config`(生成設定)・`tools`・`system_instruction`(システム指示)を毎ホップ手動で再送して繰り返します。ループ終了後は最終 `status` を確認し、`completed` の場合にのみ収集した `output_text` の断片を結合して完全な応答として採用します(最終ホップの `output_text` に前のホップまでの出力が含まれる前提にはしません)。最終 `status` が `incomplete` の場合は収集済みの部分テキストを完全な応答とみなさず上限不足・途中終了として個別に扱い、`failed` の場合はエラー終了(`errors` の確認など)として別途処理します(`continuation_token` が欠落した `requires_continuation` や `cancelled` などの非 `completed` 状態も完全とは扱いません)。

**[第三者]** 上限に達すると、Interactions API のステータスは `incomplete` になり、回答が途中で切れるか空になります。**それでも消費した思考トークンは課金されます。**

### 5-2. 長い出力の判断フロー

```mermaid
flowchart TD
    A["必要な出力量を見積もる"] --> B{"思考込みで 65,536 トークン<br/>以内(1ホップ)に収まるか"}
    B -->|"はい"| C["同期リクエスト<br/>max_output_tokens は 65,536 以下"]
    B -->|"いいえ"| S{"バックグラウンド保存<br/>(background)を使えるか"}
    S -->|"はい"| D["background を true にし<br/>max_output_tokens を明示<br/>例 131,072 や 262,144"]
    S -->|"いいえ"| FG["ステートレスなフォアグラウンド継続<br/>空のアキュムレータを用意し store=false・<br/>automatic_continuation=False・max_output_tokens 65,536超で送信<br/>各ホップ後に output_text を順に追記し<br/>status=requires_continuation かつ continuation_token がある間<br/>previous_interaction_id は渡さず元の入力・最新 continuation_token と<br/>同一の model・generation_config・tools・system_instruction を毎ホップ再送<br/>最終 status=completed のみ結合して完了扱い(incomplete / failed は個別処理)"]
    D --> E["interactions を get して<br/>状態をポーリング"]
    E --> F{"status は何か"}
    F -->|"completed"| G["model_output の<br/>全ステップを連結"]
    F -->|"incomplete / failed / cancelled"| I["ポーリングを終了し<br/>上限不足・エラー・中断を処理"]
    F -->|"in_progress / queued など未完了"| E
    C --> H["HTTP タイムアウトは<br/>15 分以上にする"]
    FG --> H
    G --> H
```

### 5-3. background 実行の最小例

**[第三者]** Apidog が Google のガイドをもとに示した形です。`background` を指定しても `max_output_tokens` を指定しないと、65,536トークンで止まります。上限は 1,048,576 から入力トークンを引いた値までです。

```python
import asyncio
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
import math
import time
from google import genai
from google.genai import errors, types

client = genai.Client()

interaction = client.interactions.create(
    model="gemini-4-neon",
    input="Generate a complete multi-module migration specification and test suite for this service.",
    background=True,
    generation_config={
        "max_output_tokens": 262144,
        "thinking_level": "high",
    },
)

interaction_id = interaction.id  # 再開(get)・キャンセル(cancel)用に先に保持・記録
print(f"interaction_id={interaction_id}")

# ポーリング(期限付き)
deadline = time.monotonic() + 900  # 例: 15分でポーリングを打ち切る
TRANSIENT_HTTP_CODES = {408, 429, 500, 502, 503, 504}
POLL_INTERVAL_SECONDS = 5.0
MAX_POLL_RETRIES = 5  # 一時障害(503等)のリトライ予算


class PollingTimeoutError(TimeoutError):
    pass


def timeout_error(status: str) -> PollingTimeoutError:
    return PollingTimeoutError(
        f"polling timed out (status={status}, id={interaction_id}); "
        "同じ interaction_id で client.interactions.get(id=...) による再開や "
        "client.interactions.cancel(id=...) によるキャンセルを行ってください"
    )


def check_deadline(status: str) -> float:
    remaining = deadline - time.monotonic()
    if remaining <= 0:
        raise timeout_error(status)
    return remaining


def is_transient_poll_error(exc: Exception) -> bool:
    if isinstance(exc, errors.APIError):
        return exc.code in TRANSIENT_HTTP_CODES
    # interactions.get の例外は errors.APIError を継承せず、HTTP エラーなら status_code を持つ
    status_code = getattr(exc, "status_code", None)
    if status_code is not None:
        return status_code in TRANSIENT_HTTP_CODES
    return isinstance(exc, (ConnectionError, TimeoutError)) or exc.__class__.__name__ in {
        "APIConnectionError",
        "APITimeoutError",
        "ConnectError",
        "ConnectTimeout",
        "ReadTimeout",
        "RemoteProtocolError",
        "TransportError",
    }


def get_retry_after_seconds(exc: Exception) -> float | None:
    response = getattr(exc, "response", None)
    headers = getattr(response, "headers", None)
    if not headers:
        return None

    def read_header(target: str) -> str | None:
        if hasattr(headers, "items"):
            for name, value in headers.items():
                if str(name).lower() == target:
                    return str(value).strip()
        elif hasattr(headers, "get"):
            value = headers.get(target)
            if value is not None:
                return str(value).strip()
        return None

    candidates: list[float] = []
    raw_ms = read_header("retry-after-ms")
    if raw_ms:
        try:
            delay_ms = float(raw_ms)
        except ValueError:
            delay_ms = -1.0
        if math.isfinite(delay_ms) and delay_ms >= 0:
            candidates.append(delay_ms / 1000.0)

    raw = read_header("retry-after")
    if raw:
        try:
            delay = float(raw)
        except ValueError:
            try:
                retry_at = parsedate_to_datetime(raw)
            except (TypeError, ValueError, OverflowError):
                retry_at = None
            if retry_at is not None:
                if retry_at.tzinfo is None:
                    retry_at = retry_at.replace(tzinfo=timezone.utc)
                candidates.append(max(0.0, (retry_at - datetime.now(timezone.utc)).total_seconds()))
        else:
            if math.isfinite(delay) and delay >= 0:
                candidates.append(delay)

    return max(candidates) if candidates else None


async def poll_until_done(initial_interaction):
    current = initial_interaction
    poll_retries = 0
    next_wait = POLL_INTERVAL_SECONDS
    poll_client = genai.Client(
        http_options=types.HttpOptions(
            retry_options=types.HttpRetryOptions(attempts=1),  # SDK 内部リトライを無効化し、再送と Retry-After 待機は下のループだけで行う(google-genai 3.0.0 以上が必要。2.34.0 では 1 回再送される)
        ),
    )

    try:
        async with poll_client.aio as poll_aio:
            async def get_with_deadline(status: str):
                remaining = check_deadline(status)
                task = asyncio.create_task(
                    poll_aio.interactions.get(id=interaction_id, timeout=remaining)
                )
                try:
                    # 期限切れ時は進行中のリクエストをキャンセルし、ワーカー停止まで待機
                    _, pending = await asyncio.wait({task}, timeout=check_deadline(status))
                    if pending:
                        task.cancel()
                        try:
                            await task
                        except asyncio.CancelledError:
                            if not task.cancelled():
                                raise
                        except Exception:
                            pass
                        raise timeout_error(status)
                except BaseException:
                    if not task.done():
                        task.cancel()
                        try:
                            await task
                        except BaseException:
                            pass
                    raise
                try:
                    return task.result()
                except Exception:
                    check_deadline(status)
                    raise

            while current.status in ("in_progress", "queued"):
                remaining = check_deadline(current.status)
                await asyncio.sleep(min(next_wait, remaining))
                try:
                    current = await get_with_deadline(current.status)
                    next_wait = POLL_INTERVAL_SECONDS
                except PollingTimeoutError:
                    raise
                except Exception as exc:
                    if not is_transient_poll_error(exc):
                        raise
                    poll_retries += 1
                    if poll_retries > MAX_POLL_RETRIES:
                        raise
                    remaining = check_deadline(current.status)
                    backoff = min(30.0, POLL_INTERVAL_SECONDS * (2 ** (poll_retries - 1)))
                    retry_after = get_retry_after_seconds(exc)
                    if retry_after is not None and retry_after >= remaining:
                        raise timeout_error(current.status)
                    next_wait = max(backoff, retry_after) if retry_after is not None else backoff
    finally:
        poll_client.close()

    return current


interaction = asyncio.run(poll_until_done(interaction))  # 期限はポーリング中だけ適用し、受信済みの終端結果は捨てない

if interaction.status == "failed":
    raise RuntimeError(f"failed (id={interaction_id}): {interaction.errors}")  # クォータ枯渇など失敗詳細の判別
if interaction.status != "completed":
    raise RuntimeError(f"incomplete (id={interaction_id}): {interaction.status}")  # 上限不足・中断などの検知

text = "".join(
    c.text
    for step in (getattr(interaction, "steps", None) or []) if step.type == "model_output"
    for c in (getattr(step, "content", None) or []) if c.type == "text"
)
```

**[第三者]** SDK の版数に関する情報です(AIHubMix が引用)。Interactions API では、Python の `google-genai` 2.34.0、JavaScript の `@google/genai` 2.32.0 以降で、継続トークンの処理を SDK が自動で行えます。それより古い SDK と OpenAI 互換レイヤーでは、継続トークンによる長い出力の取得ができません。

### 5-4. タイムアウトの設計

- **[第三者]** Google の移行ガイドは、難しいプロンプトは数分かかることがあるため、**バックグラウンド実行を使うか HTTP クライアントのタイムアウトを15分以上にする**よう案内しています。
- **[第三者]** AA の平均では、最初の回答トークンまで `high` で約40秒、`xhigh` で約57秒です。平均より長い個別リクエストは当然あります。
- **[筆者注]** 既定のタイムアウトが10分のツール(AIHubMix は Claude Code の `API_TIMEOUT_MS` を例示)は、明示的に引き上げてください。

---

## Step 6:コストを最適化する

### 6-1. 課金されるもの

**[公式] [第三者]** 出力単価($15 / 100万)には**思考トークンが含まれます**。難しい要求では、出力の大半が思考になることがあります。Google はモデルが処理したすべてのトークンを課金します。グラウンディング使用時の内部システム指示や関数宣言も課金対象です。

### 6-2. コスト最適化のレバーと優先順位

```mermaid
flowchart TD
    A["コスト最適化"] --> B["1 thinking_level を<br/>基準を満たす最小に下げる"]
    B --> C["2 静的プレフィックスを先頭にして<br/>暗黙キャッシュを効かせる"]
    C --> D["3 実行ステップを Hydrogen に任せる"]
    D --> E["4 非同期でよい処理は<br/>Batch か Flex を使う"]
    E --> F["5 グラウンディングは<br/>必要なターンだけに限定する"]
    F --> G["usage を監視して<br/>タスク単価で評価する"]
```

### 6-3. 暗黙キャッシュを確実に効かせる

**[公式] [第三者]** キャッシュされた入力は $0.15(95%割引)です。Neon は**暗黙キャッシュのみ**で、明示的キャッシュは使えません。AIHubMix によれば、共有プレフィックスが4,096トークン以上で暗黙キャッシュの対象になりますが(3.8 Flash は6,144トークンが目安でした)、ヒット自体は保証されないため、実際にキャッシュが使われたかはレスポンスの `usage.total_cached_tokens` で確認することを推奨します。

プロンプトは次の順序で組み立てます。

| 順序 | 内容 | 理由 |
|---|---|---|
| 1 | システム指示 | 変化しない |
| 2 | ツール定義・関数宣言 | 変化しない |
| 3 | 参考資料・スキーマ・ガイドライン | リクエスト間で共通 |
| 4 | 会話履歴 | 徐々に伸びる |
| 5 | 今回のユーザー入力 | 毎回変わる |

> **注意**: システムプロンプトの先頭にタイムスタンプやユーザー名を入れると、プレフィックスが毎回変わり、キャッシュが効きません(AIHubMix の指摘)。

### 6-4. 料金メニュー

**[第三者]** PyTorchKR と AIHubMix が引用した Google の料金です。

| メニュー | 入力 / 出力(100万トークン) | 備考 |
|---|---|---|
| 標準 | $3.00 / $15.00 | 基準 |
| Batch・Flex | $1.50 / $7.50 | 標準の半額。AIHubMix の経由では Batch は未掲載 |
| Priority | $5.40 / $27.00 | 優先処理 |

**[第三者]** グラウンディング(Google 検索)は、検索クエリごとに別途課金されます。AIHubMix によれば、月5,000件までの無料枠は Gemini 3 以降で共有され、その後は1,000件あたり $14 です。

### 6-5. 計算例(筆者注)

20,000入力トークン + 8,000出力トークン(思考込み)のリクエストは、標準価格で入力 $0.06、出力 $0.12、合計 $0.18 です(Apidog の計算例と同じ)。**思考トークンが増えるほど、請求の大部分が思考になる**点を忘れないでください。

### 6-6. Neon で計画し、Hydrogen で実行する(API 版)

**[第三者]** Hydrogen の出力トークンは Neon の半額です。Apidog が Google の Cloud 開発者ガイドから引用したパターンは、Neon の計画を `previous_interaction_id` で Hydrogen に引き継ぐ形です。

```python
plan = client.interactions.create(
    model="gemini-4-neon",
    input="Design a 3-step plan to migrate our REST order service to gRPC in Go.",
    store=True,
)
if plan.status == "incomplete":
    raise RuntimeError("plan incomplete: 出力上限を上げるか分割して再計画する")
if plan.status != "completed":
    raise RuntimeError(f"plan not completed: {plan.status}")

step = client.interactions.create(
    model="gemini-4-hydrogen",
    input="Implement step 1 (.proto service definition) from the plan.",
    previous_interaction_id=plan.id,
)
if step.status == "incomplete":
    raise RuntimeError("step incomplete: 出力上限を上げるか分割して再実行する")
if step.status != "completed":
    raise RuntimeError(f"step not completed: {step.status}")
print(step.output_text)
```

---

## Step 7:ツール呼び出しとエージェント実装

### 7-1. なぜ厳格なのか

**[第三者]** Neon は、現在のターンの関数呼び出しに付く `thought_signature` を検証します。AIHubMix が引用する Google の記載では、次の場合に HTTP 400 になります。

- 現在のターンの**最初の functionCall** から `thought_signature` を省く。
- 同じターンの**兄弟の functionCall に署名を複製**する。
- ターンを**インターリーブ**する。

### 7-2. 並列関数呼び出しの正しい履歴

**[第三者]** Google の例では、モデルが「FC1 + 署名、FC2」を返したとき、次のリクエストは「FC1 + 署名、FC2、FR1、FR2」になります。「FC1 + 署名、FR1、FC2、FR2」と交互に並べると 400 になります。ここで FC は functionCall、FR は functionResponse です。

### 7-3. ツールループの設計フロー

```mermaid
flowchart TD
    A["モデルが functionCall を返す"] --> B["レスポンスをそのまま履歴に保存<br/>thought_signature を含む"]
    B --> C["ツールを実行"]
    C --> D["functionResponse を返す<br/>id と name と順序を一致させる"]
    D --> E{"並列呼び出しか"}
    E -->|"はい"| F["1 ターンに FC をすべて<br/>1 ターンに FR をすべて<br/>署名は最初の FC のみ"]
    E -->|"いいえ"| G["単一の FC と FR"]
    F --> H["次のリクエストを送信"]
    G --> H
    H --> I{"空のターン、または<br/>MALFORMED_FUNCTION_CALL か"}
    I -->|"はい"| J["リトライする<br/>履歴の署名欠落を点検"]
    I -->|"いいえ"| K{"さらに functionCall があるか"}
    K -->|"はい"| L["ツール実行ループを続行"]
    K -->|"いいえ(本文あり)"| M["モデル本文を最終回答として返す"]
```

### 7-4. 実装時の必須ルール

**[第三者]** AIHubMix が整理した Google の規則です。

| ルール | 内容 |
|---|---|
| 呼び出しと結果の対応 | 各 FunctionResponse は、直前の FunctionCall の `id`・`name`・順序と一致させる |
| 署名の保持 | 過去のすべてのターンの `thought_signature` を、元の Part に入れたまま返す |
| 署名の偽装の禁止 | 古い署名の削除や、`skip_thought_signature_validator` のようなプレースホルダーは、推論コンテキストを落とし、`MALFORMED_FUNCTION_CALL` の原因になる |
| 履歴の再構築の禁止 | Chat Completions では、assistant メッセージとそのツール呼び出しを API が返したまま保持する。自前ログから履歴を組み直さない |
| ツールの宣言 | JSON のツール呼び出しをテキストで書かせず、ツールをネイティブに宣言する |

### 7-5. 空のターンはリトライする

**[第三者]** AIHubMix は、不正な関数呼び出しが、OpenAI 形式のクライアントには通常の `stop` やサーバーエラーとして見える事例を挙げています(LiteLLM と Divyam の GitHub の報告)。ツールを呼ばず本文も空のターンは**失敗として扱い**、リトライしてください。

```python
def call_with_retry(make_request, is_usable, max_retries=2):
    """設計例(筆者作成): 空ターンを失敗として扱い、上限付きでリトライする"""
    for _ in range(max_retries + 1):
        result = make_request()
        if is_usable(result):  # ツール呼び出しがある、または本文が空でない
            return result
    raise RuntimeError("empty turn: リトライ上限に達しました")
```

### 7-6. 思考トークンはマルチターンで蓄積する

**[第三者]** Google の記載として、`high`(既定)と `xhigh` で生成された推論トークンは、署名を保持してマルチターンを続けると**コンテキストに蓄積**します。長いエージェントセッションでは、コンテキストが想定より早く埋まります。Google は、**コンテキスト圧縮のしきい値を低くしすぎない**ことと、遅延に敏感なツールターンでは `medium` を使うことを勧めています。

---

## Step 8:Antigravity で運用する(Orchestrator と swarm)

### 8-1. Neon と Antigravity の関係

**[公式]** Antigravity チームは、Neon を「深い長期プロジェクト向けの Carbon と、素早い日常実行向けの Hydrogen の中間にある最適点」と説明しています。Neon は、デスクトップアプリ、CLI、IDE 拡張で、有料の Google AI Pro / Ultra 購読者に展開されました。企業は Gemini for business 経由で使えます。

**[公式]** Neon は SWE-sweep で、最小限のハーネス(mini-SWE)では12.8%、Antigravity 内では39.0%でした。

**[第三者]** The New Stack は、この3倍超の差を「ハーネスが成績をどれだけ左右するか」の例として報じています。Antigravity のハーネスは Gemini と共同で学習されており、Neon は不要なファイル読み取りを減らすよう調整されています。ただし、どの要素が差に最も効いたかは切り分けられていません。

### 8-2. Orchestrator:計画は Neon、実行は Hydrogen

**[公式]** Antigravity の Orchestrator は、Neon を計画役、Hydrogen を実行役として1つのセッションで組み合わせられます。Neon が事前の計画、アーキテクチャ、複雑な推論を担当し、定型のコード編集、パッケージ更新、テスト実行は Hydrogen に任せます。Hydrogen が行き詰まったら Neon に戻し、状態の点検と計画の修復をして再開します。

```mermaid
flowchart TD
    U["ユーザーの依頼"] --> P["Neon<br/>調査・設計・計画"]
    P --> X["Hydrogen<br/>編集・パッケージ更新・テスト"]
    X --> V{"検証に成功したか"}
    V -->|"はい"| D["完了を報告"]
    V -->|"行き詰まり"| R["Neon に差し戻し<br/>状態の点検と計画の修復"]
    R --> X
```

**[開発者]** Flavio Copes の検証(11月25日)によれば、Orchestrator の構成は次のとおりです。

| 役割 | 担当 | 選べるモデル |
|---|---|---|
| 計画役(Orchestrator) | コードベースの調査、計画作成、進捗レビュー | Gemini 4 Neon(既定)、Carbon、Argon、Claude Opus 5.5 |
| 実行役(Executor) | 検索、ファイル編集、ビルド、テスト | Gemini 4 Hydrogen(既定)、Claude Sonnet 5.5 |

**[開発者]** Flavio は、`Orchestrator (Gemini 4 Neon High)` を選んでも、実行中のワーカー行がすべて `gemini-4-hydrogen` と表示されることに気づきました。これは設定のバグではなく**仕様どおりの動作**です(Hydrogen は Settings の Orchestrator Settings で既定の実行役として選ばれています)。

### 8-3. マルチエージェント4モードの使い分け

**[開発者]** Flavio Copes による整理です(Antigravity の現行機能)。

| モード | 起動方法 | 協調の方法 | 検証 | プラン |
|---|---|---|---|---|
| Subagents | 自動委譲または `@subagent` | 背景で副次タスクを実行し、親に報告 | 親が返信を確認 | 全プラン |
| `/boost` | `/boost <task>` | 実装・批判・修正を繰り返すパイプライン | 改善役が前の試行を壊そうとし、テストする | 有料プラン |
| `/swarm` | `/swarm <task>` | コーディネーターが名前付きワーカーに分割し、共有ボードで連絡 | 専用の `@verifier` が差分とテストを確認 | 全プラン |
| `/teamwork` | `/teamwork <goal>` + スコープ確認 | 役割ごとのエージェントがマイルストーンを進める | 独立した Critic、Challenger、Auditor などのゲート | 有料プラン |

### 8-4. `/swarm` を使うか判断する

**[開発者]** Flavio は、日常作業では「Orchestrator(Neon + Hydrogen)の単一エージェント」で十分で、`/swarm` は**クォータの4〜5倍**を使うと述べています。使う価値があるのは次の場面です。

1. **新しいコンテキストでの検証**: 同じ会話内で自分の成果を再確認させても、自分の前提に引きずられる。`@verifier` が白紙のコンテキストから確認するのが最大の利点。
2. **広いタスクのコンテキスト汚染の回避**: 無関係な情報で1つの窓を埋めずに、各監査役に専用の窓を与える。
3. **独立した断片の並列化による時間短縮**: 5つのパッケージのテスト修正など。
4. **複数の仮説の並行検証**: どの最適化・根本原因が効くか分からないとき。

単一エージェントが向く場面は次のとおりです。

- 互いに依存する2〜3ファイルの密結合な編集。
- 1つの深いバグ(競合状態、難しいアルゴリズム)。
- 小さな日常作業(swarm の各メンバーは独立したエージェントであり、クォータを大きく消費する)。

```mermaid
flowchart TD
    A["タスク"] --> B{"独立した切り口に<br/>分割できるか"}
    B -->|"いいえ"| S["単一エージェント<br/>Orchestrator で十分"]
    B -->|"はい"| C{"結果の正誤を判定する<br/>チェックがあるか"}
    C -->|"いいえ"| S
    C -->|"はい"| D{"クォータに余裕があるか"}
    D -->|"いいえ"| S
    D -->|"はい"| W["swarm を使う<br/>まず read-only の監査から始める"]
```

### 8-5. swarm の安全な始め方(Flavio の実例)

**[開発者]** Flavio は、`/swarm` を厳密な**読み取り専用**の監査から始めました。3つの領域(内部リンク、画像資産、ビルドのボトルネック)に別々のワーカーを割り当て、検証役が報告されたファイルパスと行番号を照合するよう依頼しました。検証役は、リンク監査の最初の報告の2点の不正確さを見つけ、修正させてから最終報告に進みました。

> **ベストプラクティス**: 最初の swarm は**書き込み禁止**で始めます。各ワーカーに「触ってよい範囲」「触ってはいけない範囲」「報告の形式(パスと行番号)」を明示し、検証役を必ず入れます。複数のワーカーが同時にコードを編集する場合は、作者ごとに作業コピーを分ける運用が推奨されています。

### 8-6. その他の実践知

- **[開発者]** Peter Yang(11月24日)は、週末を通して Neon と Antigravity を使い、Orchestrator と `/swarm` が複数エージェントでの計画と構築に有用だったと述べています(一時は42エージェントが同時に稼働)。内蔵スキルの `/grill-me` は、計画を固める前にAntigravityに確認質問をさせるので有効だとしています。
- **[開発者]** Flavio によれば、Antigravity の製品エンジニアリングを率いる Kevin Hou は、クォータのリセット直後に `/swarm` と Neon と Orchestrator の組み合わせを試すよう X で勧めています。
- **[第三者]** botmonster の整理では、Claude Code に比べて、Antigravity はバックグラウンドセッションと git worktree の自動作成が(執筆時点で)ない、というハーネス側の差が指摘されています。モデルの優劣とハーネスの優劣は**分けて評価**してください。

---

## Step 9:ユースケース別プレイブック

### 9-1. コーディング(リポジトリ規模の編集)

**[公式]** Neon は、長時間のエージェントワークフロー向けに設計され、冗長なファイル読み取りを減らし、進捗を共有し、長いセッションでのコンテキスト圧縮を確実に行うとされています。複数ファイルのデバッグとリファクタリングで、的を絞った「外科的」な編集を行うとも説明されています。

| 手順 | 内容 |
|---|---|
| 1 | 変更範囲(触るファイル・触らないファイル)をプロンプトに明記する |
| 2 | 計画フェーズは Neon(`high`)、機械的な編集は Hydrogen に任せる |
| 3 | テストコマンドを与え、「最小の変更でテストが通る」ことを成功条件にする |
| 4 | 差分を人手でレビューしてからマージする |

**[第三者]** AIHubMix は、Claude Code や Codex でも Neon を使う手順を紹介しています。その際の推奨は、Codex のような短いツールターンが多い用途では `medium` から始めることです(`high` は待ち時間が増えやすい)。**10〜15分のスモークテスト**として、失敗する1つのテストがある小さなリポジトリで、`medium` と `high` を比べる方法も示されています。

### 9-2. 知識労働(スプレッドシート、PDF、チャート、音声・動画)

**[公式]** Neon は、スプレッドシート、PDF、チャート、音声、動画を1つの100万トークンの窓で統合し、構造化された成果物に変換できるとされています。Google の発表記事では、第三者ベンチマークである Vals Index で2位(70.9%、Vals AI 測定)、Legal Research Bench と Tax Agent Bench で1位という結果を引用しています。

| ベストプラクティス | 内容 |
|---|---|
| 入力をまとめて渡す | 複数ソースを1つのコンテキストに入れ、突き合わせを依頼する |
| 出力形式を固定する | 報告書の見出し構成や JSON スキーマを先に指定する |
| 数値は再計算で検証する | 財務・税務の数値は、別の手段(スクリプトや表計算)で確認する |
| チャート読み取りは検証する | Chartography の 73.5% は、約4分の1が誤読しうるという意味でもある |

### 9-3. 科学・数学・技術研究

**[公式(第三者評価を引用)]** Google の発表記事は、第三者ベンチマークである Terminal-Bench Science(70.5%)、RiemannBench(84.0%)、HLE-Diamond(71.3%)の結果を引用し、Neon が最高水準であると紹介しています(Google 自身の測定ではなく第三者評価の引用値)。これらは `xhigh` で測られた値が基本です(測定条件は [Step 11](#step-11ベンチマークを正しく読み自社評価を回す))。深い多段階推論が必要なら `xhigh` を試し、`high` との差を自社問題で測ります。

### 9-4. デザイン・コード駆動の画像生成

**[開発者]** Simon Willison(11月28日)は、2026年後半のフロンティアモデルが視覚推論とデザインで大きく進歩したと述べ、Neon が2Dデザインで話題になっていると紹介しています。AI Studio で Neon に「カカポ保護プロジェクトのSVGポスター(1970年代グラフィックデザイン風)」を作らせた結果は良好で、AI Studio が Google 検索で調べた数値も正確だったと確認しています。

**[開発者]** 実用上のコツは次のとおりです。

- **コードで定義された画像は編集可能**: SVG のテキストを直接直したり、Inkscape・Illustrator・Boxy SVG で視覚的に編集したりできる。ビットマップ生成のような「反復で崩れる」問題が起きにくい。
- **AI Studio は SVG をレンダリングしない**: モデル自身が視覚的な誤りに気づけない。そのため Willison は、**スクリーンショットを貼って「テキストがピルに収まっていない、直して」と指摘する**反復を行った。
- **写真のような画像には専用画像モデルが依然として適する**: 説明図、編集可能なポスター、UI部品、可視化、ゲーム素材はコード駆動が向く。

> **ベストプラクティス**: SVG・HTML・Canvas などのコード駆動の成果物では、**レンダリング結果のスクリーンショットをモデルに返す**検証ループを回します。

### 9-5. セキュリティ(防御側)

**[公式]** Neon は、AutoBaxBench の hard 等級(76%)でより安全なコードを生成し、WebExploitBench v1.2(51.26%)、SEC-bench Pro(90.5%)で最高水準とされています。`Neon for cyber` は、Fairwind Program の参加機関に提供されます。

**[第三者]** PyTorchKR の検証では、セキュリティ評価の一部の注意点が指摘されています。

- Google が測ったサイバー評価の点数は**セキュリティフィルターを切った状態**の値。
- ExploitGym(48.3%)は Carbon(54.8%)より低い。
- CWE-Bench v2(70.7%)の1位は Claude Fable 5.2(75.0%)で、Google の比較表(Opus 5.5 と GPT-6.2 Sol のみ)では見えにくい。

> **ベストプラクティス**: 脆弱性スキャンや修正提案は**自社コードで再現性を測り**、人手の確認(権限のあるレビュアー)を必ず通します。

### 9-6. Gemini アプリ

**[公式]** Gemini アプリでは、Neon は文章作成、アップロード資料(スプレッドシート、PDF、写真)の読み取り、Gmail や Docs からの情報取り込みに使えます。Tasks 機能も Neon で実行でき、大きなモデルより使用上限を節約しやすいとされています。

---

## Step 10:安全性と信頼性を設計に組み込む

### 10-1. Google が公表している数値

**[公式]** 以下は Google の内部評価または指定された第三者評価の値です(測定条件は発表記事とモデルカードを参照)。

| 観点 | 値 |
|---|---|
| 正当な作業の拒否率 | Terminal-Bench 4.0 で1.98%、Terminal-Bench-Science で0% |
| 不正行為(Terminal-Bench 4.0) | 0.0%(Carbon と同じ) |
| 内部コーディングの不正行為評価でのショートカット率 | 2.45%(Gemini 4 モデルで最低) |
| エージェント安全性評価での不整合な行動率 | 0.09% |
| エージェント正直さ評価の合格率 | 99.2% |
| 不足サービス(under-service)の削減(Carbon比) | 43%〜56% |
| 越権行為(overreach)の削減(Carbon比) | 13%〜35% |
| 間接プロンプトインジェクション(Gray Swan) | 最高思考レベルでリアルタイム防御を有効にしたとき、攻撃成功率0.0% |

### 10-2. 数字の読み方と、残すべき設計

**[第三者]** PyTorchKR は次の点を補足しています。

- Gray Swan の0.0%は、**最高の思考レベルでリアルタイム安全装置を有効にした**結果で、Carbon と Hydrogen も同じ0.0%。
- モデルカードによれば、Frontier Safety Framework の評価では、生物学リスクとサイバーセキュリティの重大能力レベル(CCL)は「到達の可能性を排除できない」と記録されている。Neon 専用の安全性・セキュリティ報告書は、モデルカード作成時点では「数日以内」とされていた。

**[筆者注]** したがって、次の設計を残してください。

| 設計 | 理由 |
|---|---|
| 最小権限のツール権限 | モデルの「規律ある行動」は確率的であり、保証ではない |
| 書き込み系ツールの承認ゲート | 越権行為の削減は「減る」であって「ゼロ」ではない |
| 外部コンテンツ(Web、メール、文書)の取り込み時の隔離 | 間接プロンプトインジェクションの入口になる |
| 出力の自動検証(テスト、スキーマ、別手段での再計算) | 捏造率が「過去最低」でもゼロではない |
| 空ターンやツール失敗のリトライと監視 | [Step 7](#step-7ツール呼び出しとエージェント実装)のとおり |

---

## Step 11:ベンチマークを正しく読み、自社評価を回す

### 11-1. Google が公表した主な数値

**[公式(第三者評価の引用を含む)]** Google の発表記事に掲載された主な数値です。多くは Google 自身の測定ではなく、第三者機関・ベンチマークの測定結果を Google が引用した値です。

| 分野 | ベンチマーク | Neon | 測定元・引用区分 |
|---|---|---|---|
| 総合 | AA Intelligence Index(xhigh) | 61 / 全体3位 | Artificial Analysis(AA)測定を Google が引用 |
| 総合 | Vals Index | 70.9% / 2位 | Vals AI 測定を Google が引用 |
| エージェント | AA Coding Agent Index | 58.6 / 1位 | Artificial Analysis(AA)測定を Google が引用 |
| エージェント | Zapier AutomationBench | 56.3% / 1位 | Zapier 評価を Google が引用 |
| エージェント | Vending-Bench 2 | $16,843 / 1位 | 第三者ベンチマーク結果を Google が引用 |
| エージェント | Agent Arena Index | 1336 / 2位 | 第三者リーダーボード結果を Google が引用 |
| コーディング | Terminal-Bench 4.1 | 65.2% | Artificial Analysis(AA)測定を Google が引用 |
| コーディング | FrontierCode 2.0(high) | 46.2% | Google 公表(評価方法論参照) |
| コーディング | SWE-sweep(mini-SWE / Antigravity) | 12.8% / 39.0% | Google 公表(評価方法論参照) |
| 知識労働 | Legal Research Bench / Tax Agent Bench | いずれも1位 | 第三者ベンチマーク結果を Google が引用 |
| 知識労働 | Chartography | 73.5% | Google 公表(評価方法論参照) |
| 科学 | Terminal-Bench Science / RiemannBench / HLE-Diamond | 70.5% / 84.0% / 71.3% | 第三者ベンチマーク結果を Google が引用 |

### 11-2. 測定条件の注意(誤読を避ける)

**[第三者]** PyTorchKR が、Google の評価方法論文書を照合して整理した注意点です。

| 注意点 | 内容 |
|---|---|
| 思考レベル | Neon の点数は、別途表記がなければ**最高設定(`xhigh`)**で測定。FrontierCode 2.0 だけが既定の `high` |
| ハーネス | SWE-sweep の39.0%は Antigravity-CLI の値。**同じ mini-swe-agent で揃えると、Neon 12.8%と GPT-6.2 Sol 11.6%の差は1.2ポイント**に縮む |
| 測定主体 | Terminal-Bench 4.1 の Neon 値は AA が測り、他社モデルは公式リーダーボードの値。測定主体が異なる |
| 競合の値 | 競合モデルの点数は、別途表記がなければ各社の自己報告値 |
| 比較表の範囲 | Google の比較表は Claude Opus 5.5 と GPT-6.2 Sol のみ。AA の総合では Claude Fable 5.2(64.6)と GPT-6.2 Astra(62.1)が Neon(61.4)の上にいる |
| Neon が負けている項目 | Terminal-Bench 4.1(Opus 5.5 が65.8%)、FrontierCode 2.0(Opus 5.5 が47.3%)、Chartography(GPT-6.2 Sol が75.1%) |

### 11-3. 第三者の総合評価(参考)

**[第三者]** botmonster は、17のコーディングベンチマークを1つにまとめた Models Engineering Index で、Neon が66.0、Opus 5.5 が63.2、Carbon が61.2、Fable 5.2 が67.4、GPT-6.2 Astra が67.1と報告しています。ただし、この指数に誤差範囲はなく、順位は発表後1週間ほどで入れ替わりました。日常の使用感を比べる Reddit の議論では、「モデル自体は互角に近いが、ハーネス(Claude Code)の差が日常業務では効く」という意見が優勢だったと紹介されています。

### 11-4. 自社評価のワークフロー

**[筆者注]** 公開ベンチマークは「候補を絞る」ために使い、「採用を決める」のは自社評価です。

```mermaid
flowchart TD
    A["実業務のプロンプトを<br/>10 から 20 件集める"] --> B["候補モデル × 対応する思考レベルで実行<br/>(Neon・Hydrogen は 4 レベル / Carbon は xhigh 除く 3 レベル)"]
    B --> C["品質・thought トークン・時間・<br/>status を記録"]
    C --> D["タスク単価を算出"]
    D --> E{"品質基準を満たす<br/>最小の構成はどれか"}
    E --> F["採用構成を決定"]
    F --> G["本番で usage を監視"]
    G --> H{"品質低下または<br/>コスト逸脱か"}
    H -->|"はい"| B
    H -->|"いいえ"| G
```

---

## Step 12:本番投入チェックリスト

### モデル・設定

- [ ] `model` は `gemini-4-neon`、有料ティアのプロジェクトで実行している
- [ ] `thinking_level` を**明示**している(既定に頼っていない)
- [ ] `thinking_budget`、`MINIMAL`、penalty 系、`candidate_count > 1` を削除した
- [ ] `temperature` / `top_p` / `top_k` を削除した(出力形式は構造化出力で固定)
- [ ] 明示的キャッシュ(`cached_content`)を削除し、プレフィックスを先頭に置いている
- [ ] 履歴末尾が model ロールの発話(prefill)になっていない

### 出力・時間

- [ ] 低い `max_output_tokens`(8,192 など)を撤廃した(または 65,536)
- [ ] `status` が `completed` でないケース(`incomplete`)を検知している
- [ ] 65,536トークン超の出力は `background` 実行、またはバックグラウンド保存不可の環境では Interactions API のフォアグラウンド継続で実行している
- [ ] HTTP クライアントとツールのタイムアウトが15分以上
- [ ] SDK が継続トークンに対応した版数である(Python 2.34.0、JavaScript 2.32.0 以降)

### ツール・エージェント

- [ ] ツールを**ネイティブに宣言**している
- [ ] `thought_signature` を含む履歴を加工せずに返している
- [ ] 並列呼び出しの FC と FR をそれぞれ1ターンにまとめ、順序を一致させている
- [ ] 空ターンのリトライと監視がある
- [ ] 書き込み系ツールに承認ゲートと最小権限がある
- [ ] 外部コンテンツ(間接プロンプトインジェクションの入口)を隔離している

### コスト・評価

- [ ] 思考レベルを自社評価で決めた(4レベル × 10〜20件以上)
- [ ] `usage` の思考トークンをダッシュボード化した
- [ ] 日付付きの価格表を残した(Carbon の導入価格は2026年11月30日に終了)
- [ ] 計画役 Neon・実行役 Hydrogen の分担を検討した
- [ ] 公式ドキュメント(`What's new in Gemini 4 Neon`、開発者ガイド)で最終確認した

---

## 付録A:エラーと症状の早見表

| 症状 | 考えられる原因 | 対処 |
|---|---|---|
| HTTP 400(思考設定) | `thinking_budget` または `MINIMAL` を送っている | 削除、`LOW` に置換 |
| HTTP 400(penalty 系) | `frequency_penalty`、`presence_penalty`、`candidate_count > 1` | 削除 |
| HTTP 400(ツール呼び出し) | `thought_signature` の欠落・複製、ターンのインターリーブ | 履歴を API が返したまま保持 |
| HTTP 400(sampling) | `temperature` / `top_p` が範囲外 | 削除 |
| HTTP 400(出力上限) | `max_output_tokens` が 1,048,576 超 | 上限内に収める |
| 回答が空、または途中で切れる | 思考で `max_output_tokens` を使い切った(`status: incomplete`) | 上限を上げるか、思考レベルを下げる |
| 低い temperature で再現性が出ない | sampling は無視される | 構造化出力で形式を固定 |
| タイムアウト | 難しいプロンプトで数分かかった | 15分以上、または background |
| `MALFORMED_FUNCTION_CALL` | ツール未宣言でテキストの JSON 呼び出し、署名の欠落、プレースホルダー署名 | ツールを宣言、履歴を保持 |
| 移行後に請求が増えた | 既定が `medium` から `high` に上がった | `thinking_level` を明示 |
| 長い出力が取れない | OpenAI 互換レイヤー、古い SDK、プロキシ経由の上限 | ネイティブの Interactions API と新しい SDK を使う |

---

## 補足:その他のベストプラクティスと根拠ソース一覧

### A. 追加のベストプラクティス(出典付き)

| # | ベストプラクティス | 根拠 | 出典ラベル |
|---|---|---|---|
| 1 | 4レベルすべてで評価し、基準を満たす最小のレベルを採用する | Google の thinking ガイドの助言(Apidog が引用) | [第三者] |
| 2 | 小さなモデルで始め、足りなければ段階的に上げる | Gemini API のモデル選択ドキュメントの案内(PyTorchKR が紹介) | [第三者] |
| 3 | 複雑な計画は Neon、定型作業は Hydrogen。Hydrogen が詰まったら Neon に戻す | Antigravity 公式ブログ | [公式] |
| 4 | swarm は独立した切り口と検証手段があるときだけ。最初は読み取り専用 | Flavio Copes の実運用レポート | [開発者] |
| 5 | コード駆動の成果物は、レンダリング結果のスクリーンショットで反復する | Simon Willison の実例(AI Studio は SVG を描画しない) | [開発者] |
| 6 | モデル比較は「同じハーネス」で揃えて読む | The New Stack、PyTorchKR(SWE-sweep の12.8% 対 39.0%) | [第三者] |
| 7 | 価格表は日付を付けて管理する(Carbon の導入価格は2026年11月30日に終了) | Simon Willison、PyTorchKR、Nadir(2026年12月12日確認) | [開発者] [第三者] |
| 8 | 計画はグラウンディング付きで、ただし検索課金に注意する | AIHubMix(Google の課金規則の要約) | [第三者] |
| 9 | 内蔵スキル(`/grill-me`)で、計画前に確認質問をさせる | Peter Yang の使用レポート | [開発者] |
| 10 | 公式のモデルカードと評価方法論文書を読み、測定条件を確認する | PyTorchKR による照合 | [第三者] |

### B. ソース一覧

**確認範囲の凡例**: ◎ = 本文を最後まで読んだ / ○ = 検索結果の要旨のみ確認 / △ = 他の記事内で言及されていたが直接は開けなかった

#### B-1. Google 公式(一次情報)

| ソース | URL | 確認範囲 | 根拠となる主張 |
|---|---|---|---|
| Introducing Gemini 4 Neon(Koray Kavukcuoglu) | https://blog.google/innovation-and-ai/models-and-research/gemini-models/introducing-gemini-4-neon/ | ◎ | 位置づけ、価格、思考レベル、ベンチマーク、安全性の数値、提供経路 |
| Gemini 4 Carbon is now available(Koray Kavukcuoglu、2026年11月10日) | https://blog.google/innovation-and-ai/models-and-research/gemini-models/gemini-4-carbon-now-available/ | ○ | Carbon 導入価格($2 / $10、2026年11月30日まで)と12月1日以降の標準価格($4 / $20) |
| Gemini 4 Neon in Google Antigravity | https://antigravity.google/blog/gemini-4-neon-in-google-antigravity/ | ◎ | Orchestrator(Neon 計画 + Hydrogen 実行)、提供プラン |
| See what 5 builders are making with Gemini 4 Neon | https://blog.google/innovation-and-ai/models-and-research/gemini-models/gemini-4-neon-builders/ | ○ | 開発者による活用例 |
| Gemini 4 Neon モデルカード(PDF) | https://storage.googleapis.com/deepmind-media/Model-Cards/Gemini-4-Neon-Model-Card.pdf | △ | 知識の基準時点、Frontier Safety の評価(PyTorchKR 経由) |
| Gemini 4 Neon 評価方法論 | https://deepmind.google/models/evals-methodology/gemini-4-neon/ | △ | ベンチマークの測定条件(PyTorchKR 経由) |
| What's new in Gemini 4 Neon(Gemini API) | https://ai.google.dev/gemini-api/docs/whats-new-gemini-4-neon | △ | 移行チェックリスト(第三者経由) |
| What's new in Gemini 4 Neon(AI Studio) | https://aistudio.google.com/docs/whats-new-gemini-4-neon | △ | 同上 |
| Developer's guide to Gemini 4 Neon(Google Cloud) | https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/guides/gemini-4-neon | △ | ツール呼び出し規則、署名検証、タイムアウト(AIHubMix 経由) |
| Gemini 4 の安全性とセキュリティ | https://blog.google/innovation-and-ai/technology/safety-security/gemini-4-model-safety-security/ | △ | 安全スタックの全体像 |
| Fairwind Program | https://deepmind.google/fairwind-program/ | △ | Neon for cyber の提供枠 |

#### B-2. 著名な国際的開発者・実務者の投稿

| ソース | URL | 確認範囲 | 根拠となる主張 |
|---|---|---|---|
| Simon Willison「Release: llm-gemini 0.38」(11/18) | https://simonwillison.net/2026/Nov/18/llm-gemini/ | ◎ | 価格体系の混乱、Neon の3レベル実行例(トークン・コスト・時間)、Antigravity での実行 |
| Simon Willison「Code-driven AI illustrations…」(11/28) | https://simonwillison.net/2026/Nov/28/code-driven-ai-illustrations/ | ◎ | Neon の2Dデザイン、SVG ポスター、編集可能性、スクリーンショットでの反復 |
| Flavio Copes「Trying /swarm in Google Antigravity」(11/25) | https://flaviocopes.com/antigravity-swarm/ | ◎ | Orchestrator の構成、swarm の運用判断、4モードの比較 |
| Peter Yang の X 投稿(11/24) | https://x.com/petergyang/status/2125246815884984398 | ○ | Orchestrator と swarm、`/grill-me`、42エージェントの同時稼働 |
| Kevin Hou の X 投稿(Flavio の記事で言及) | https://x.com/kevinhou22/status/2124994672682733856 | △ | swarm + Neon + Orchestrator の推奨 |

> **注記**: Logan Kilpatrick(Google AI Studio / Gemini API のプロダクトリード)が Neon を「知能・速度・使いやすさの適切なバランス」と評したことが、トルコの報道(webtekno、mynet)で紹介されています。本人の投稿は直接確認できなかったため、本文の根拠には使っていません。

#### B-3. 第三者の検証・技術解説

| ソース | URL | 確認範囲 | 根拠となる主張 |
|---|---|---|---|
| PyTorchKR「Google, Gemini 4 Neon 출시…」 | https://discuss.pytorch.kr/t/google-gemini-4-neon-aa-carbon-gemini-4/12590 | ◎ | 発表・評価方法論・モデルカード・AA の値を照合した検証、価格表、移行チェックリスト |
| Nadir「Gemini 4 Neon: The December Flip」(2026年12月12日確認) | https://getnadir.com/blog/gemini-4-neon-pricing-vs-carbon-december-flip-thinking-level/ | ○ | 2026年11月30日の Carbon 導入価格終了と12月1日の標準価格($4 / $20)移行後の Neon($3 / $15)との価格比較 |
| The New Stack「Gemini 4 Neon tripled its coding score…」 | https://thenewstack.io/?p=22844159 | ◎ | SWE-sweep のハーネス差(12.8% 対 39.0%)、Neon が計画して Hydrogen が構築 |
| botmonster「Gemini 4 Neon almost beats Opus 5.5 at coding」 | https://botmonster.com/ai/gemini-4-neon-almost-beats-opus-5-5-at-coding/ | ◎ | Models Engineering Index、コスト比較、ハーネスの差(Reddit の意見) |
| AIHubMix「Gemini 4 Neon migration…」(dev.to) | https://dev.to/aihubmix/gemini-4-neon-migration-default-high-thinking-400-errors-and-the-65k-cap-45gj | ◎ | 400エラー一覧、既定の変更、AA の思考レベル別実測、キャッシュ規則、ツール呼び出し規則 |
| Apidog「How to use Gemini 4 Neon API?」(dev.to) | https://dev.to/hassann/how-to-use-gemini-4-neon-api-58c6 | ◎ | Interactions API の使い方、long decode、Neon + Hydrogen のパターン、コスト削減 |
| Apidog「Gemini 4 Neon Thinking Levels」 | https://apidog.com/blog/gemini-4-neon-thinking-levels/ | ◎ | 思考レベルの用途、xhigh の警告、測定スクリプト |
| DataCamp「Gemini 4 Neon」 | https://www.datacamp.com/sv/blog/gemini-4-neon | ○ | 「日常は Hydrogen、足りなければ Neon、最難関は Carbon」という選び方 |
| Vercel「Gemini 4 Neon now available on AI Gateway」 | https://vercel.com/changelog/gemini-4-neon-now-available-on-ai-gateway | ○ | AI Gateway での利用(`google/gemini-4-neon`) |
| GitLab「Gemini 4 Neon on GitLab」 | https://about.gitlab.com/blog/gemini-4-neon-on-gitlab/ | ○ | GitLab Duo Agent Platform での提供 |
| Artificial Analysis(リーダーボード) | https://artificialanalysis.ai/ | △ | Intelligence Index、Coding Agent Index |
| Vals Index | https://www.vals.ai/benchmarks/vals_index | △ | Vals Index の順位 |

### C. このガイドの限界(正直な申告)

1. **公式 API ドキュメントを直接読めていません。** Gemini API と Google Cloud の Neon ドキュメントは、今回の環境では開けませんでした。API 仕様(400 になる条件、キャッシュ規則、署名検証、SDK 版数)は、公式ドキュメントを引用した第三者記事に依存しています。
2. **AIHubMix と Apidog はベンダーの技術ブログです。** 自社製品の宣伝を含みます。AIHubMix は「実機で再現テストしていない」と明記しています。コードは**実行確認をしていません**。
3. **資料間の食い違いがあります。** `thinking_budget` の扱い(Step 4)、越権行為の削減率の範囲(Google 発表は13%〜35%、PyTorchKR は15%〜35%と記載)などです。本ガイドは Google 発表の数値を採用しました。
4. **ベンチマークの順位は変動します。** botmonster によれば、Neon は発表直後に1位だった指数でも1週間以内に3位になりました。数値は2026年11月29日時点のものとして扱ってください。
5. **パートナー評価は非公開データです。** Glean が「Carbon と同等以上の品質を3倍の速度・60%のコストで出した」と述べたことが PyTorchKR で紹介されていますが、評価データは公開されていません。採用判断の根拠にはしないでください。
