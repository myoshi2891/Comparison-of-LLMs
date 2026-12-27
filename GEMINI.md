# GEMINI.md

Updated 2026-12-28

GEMINI.md は Gemini CLI / Gemini Code Assist 向けの入り口。
本リポジトリでは **CLAUDE.md が正本** とし、GEMINI.md はその委譲 pointer として機能する。

2026-12-28グローバルナビ更新: 高さの低い画面でも全カテゴリへ届くよう、カテゴリの一覧（`.ch-megamenu-rail`）だけを縦スクロールする。キーボードで操作中のパネルはホバーで切り替えず、`aria-expanded` を表示中のカテゴリに合わせる。全体Vitest 246 files／3,245 tests成功。詳細はCLAUDE.md／docs/PROGRESS.mdを参照。

2026-12-20グローバルナビ更新: Providersをメガメニュー化し、ドロップダウンとモバイルメニューを画面の高さでスクロールできるようにした。ヘッダーのハンバーガー切替は1200pxへ引き上げた。全体Vitest 246 files／3,229 tests成功。詳細はCLAUDE.md／docs/PROGRESS.mdを参照。

Gemini 4 Hydrogen `/google/hydrogen-guide` を追加（2026-12-20）。指定HTMLの全 21 見出し・12 段落・6 リスト 31 項目・12 表 81 行・3 コード例（highlight.js 11.9.0 全 133 トークン）・6 図解・callout 3 件・11 目次・25 外部リンク・42 CSS 規則を Pure JSX へ完全転写。40 契約（ページ 31／操作 9）、全体 Vitest 245 files／3,204 tests、型検査・対象 Biome・HTML 監査 exit 0・6 図解析が成功。270px 固定目次・900px 通常フロー目次・点と番号・入れ子・全列左寄せ・コード空白を保持。registry の Google カテゴリから導線を導出し、HTML／Markdown は内容無変更保存。npm・ビルド未実行、目視確認はユーザー担当（localhost:3000/google/hydrogen-guide）。詳細は CLAUDE.md／docs/PROGRESS.md を参照。

Gemini 4 Carbon `/google/carbon-guide` を追加（2026-12-20）。指定HTMLの全 68 見出し・46 段落・10 リスト 37 項目・25 表 192 行・7 コード例（highlight.js 11.9.0 全 149 トークン）・9 図解・8 引用・17 目次・192 出典・32 外部リンク・60 CSS 規則を Pure JSX へ完全転写。52 契約（ページ 32／操作 20）、全体 Vitest 243 files／3,164 tests、型検査・対象 Biome・HTML 監査 exit 0・9 図解析が成功。290px 固定目次・900px モバイルバー＋ドロワー開閉・点と番号・入れ子・全列左寄せ・コード空白を保持。registry の Google カテゴリから導線を導出し、HTML／Markdown は内容無変更保存。npm・ビルド未実行、目視確認はユーザー担当（localhost:3000/google/carbon-guide）。詳細は CLAUDE.md／docs/PROGRESS.md を参照。

2026-12-19価格データ更新: 公式確認分の新モデル9件・価格訂正・ルーティング・提供終了表示を反映し、HomeのaddedAt／lastReviewedを2026-12-19へ。詳細はCLAUDE.md／docs/PROGRESS.mdを参照。

2026-11-17レビュー14件: 監査のループ添字・ASI改行、Moonshotのbatch output、Gemini 4ガイド例、README前提条件jqを修正。詳細はCLAUDE.md／docs/PROGRESS.mdを参照。

2026-11-14追加レビュー: 最新ユーザー指示によりHomeのaddedAt／lastReviewedを価格データ更新日の2026-11-13へ同期。監査とHydrogen原稿の修正・検証結果はdocs/PROGRESS.mdを参照。

2026-11-14レビュー: Homeの公開日を2026-10-24へ復元し、確認日のみ2026-11-14へ更新。原本監査・Moonshot抽出・Hydrogen原稿の訂正と検証結果はCLAUDE.md／docs/PROGRESS.mdを参照。

Claude Fable 5.2 `/claude/fable-5-2-best-practices` を追加（2026-11-13）。
指定HTMLの100見出し・98段落・111リスト項目・45表363行・19コード例・10図・21 callout・49外部リンクをPure JSXへ転写。
原本固定の全文・全要素ツリー・110 CSS規則・highlight.js11.12.0全トークンを66契約（ページ31／操作35）で照合。
全体239 files／3065 tests、関連93件、型・lint656 files・HTML監査exit 0・10図解析・pytest135件が成功。
288px固定目次・900pxモバイル開閉・点と番号・入れ子・全列左寄せ・コード空白を保持。
41チェックは原本の9リスト（5・5・8・3・3・6・4・4・3）で独立集計。操作の行／関数100%、分岐89.87%。
registryのClaudeカテゴリから導線を導出し、追加・確認日は2026-11-13、本文の情報基準日は2026-11-12を維持。
カード内text/plainと実行時CLASSDEFSを読む監査を4つのRedから追加し、監査71テスト成功。
HTML／Markdownは内容無変更保存。配信HTMLの3477個の意味的要素が原本と一致し、174 IDに重複なし。
npm・ビルド未実行、依存・設定・ロックは無変更。目視はユーザー担当（localhost:3000）。分離履歴はdocs/PROGRESS.mdを参照。

価格更新（2026-11-13）: Homeの公開日・確認日を更新。公式確認済みのClaude／Gemini新モデル5件を追加し、API 98件／ツール34件。
Carbonの期限付き価格とMoonshot誤抽出防止を検証。pytest 131件＋39 subtests成功。詳細・検証結果はdocs/PROGRESS.mdを参照。

Google Antigravity `/google/antigravity-best-practices` を指定HTMLで完全更新（2026-11-11）。
108見出し・92段落・48リスト項目・61表404行・18コード例・11図・26引用・8表形式チェック・4外部リンクをPure JSXへ転写。
原本固定の全文・要素ツリー・58 CSS規則・highlight.js11.11.0全トークンを66契約（ページ35／操作31）で照合。
全体235 files／2920 tests、関連93件、型・lint642 files・HTML監査exit 0・11図解析・pytest122件が成功。
268px固定目次・900pxモバイル開閉・点と番号・全列左寄せ・コード空白・8行の単一進捗を保持。
操作の行／関数100%、分岐95.06%。共有CSSの表文字サイズ・フッターへの干渉を追加Redからページ内で補正。
Googleカテゴリと公開日2026-05-07を維持し、確認日は2026-11-11、日付はheroへ表示。
HTML／Markdownは内容無変更保存。配信HTMLの3254個の意味的要素と原本が一致し、139 IDに重複なし。
npm・ビルド未実行、依存・設定・ロックは無変更。目視はユーザー担当（localhost:3000）。分離履歴はdocs/PROGRESS.mdを参照。

Gemini Omni `/google/omni-best-practices` を追加（2026-11-11）。
指定HTMLの65見出し・24段落・25リスト項目・29表185行・13コード例・7図・13チェック・24外部リンクをPure JSXへ転写。
原本固定の全文・要素ツリー・63 CSS規則・highlight.js11.9.0全トークンを69契約で照合。
全体235 files／2863 tests、関連96件、型・lint640 files・HTML監査exit 0・7図解析・pytest122件が成功。
264px目次・900pxモバイル開閉・本文の点／heroのマーカーなし・全列左寄せ・コード空白を保持。
チェックは原本どおり3・4・3・3項目を独立集計し、操作の行／関数100%、分岐89.87%。
Googleカテゴリのregistryから導線を導出し、日付はhero内へ表示。原本2形式は内容無変更保存。
配信HTMLと原本の各1242要素の意味的ツリーが一致。npm・ビルド未実行、依存・設定・ロックは無変更。
目視はユーザー担当（localhost:3000）。分離履歴とMarkdownとの差はdocs/PROGRESS.mdを参照。

Gemini 4 Argon `/google/argon-best-practices` を追加（2026-11-10）。
指定HTMLの51見出し・27段落・94リスト項目・16表118行・6コード例・7図・12チェック・42外部リンクをPure JSXへ転写。
原本固定の本文・構造・63 CSS規則・highlight.js11.9.0全トークンを照合し、HTML監査exit 0。
全体233 files／2794 tests、対象68契約・関連95件、型・lint634 files・7図解析・pytest122件が成功。
進捗テスト期待値1行はユーザー承認後に原本式へ訂正済み。本文・構造・CSS・図の固定期待値は無変更。
264px目次・900pxモバイル開閉・点と番号・表全列左寄せ・コード空白を保持。操作の行／関数100%、分岐89.87%。
Googleカテゴリのregistryから導線を導出し、日付はhero内へ表示。HTML／Markdownは内容無変更保存。
npm・ビルド未実行、依存・設定・ロックは無変更。目視はユーザー担当（localhost:3000）。履歴はdocs/PROGRESS.md。

GPT-6 Astra `/codex/astra-best-practices` を追加（2026-11-10）。
指定HTMLの81見出し、50段落、83リスト項目、24表177行、11コード例、12図、22チェックと40外部リンクをPure JSXへ転写。
原本固定の本文・構造・62 CSS規則・highlight.js11.9.0全トークンを68契約で照合。
全体Vitest **231 files／2725 tests**、関連95件、型・lint627 files、HTML監査exit 0、Mermaid12図解析、pytest122件が成功。
原本の264px目次と900pxモバイル開閉、本文の点と番号・heroのマーカーなし、全列左寄せとコード空白を保持。
8・7・7項目のリスト別進捗・全ID一意性・cleanupを検証。操作の行／関数100%、分岐89.87%。
registryのCodexカテゴリから導線を導出し、日付はヒーロー内へ表示。本文の情報基準日2026-11-05を保持。
HTML／Markdownは内容無変更・100%リネームで保存。後日更新されたMarkdownと図7件の差は混在させない。
npm・ビルド未実行、依存・設定・ロックは無変更。目視はユーザー担当（localhost:3000）。分離履歴はdocs/PROGRESS.md。

Claude Fable 5.1 `/claude/fable-5-1-best-practices` を追加（2026-11-09）。
指定HTMLの93見出し、48段落、56リスト項目、40表251行、12コード例、10図と18チェックをPure JSXへ転写。
本文・構造・60 CSS規則・highlight.js11.9.0全トークンを原本固定の67契約で照合する。
全体Vitest **229 files／2657 tests**、関連94件、型・lint621 files、HTML監査exit 0、Mermaid10図解析、pytest122件が成功。
原本の264px目次と900pxモバイル開閉、点・番号・入れ子、全列左寄せ、コード空白を保持。
チェック進捗の誤った一括集計契約はユーザー承認後に訂正し、原本の8・5・5項目のリスト別集計へ修正。
全ID一意性・各進捗の独立・cleanupを検証。操作の行／関数100%、分岐89.87%。
registryのClaudeカテゴリから全導線を導出し、日付はヒーロー内へ表示。本文の情報基準日2026-11-05を保持。
HTML／Markdownは内容無変更・100%リネームで保存。両形式は後日更新内容が異なるため混在させない。
npm・ビルド未実行、依存・設定・ロックは無変更。目視はユーザー担当（localhost:3000）。分離履歴はdocs/PROGRESS.md。

Grok Bot ガイド `/xai/grok-bot-guide` を追加（2026-11-05）。
指定HTMLの全77見出し（H1×1／H2×21／H3×55）、49段落、79リスト項目、30表205行、
10コード例、11図、12引用、11チェック項目、51外部リンク（30 URL）をPure JSXへ完全転写。
原本固定の本文・構造・全装飾クラス・78 CSS規則を62契約（ページ36／操作26）で照合。
全体Vitest **227 files／2588 tests**、関連89契約、型・lint（615 files／0 diagnostics）、
HTML原本監査exit 0、Mermaid10.9.8の11図解析、pytest122件が成功。
操作の行／関数100%、分岐94.8%。点・番号・入れ子・チェック装飾、表全列左寄せ、
コードの空白とhighlight.js11.11.1の全トークン、300px目次と960pxモバイル開閉を保持。
目次・実測バー・inert・Tab循環・フォーカス復帰・cleanupを検証し、共通クロームはページ内へ限定。
CSS Modulesの共通クラス／IDのハッシュ化を追加Redから防止し、日付をregistryからヒーローへ表示。
registryのxAIカテゴリからナビ・検索・RSS・関連ページを導出。本文の情報基準日2026-10-24を保持。
HTML／Markdownはarchive/html/xAI/／archive/md/xAI/へ内容無変更で保存（SHA-256一致）。
両形式には認証情報・検証メモ等の差があるため、指定HTMLを正本とし混在させない。
npm・ビルドは未実行。CSSキャッシュ退避後、通常devのlocalhost:3000でHTTP 200。
目視はユーザー担当。分離履歴・原本差分の詳細は `docs/PROGRESS.md` を参照。

OpenAI dots ガイド `/codex/dots-best-practices` を追加（2026-11-05）。
指定HTMLの全80見出し（H1×6／H2×22／H3×52）、60段落、78リスト項目、29表190行、
5コード例、12図、18 callout、17チェック項目、外部リンク50件（32 URL）をPure JSXへ完全転写。
原本から固定した本文・構造・80 CSS規則を62契約（ページ35／操作27）で照合。
全体Vitest **225 files／2525 tests**、関連88契約、型・lint（609 files／0 diagnostics）、
HTML原本監査exit 0、Mermaid 10.9.8の全12図解析、pytest122件が成功。
操作部分の行／関数100%、分岐94.8%。入れ子の点・番号、heroのマーカーなし、
チェック装飾、全列左寄せ、コード字下げとhighlight.js 11.11.1の全トークンを保持。
310px固定目次と900pxモバイル開閉を維持し、日本語アンカー・inert・Tab循環・フォーカス・cleanupを検証。
原本の高詳細度CSSに勝つアンカー余白と、開閉ボタンを覆わない実測バー下の配置を追加Redから修正。
registryのCodexカテゴリから全導線を導出し、日付をヒーローへ表示。本文の情報基準日2026-10-24を保持。
原本HTML／Markdownはarchive/html/OpenAI/／archive/md/OpenAI/へ100%リネームで保存（SHA-256一致）。
Markdown版は独立目次と図1件に差があるため、指定HTMLを正本とし混在させない。
npm・ビルドは未実行。CSSキャッシュ退避後、通常devのlocalhost:3000でHTTP 200を確認。
目視はユーザー担当。分離履歴は `docs/PROGRESS.md` を参照。

Claude Duet ガイド `/claude/duet-best-practices` を追加（2026-11-04開始、2026-11-05完了）。
指定HTMLの全84見出し（H1×1／H2×21／H3×58／H4×4）、63段落、50リスト項目、35表215行、
8コード例、13図、9 callout、19チェック項目、9 FAQ、26外部リンクをPure JSXへ完全転写。
原本由来の固定期待値で143 CSS規則、リストの点・番号・marker色、表の全列左寄せ、
コード字下げとhighlight.js 11.11.1の全トークン、目次・チェック保存・FAQ検索を照合する。
83契約（ページ40／操作43）と関連109契約、全体Vitest **223 files／2463 tests**、型・lint（603 files／0 diagnostics）、
HTML原本監査exit 0、Mermaid 10.9.8で全13図の解析、pytest 122件が成功。
操作部分の行／関数100%、分岐93.1%。300px固定目次と900pxモバイル開閉、
inert・Tab循環・フォーカス復帰、コピー成功／失敗／cleanup、保存拒否・リセットを検証。
共有ヘッダーの実測高さへ目次と進捗バーを補正し、registryの日付はヒーロー内へ表示。
registryのClaudeカテゴリから導線を導出。追加・確認日は着手日の2026-11-04、本文の情報基準日2026-10-25を保持。
HTML／Markdownはarchive/html/Anthropic/／archive/md/Anthropic/へ内容無変更で保存（SHA-256一致）。
Markdown版との構造・図6件・出典段落の差があるため指定HTMLを正本とし、両形式を混在させない。
npm・ビルドは未実行。CSSキャッシュは起動前に存在せず、通常devのlocalhost:3001でHTTP 200を確認。
目視はユーザー担当。分離履歴は `docs/PROGRESS.md` を参照。

2026-11-02: `/codex/models-best-practices` を追加。指定HTMLの全要素・80 CSS規則を固定期待値で照合。
50契約、全体221 files／2347 tests、型・lint（597 files／0 diagnostics）、原本監査exit 0、
8図の構文解析とpytest 122件が成功。コピー・目次・進捗処理の行／関数100%。
原本2形式は内容無変更で保存。npm・ビルドは未実行、目視はユーザー担当（localhost:3000）。
原本差分・分離履歴・再開手順は `docs/PROGRESS.md` を参照。

2026-11-02: Geminiガイドの重複余白を解消し、registryの最終確認日・公開日をヒーロー内へ移動。
対象43契約、全体219 files／2297 tests、型・lint、原本監査exit 0、HTTP 200が成功。目視はユーザー担当。

2026-11-02: 共通フォントのTurbopack解決エラーをローカルTTFと `next/font/local` で修正。
通常の `bun run dev` でGeminiガイドとホームがHTTP 200。Webpack切替不要。
全体219 files／2295 tests、型・lint（591 files／0 diagnostics）が成功。
フォント資産とOFLの出典・ハッシュは `web-next/public/fonts/latin/README.md`、履歴は `docs/PROGRESS.md` を参照。

2026-11-02: `/google/models-best-practices` をGoogleカテゴリへ追加。registryから全導線を導出。
原本照合41契約、全体218 files／2288 tests、型・lint（590 files／0 diagnostics）、
HTML監査exit 0、10図の構文解析、pytest 122件が成功。原本2形式は内容無変更で保存。
npm・ビルドは未実行。目視はユーザー担当。詳細と履歴は `CLAUDE.md` と `docs/PROGRESS.md` を参照。

## 必読（順序固定、作業開始前に 4 点すべてを読むこと）

1. [`CODEX.md`](CODEX.md) — 作業種別に対応する `.claude` スキル・ルールの必読表
2. [`CLAUDE.md`](CLAUDE.md) — リポジトリ全体の AI 編集ルール・アーキテクチャ・禁止事項
3. [`docs/PROGRESS.md`](docs/PROGRESS.md) — 最新の進捗状況・テスト実行・ネクストアクションと再開プロンプト（移行時の詳細は [`docs/archive/MIGRATION_PROGRESS.md`](docs/archive/MIGRATION_PROGRESS.md)）
4. [`docs/archive/NEXTJS_PHASE_A_F_PLAN.md`](docs/archive/NEXTJS_PHASE_A_F_PLAN.md) — Phase A–F の全体計画書（全完了済み）

Claude 最新モデルガイドの移行仕様・検証結果はCLAUDE.mdとdocs/PROGRESS.mdを参照。目視確認はlocalhost:3000。

@./CLAUDE.md
@docs/PROGRESS.md

推薦書籍 `/books/reliable-machine-learning` を追加（2026-10-15）。
指定HTMLの全1 H1・15 H2・36 H3・70段落・85リスト項目・10表64行・12 Mermaid図解・
7 callout（ベストプラクティス）・10チェック項目・15参考文献カード（15外部リンク）をPure JSXへ完全転写。
22ページ契約と4操作契約で原本照合し、HTML原本監査exit 0を確認。
原本の300px固定常駐目次、スクロール連動ハイライト、表の全列左寄せ、アンカー移動の見出しめり込み防止を保持。
全12箇所のMermaid図解に原本準拠のライトテーマ変数を反映し、classDef明色テキストの保護でコントラストを復元。
サイト全体の13pxベースと調和するようH1・見出し・目次・ベースフォント（15px）を上品に最適化。
チェックリスト10項目の進捗カウンター連動（0/10）およびクリック連動・取り消し線スタイルを修復。
共有クロームの補正（globals.css集約: ヘッダー・免責バナー不透明化、鮮度バー非表示、共通フッターの白背景・300pxオフセット）を適用。
HTML／Markdownはarchive/html/books/／archive/md/books/へ内容無変更で保存（SHA-256一致）。
全体Vitest **208 files / 2150 tests**、対象27契約、typecheck・lint（572 files / 0 diagnostics）が成功。
分離履歴: 移行 Red `908a6769` → Green `0170db70` → Refactor `927a9174`、改善 Red `b20dfcb1` → Green `d8a8b268`、チェックリスト修正 Red `cd400014` → Green `8adaec5b` → Refactor `5fe96d4b`。
npm・ビルドは未実行、目視確認はユーザー担当（ポート3000/3001）。

推薦書籍 `/books/langchain-in-your-pocket` を追加（2026-10-15）。
指定HTMLの全1 H1・19 H2・37 H3・55段落・8リスト項目・9表67行・18コード例・
12 Mermaid図解・16 callout・41外部リンクをPure JSXへ完全転写。
26ページ契約と4操作契約で原本照合し、HTML原本監査exit 0を確認。
原本の320px固定目次、スクロール連動ハイライト、表の全列左寄せ、コードの行構造化インデント、
アンカー移動の見出しめり込み防止を保持。
全18コードブロックに highlight.js 11.9.0（atom-one-dark）による静的トークン化を適用。
全12箇所のMermaid図解に原本準拠のダークテーマ変数（lineColor/borderColor: #3b5b8c 等）を反映。
共有クロームの補正（鮮度バーの右寄せとヒーロー背景色同期、共通フッターの288px !important オフセット）を適用。
HTML／Markdownはarchive/html/books/／archive/md/books/へ内容無変更で保存（SHA-256一致）。
全体Vitest **206 files / 2123 tests**、対象30契約、typecheck・lint（0 diagnostics）が成功。
分離履歴: 移行 Red `12ebd87c` → Green `a9f19779` → Refactor `5f681c9a`、改善 Red `1d3e8a51` → Green `37f72143` → Red `ec013559` → Green `4c860e6e`。
npm・ビルドは未実行、目視確認はユーザー担当（ポート3001）。

推薦書籍 `/books/knowledge-graphs-fundamentals-techniques` を追加（2026-10-15）。
指定HTMLの全22 H2・121 H3・190段落・32リスト／129項目・40表／195行・9コード例・
16 Mermaid図解・44 callout・本文28外部リンクをPure JSXへ完全転写。80 CSS規則と本文を
原本由来の固定期待値で照合し、30ページ契約と14操作契約で移行漏れを検知する。
原本の320px固定目次、980px以下の通常フロー、用語集2列／1列、リストの点・番号・入れ子を保持。
表の全列左寄せ、コードの改行・インデント、見出しのスクロール余白と目次リンクのCSSカスケードを検証。
Python／SQLの構文色は原本のhighlight.js 11.9.0で生成した全トークンと完全一致し、
三重引用符の複数行文字列も保持する。Turtle／SPARQL／textは原本どおりプレーン表示。
共有クロームのページ限定補正はglobals.cssへ集約し、registryからナビ・検索・RSSを導出する。
HTML／Markdownはarchive/html/books/／archive/md/books/へ内容無変更で保存（SHA-256一致）。
HTMLを正本とし、本文の基準日2026年9月21日を維持。Markdownはラベル表記などに差があるため混在させない。
原本監査exit 0、全16図はMermaid 10.9.8で解析成功。全体Vitest **203 files / 2085 tests**、
対象44契約、typecheck・lint（560 files／0 diagnostics）が成功。操作処理の行・関数・分岐は100%。
計測時だけ既存の一時ローダーでキャッシュ済みjs-tokens 10を解決し、依存・設定・ロックは変更しない。
npm・ビルド・スクレイパー検証・ブラウザ自動確認は未実行。CSSキャッシュを退避してdevを3001番で再起動し、
新規ルートのHTTP 200を確認。目視はユーザー担当。

2026-10-15 に同ガイドの19.2／19.3をブラッシュアップ。既存8問・8解答は保持し、
問題カードの学習目標、解答ごとのネイティブ開閉、全8件の具体例・解説・注意点・復習リンクを追加。
原本の固定期待値は変更せず、補足の内容と開閉・番号・フォーカス表示を8契約で追加検証する。
対象52契約、HTML原本監査exit 0、全体Vitest **204 files / 2093 tests**、typecheck・
lint（562 files／0 diagnostics）が成功。npm・ビルドは未実行、目視はユーザー担当（ポート3001）。

2026-10-15 のKnowledge Graphs and LLMs in Action保守で、サイドバーのCSS詳細度競合とスクロール追従の取りこぼしを修正。
原本の固定期待値を変えず9契約を追加し、対象53契約・全体Vitest **201 files／2039 tests**、
typecheck・lint（553 files／0 diagnostics）・原本監査exit 0が成功。npm・ビルドは未実行。
目視確認はユーザー担当（ポート3002）。原因と分離履歴は `docs/PROGRESS.md` を参照。

2026-10-15 に `/books/knowledge-graphs-and-llms-in-action` を推薦書籍へ追加。
指定HTMLの95見出し・53リスト・31表・14コード例・18図解を含む本文とCSSを固定期待値で照合する。
31ページ契約と13操作契約を追加し、HTML監査exit 0、全体Vitest **201 files／2030 tests**、
typecheck・lint（553 files／0 diagnostics）が成功。原本2形式は内容無変更で保存。
原本の暗色テーマ、320px固定目次、960px以下の通常フロー目次、リストの点・番号を保持する。
監査形式対応は独立したRed／Greenコミット。開始前からある監査2ファイルの差分は未コミットで保持。
目視確認はユーザー担当（ポート3002）。npm・ビルドは未実行。履歴は `docs/PROGRESS.md` を参照。

2026-10-14 に `/books/hands-on-large-language-models` を推薦書籍へ追加。指定HTMLの本文・構造・
27図解・7表64行・17チェック項目・24参考文献カード（24リンク）を固定期待値で照合する。
22契約と12操作契約を追加し、HTML監査exit 0、全体Vitest **197 files／1970 tests**、
typecheck・lint（545 files／0 diagnostics）が成功。原本2形式は内容無変更で保存。
書籍情報カード（O'Reilly公式リンク、著者Jay Alammar & Maarten Grootendorst）、Hero kicker、
メタ情報タグ4件、全27箇所の Mermaid 図解に淡色パレット（theme='base'）を適用。
ヒーローセクション内に日付を黒文字で統合し、グローバル黒帯鮮度バー非表示でディスクレイマー下の余白を解消。
関連ページフッターの重なり解消（340pxオフセット、900px以下全幅）も完了。
表の全列左寄せ、アンカー移動の見出しめり込み防止を徹底。
registryの追加日は2026-10-14。npm・ビルドは未実行、目視確認はユーザー担当。

2026-10-14 に `/rag/enterprise-guide` をモデル・データへ追加。指定HTMLの本文・構造・
6図解・4コードブロック・11表67行・18外部リンク（15参考ソースカード含む）を固定期待値で照合する。
19契約を追加し、HTML監査exit 0、全体Vitest **195 files／1936 tests**、
typecheck・lint（539 files／0 diagnostics）が成功。原本HTMLは移行完了後に `archive/html/rag/` へ退避。
背景色（#eef1f4）の統一、グローバル黒帯鮮度バー非表示でディスクレイマー下の余白を解消。
関連ページフッターの重なり解消（308pxオフセット）、全6箇所の Mermaid 図解に淡色パレット（theme='base'）を適用。
表の全列左寄せ、コードブロックのインデント、アンカー移動の見出しめり込み防止を徹底。
registryの追加日は2026-10-14。npm・ビルドは未実行、目視確認はユーザー担当。

2026-10-14 に `/books/adversarial-robustness` を推薦書籍へ追加。指定HTMLの本文・構造・
12図解・1数式・7表66行・22参考文献カード（23リンク）を固定期待値で照合する。
20契約を追加し、HTML監査exit 0、全体Vitest **194 files／1917 tests**、
typecheck・lint（535 files／0 diagnostics）が成功。原本2形式は内容無変更で保存。
書籍情報カード（Plum callout、Elsevier公式リンク）、Hero kicker（AI Security 初学者ガイド）、
メタ情報タグ4件、全12箇所の Mermaid 図解に淡色パレット（theme='base'）を適用。
ヒーローセクション内に日付を黒文字で統合し、グローバル黒帯鮮度バー非表示でディスクレイマー下の余白を解消。
関連ページフッターの重なり解消とメインコンテンツ背景色（#f6f1e3）およびカード配色（#fffdf7）への完全同期も完了。
表の全列左寄せ、コードブロックのインデント、アンカー移動の見出しめり込み防止を徹底。
registryの追加日は2026-10-14。npm・ビルドは未実行、目視確認はユーザー担当。

2026-10-14 に `/books/llm-engineers-handbook` を推薦書籍へ追加。指定HTMLの本文・構造・
8図解・2コード例・55表行・15参考文献リンクを固定期待値で照合する。
21契約を追加し、HTML監査exit 0、全体Vitest **193 files／1897 tests**、
typecheck・lint（531 files／0 diagnostics）が成功。原本2形式は内容無変更で保存。
ヒーローセクション内に日付を黒文字で統合し、グローバル黒帯鮮度バー非表示でディスクレイマー下の余白を解消。
関連ページフッターの重なり解消とMermaid baseテーマ適用も完了。
表の全列左寄せ、コードブロックのインデント、アンカー移動の見出しめり込み防止を徹底。
registryの追加日は2026-10-14。npm・ビルドは未実行、目視確認はユーザー担当。

2026-10-11 に `/books/generative-ai-with-langchain` を推薦書籍へ追加。指定HTMLの本文・構造・
76 CSS規則・12コード例・8図解・22参考文献カードを固定期待値で照合する。
32ページ契約と16操作契約を追加し、HTML監査exit 0、全体Vitest **192 files／1876 tests**、
整理後の48契約・typecheck・lint（527 files／0 diagnostics）が成功。原本2形式は内容無変更で保存。
900px以下の通常フロー目次、暗色ネイティブスクロールバー、見出し／リストの既定余白を保持。
日付バーの背景と関連ページの重なり補正は本ページ限定。図解の代替説明はSVG成功時のみ隠す。
本文の情報基準日2026-09-23を維持し、依存・設定ファイルは変更しない。
npm・ビルド・スクレイパー・ブラウザ自動確認は未実行。CSSキャッシュ更新とdev再起動後の目視はユーザー担当。

2026-10-11 に `/books/generative-ai-on-aws` を推薦書籍へ追加。指定HTMLから本文・構造・
109 CSS規則・9図解・13チェック項目・23参考文献カードを固定期待値で照合する。
28ページ契約と15操作契約を追加し、HTML監査exit 0、共通クローム修正後のVitest **189 files／1828 tests**、
typecheck・lint（519 files／0 diagnostics）が成功。原本2形式は内容無変更で退避済み。
npm・ビルドは未実行、スクレイパー検証はユーザー指定で対象外。目視はユーザー担当。

同ページのスクロールバーは共通のダーク設定をページ限定の `color-scheme: light` で補正する。
共通日付バーとbodyは本文の紙色へ統一。共通関連ページは固定サイドバー幅300pxを避け、
980px以下では全幅に戻す。4件のCSS回帰契約を追加し、共通部品と原本オラクルは変更しない。

2026-10-04 に `/books/effective-ml-teams` を推薦書籍へ追加。原本の本文・CSS・11図解・12チェック項目を
固定期待値で照合し、registry から全導線を導出する。44契約と原本監査exit 0、
Vitest 185 files／1779 tests、typecheck・lint・pytest 104件が成功。復旧履歴と目視の再開手順は
`docs/PROGRESS.md` を参照。npm・ビルドは未実行、目視確認はユーザー担当。

2026-10-03 に `/books/ai-powered-developer` を推薦書籍へ追加。本文・CSS・図解・チェックリストを
原本照合し、registry から全導線を自動導出する。移行原本の保存先・検証証跡・次の作業は
`CLAUDE.md` と `docs/PROGRESS.md` を参照。今回のビルドは未実行、目視確認はユーザー担当。

## 絶対に守るべきルール（CLAUDE.md と docs/PROGRESS.md のサマリ）

- **R1（Biome scope）**: `bun run lint:fix` / `bunx biome check --write`（パス引数なし）は **禁止**。必ずファイル単位でパス指定
- **R2（100% 完全移植 & スタイリング防犯原則）**: HTML/Markdown からの移植・更新では **要約・省略・縮約・代表抽出を一切禁止（絶対ルール）**。全要素の JSX 転写に加え、①表の全列左寄せ（`:global(th/td)` で `text-align: left !important`）、②コードブロックの明示的先頭インデント（`{"    "}` 形式）、③カードグリッド・ブレットリストの完全再現、④アンカー移動の見出しめり込み防止（`scroll-margin-top: calc(var(--header-height, 60px) + 80px)`）を徹底すること。
- **R3（スキル優先）**: 新規ガイドページ移行・既存ページ保守を始める前に
  [`.gemini/skills/nextjs-page-migration/SKILL.md`](.gemini/skills/nextjs-page-migration/SKILL.md) を必ず読む
  （`.claude/skills/` へのシンボリックリンクであり内容は同一）
- **R4（原本照合監査の必須化）**: ガイドページの移植・保守では、Green コミット前に監査スクリプトを実行し
  **終了コード 0 を確認する**こと。目視照合だけで完了扱いにしてはならない。

  ```bash
  bun .gemini/skills/nextjs-page-migration/scripts/audit_source_parity.mjs \
    archive/{html|md}/<ベンダー>/<原本>.{html|md|markdown} web-next/app/<provider>/<slug>/page.tsx
  echo "exit=$?"   # 0 以外は移行漏れ → コミット禁止
  ```

  運用手順と偽陽性の分類は
  [`.gemini/skills/nextjs-page-migration/references/source-parity-audit.md`](.gemini/skills/nextjs-page-migration/references/source-parity-audit.md) を参照。
- **R5（テスト強度の下限）**: 契約テストは件数のみ・存在のみ・部分一致のみの検証を禁止し、
  見出しは `toEqual([...EXPECTED_H2])` の順序込み完全一致で検証する
  （詳細は [`.gemini/rules/tdd-mandatory-cycle.md`](.gemini/rules/tdd-mandatory-cycle.md)）
- **R6（Noto Sans JP の自前ホスト）**: 本文フォントを `next/font/google` へ戻さない。`next/font` は
  `@font-face` を全件ビルド時に取得するため、Noto Sans JP の 496 件が Netlify ビルドを落とす。
  woff2 と `@font-face` CSS は `web-next/public/fonts/` に vendor 済み（生成は
  `cd web-next && bun scripts/vendor-noto-sans-jp.ts`。詳細は CLAUDE.md の設計判断を参照）
- **legacy/ 配下の編集禁止**（移行完了・凍結済み）
- **元のHTML/Markdownオリジナルファイルの完全削除は厳禁**：移行元のファイルは絶対に削除してはならず、必ず `archive/` ディレクトリ配下に移動（`git mv` または `mv`）して退避保存すること
- **ファイル全体の書き直し禁止**（明示指示がない限り）
- **依存関係のアップグレード禁止**
- **設定ファイル（next.config.ts / tsconfig.json / biome.json 等）の勝手な変更禁止**
- **PII等（個人情報やローカル固有 of 絶対パス）のコミット禁止**：コミット前に `git diff --cached` や新規追加ファイルに `file:///Users/` やローカルユーザー名などの情報が含まれていないことを確認

## 検証コマンド

```bash
(cd web-next && NODE_OPTIONS=--no-experimental-webstorage bun run test -- --maxWorkers=1 --testTimeout=30000) # 246 files / 3245 tests pass（2026-12-28 実測）
(cd web-next && bun run typecheck)   # OK（2026-12-28 実測）
(cd web-next && bun run build)       # コミット前に必須（Antigravityサンドボックスを除く）。最後の成功は2026-11-14（115静的ページ生成）。2026-11-15の初回・再試行はTurbopackのローカルポート権限制限で失敗
(cd web-next && bun run lint)        # OK（674 files / 0 diagnostics。2026-12-28 実測）
(cd scraper && uv run pytest)        # 323件＋39 subtests成功（2026-12-28 実測）
```

## 次セッション再開プロンプト

docs/PROGRESS.md §「次回セッションでの再開・実行依頼プロンプト」
を参照。そのプロンプトをコピーすれば任意の Agent で作業再開可能。
