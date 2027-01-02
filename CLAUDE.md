# CLAUDE.md

Updated 2026-12-29

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## プロジェクト概要

AIモデルの時間別コスト計算機 + AI ツール導入ガイド群。Python スクレイパーが各社料金ページから価格を自動取得し `pricing.json` を生成、**Next.js 16 App Router（SSG / `output: 'export'`）** がそれを読み込んで Netlify CDN へ配信する。Phase 1–14 でコスト計算機ページが Next.js 化済み。18 枚のガイドページ（旧 `legacy/` 配下）は Phase A–F で **全移行完了**（計画書は [`docs/archive/NEXTJS_PHASE_A_F_PLAN.md`](docs/archive/NEXTJS_PHASE_A_F_PLAN.md) に保存）。さらに追加移行ページとして `/claude/managed-agents` や `/code-review/coderabbit-guide` 等を設置。

## アーキテクチャ

グローバルナビを更新（2026-12-20）。Providers ▸ Google 21 件・Claude 15 件の縦 1 列フライアウトが画面外へはみ出していたため、Providers をメガメニューに変更した。左にカテゴリのレール、右に縦スクロールできる多列グリッドを置き、表示は開いたカテゴリ（クリック／キーボード操作） > ホバー > 既定（現在地のカテゴリ、無ければ先頭）の順で決まる（現在の優先順位と DOM は「重要な設計判断」を参照）。フラットなドロップダウンとモバイルメニューは画面の高さで打ち切ってスクロールさせ、パネルは不透明に近い背景にした。ヘッダーのハンバーガー切替は 1200px へ引き上げた。DOM 構造・nav-links・registry は変更していない。全体 Vitest 246 files／3,229 tests・型検査・対象 Biome が成功。npm・ビルドは未実行で、目視確認はユーザー担当。詳細は `docs/PROGRESS.md` を参照。

Gemini 4 Hydrogen `/google/hydrogen-guide` を追加（2026-12-20）。指定HTMLの全 21 見出し・12 段落・6 リスト（31 項目）・12 表 81 行・3 コード例（highlight.js 11.9.0 全 133 トークン）・6 Mermaid 図解・callout 3 件（`.note`×1 / `.warn`×2）・11 目次リンク・25 外部リンク・42 CSS 規則を Pure JSX と CSS Modules へ完全転写。原本固定の 40 契約（ページ 31／操作 9）、全体 Vitest 245 files／3,204 tests、型検査・対象 Biome 8 files・HTML 原本監査 exit 0・6 図構文解析が成功。`TocObserver` は行／関数／文 100%、分岐 90.32%。270px 固定目次・900px 通常フロー目次・点と番号・入れ子・全列左寄せ・コード空白を保持。registry の Google カテゴリ（109 ルート／109 エントリ）へ登録し、追加・確認日は 2026-12-20、本文の情報基準日 2026-12-03 を維持。HTML／Markdown 原本は `archive/html/Google/`・`archive/md/Google/` へ内容無変更保存。npm・ビルド未実行、目視確認はユーザー担当（`localhost:3000/google/hydrogen-guide`）。詳細は `docs/PROGRESS.md` を参照。

Gemini 4 Carbon `/google/carbon-guide` を追加（2026-12-20）。指定HTMLの全 68 見出し・46 段落（本文 37 + `.diagram-fallback` 9）・10 リスト（37 項目）・25 表 192 行・7 コード例（highlight.js 11.9.0 全 149 トークン）・9 Mermaid 図解・8 `blockquote`・17 目次リンク・192 出典リンク・32 外部リンク・60 CSS 規則を Pure JSX と CSS Modules へ完全転写。原本固定の 52 契約（ページ 32／操作 20）、全体 Vitest 243 files／3,164 tests、型検査・対象 Biome 8 files・HTML 原本監査 exit 0・9 図構文解析が成功。`TocObserver` は行／関数 100%、分岐 93.33%。registry の Google カテゴリ（108 ルート／108 エントリ）へ登録し、追加・確認日は 2026-12-20、本文の調査基準日 2026-12-06 を維持。HTML／Markdown 原本は `archive/html/Google/`・`archive/md/Google/` へ内容無変更保存。npm・ビルド未実行、目視確認はユーザー担当（`localhost:3000/google/carbon-guide`）。詳細は `docs/PROGRESS.md` を参照。

2026-11-19追加レビュー22件: 原本監査はカード走査で読取・描画が全反復で実行される場合だけ認定し（添字条件・反復固有のcontinue・メンバー参照や関数内で書き換わるガードは未解決、全カード共通の条件と実在要素のnullガードは維持）、同期classicの読取は非asyncモジュールの書き込みより先と扱う。型付きセレクターの引用符一致、直接問い合わせのカード解析後、`obj.if(`の非制御頭、script種別の書き込みを追加。終了コード1の2原因を文書化。Moonshotの標準input先読みはタグ全体を読み飛ばす。共有目次はresize時に現在の目次リンクへフォーカスを移す。Fable 5.2は図2・8・9、疎通確認、drop_block、batch／fastのキャッシュ単価（Global API）、目次アイコンを修正（原本・JSX・契約を同期）。Robotics・Carbon・Hydrogenを訂正。監査151件・Fable以外の61原本の監査結果不変・全体241 files／3098 tests・pytest159件＋39 subtestsが成功。詳細はdocs/PROGRESS.mdを参照。

2026-11-19レビュー27件: 原本監査はquerySelectorAllの初期化より後に解析されるカードを添字走査で認定せず、JavaScript MIME typeを全て扱い、選択scriptを変え得る編集・render引数のスプレッドを未解決とし、CLIで未解決解析を欠落と区別。Moonshotはcached探索の指数的後戻りを解消。Fable 5.2はmax_tokensで履歴へ追加せず、browser失敗を別追跡、拒否を既定、sweepはend_turnのみ合格、キャッシュnullを0（原本・JSX・契約・トークンを同期）。共有目次はデスクトップ化時にメニューのフォーカスを目次へ移す。Next.jsの差し戻しは依存変更のため確認待ち。監査144件・原本62件の監査結果不変・全体240 files／3088 tests・pytest156件＋39 subtestsが成功。詳細はdocs/PROGRESS.mdを参照。

2026-11-18再追加レビュー15件: 原本監査はpayloadを読むscript自体の位置で読取時点を判定し、エスケープ識別子を未解決とし、template内の要素を文書セレクターに数えない。Moonshotはcache-hit inputを後戻りで分割しない。Fable 5.2のagent_loopは(toolset_name, name)で振り分ける（原本・JSX・契約・トークンを同期）。Carbon・Hydrogen・Decisions・Roboticsの手順とコード例を訂正。bun auditは確認待ち。監査135件・原本66件の監査結果不変・全体240 files／3082 tests・pytest152件＋39 subtestsが成功。詳細はdocs/PROGRESS.mdを参照。

2026-11-18追加レビュー16件: 原本監査はtemplate内のscriptをrenderer対象から除外し、classic scriptがpayloadより前で読む場合は未解決とする。Moonshotは価格なしのcachedが標準inputを飲み込まない。Fable 5.2のagent_loopはtoolset_nameを返し、失敗後の後続computer操作を実行しない（原本・JSX・契約・トークンを同期）。Carbon・Hydrogen・Decisions・Roboticsのコード例と手順を訂正。bun auditのpicomatchは依存変更のため確認待ち。監査132件・原本66件の監査結果不変・全体240 files／3081 tests・pytest150件＋39 subtestsが成功。詳細はdocs/PROGRESS.mdを参照。

2026-11-18レビュー15件: 原本監査はラベル等の`:`直後の`{`を不確実なスラッシュ文脈とし、正規dedentはhelper外のisFinite／Infinity出現で未解決、祖先preは実タグのみで数える。Fable 5.2はツール結果をdeepcopyして保存（原本・JSX・契約を同期）。Carbonはrequires_action・store=Falseのストリーム復旧・hop別usage、Hydrogenは自動継続の統合結果と誠実性94%、Decisionsはメッセージのスナップショット、Roboticsは座標系・上限時の履歴・ターンゲートを訂正。S26契約は原本固定の設計のためスキップ。bun auditのpicomatchは依存変更のため確認待ち。監査130件・62原本の監査結果不変・全体240 files／3080 tests・pytest150件＋39 subtestsが成功。詳細はdocs/PROGRESS.mdを参照。

2026-11-17レビュー14件: 原本監査はカードループ本体での添字書き込みを未解決とし、dedent比較でASIに影響する改行（return等の直後、++／--の直前）を保持する。Moonshotはbatch／cached outputを区切り幅・インラインタグによらず読み飛ばす。Robotics 2.5は関数呼び出し単位の上限・拒否／失敗後の停止・画像パートでの観測返却、Carbonは非ストリーミング32,768分岐とCONTINUATION継続、HydrogenはSTOP限定、Decisionsはtypes.Contentでのブロックへ訂正。READMEにjqを追加。監査119件・62原本の監査結果不変・pytest150件＋39 subtestsが成功。web-nextは無変更。詳細はdocs/PROGRESS.mdを参照。

2026-11-16レビュー14件: 原本監査はスラッシュ分類が不確実でrendererが隠れうるスコープを未解決として保持し、別名は初期化子が実行される位置で解決する。入れ子のlet／constはシャドーイング扱い。Moonshotはcached入力ラベル内のインラインHTMLを読み飛ばし、標準outputをbatch等の別フィールドから拾わない。Robotics 2.5・Decisions・Carbonのコード例と手順を訂正し、Carbonのprefix_mismatch_behaviorは公式記載ありとしてスキップ。監査113件・62原本の監査結果不変・pytest145件＋39 subtestsが成功。web-nextは無変更。詳細はdocs/PROGRESS.mdを参照。

2026-11-16レビュー7件: 原本監査はsrcの分割代入・for-of/in先頭・入れ子ブロックの再宣言を書き込みとして扱い、遅延実行のrenderに備えてsrc・別名・script textContentへの書き込みをスコープ全体で検出する。dedentは唯一の正規helperへ束縛される場合だけ認定。Moonshotのcached input探索もoutputを越えない。Carbonはツール呼び出しごとに承認ゲートを通す。Fable 5.2はunmount後のchangeを明示的に送り、目次をroleで取得。監査111件・62原本の監査結果不変・pytest143件＋39 subtests・全体240 files／3077 tests・型・Biome657 filesが成功。詳細はdocs/PROGRESS.mdを参照。

2026-11-15追加レビュー3件: 原本監査はdocument.querySelectorの一意性を文書全体の要素で確認し、先行する非カードの一致を見逃さない。scriptのtextContentへの代入・複合代入・別名／クエリー経由の書き込みは、古いpayloadを認定せず未解決とする。Carbon料金表はCyber Permissiveの11月単価$4／$20を通常の導入単価から分離。監査109件・HTML原本監査exit 0・Markdown lintと既存料金の維持を確認。詳細はdocs/PROGRESS.mdを参照。

2026-11-15初期化順序等の追加レビュー5件: 原本監査はsrcとCLASSDEFSで初期化実行順序の証明を共有し、条件付き初期化・初期化前の呼び出しを未解決とする。実行時のscript選択は子カードを含む子孫順で照合し、payload所有は最寄りカードへ限定。Carbonのhigh採用前に品質を検証し、Moonshotのcached input金額を途中まで読み飛ばすバックトラックを防止。現在地と再開プロンプトの実装checkpointを4a02de85へ同期。監査107件・pytest141件＋39 subtests・HTML原本監査exit 0・24図解析が成功。詳細はdocs/PROGRESS.mdを参照。

2026-11-15追加レビュー5件: 原本監査はsrcの引数遮蔽・未定義・未知の初期化を拒否し、可視の宣言とカードpayloadの対応を確認する。接尾辞なしでも検証済みtextContent初期化を認定。Moonshotはcached inputを除外して標準入力単価を選び、Fableのpause_turnは次のAPI呼び出し前にcheckpointへ履歴を保存。PDFのインライン上限50 MBとFiles APIへの案内を訂正。全体240 files／3077 tests・監査105件・Fable77件・pytest140件＋39 subtests・型・Biome・HTML原本監査が成功。詳細はdocs/PROGRESS.mdを参照。

2026-11-15レビュー4件: コメントのみのcodeは現行監査で既に拒否されるためロジック変更をスキップし、回帰1テストを追加。監査104件・HTML監査exit 0。ビルド要約を最後の成功11月14日／11月15日の失敗と再試行失敗へ同期。Decisionsはrefundを常に人間レビューへ送り、非返金の閾値を保持。有料枠の規約・共有設定による改善利用の条件差を追記。詳細はdocs/PROGRESS.mdを参照。

2026-11-15追加レビュー7件: 原本監査はrenderのリテラル図ソースをカード本文と照合し、接尾辞あり／なしの呼び出しをカードへ対応付けられない場合は未解決とする。テンプレート補間の実行コードを発見対象に残し、未解決スコープを除外しない。Carbonの移行パラメータ、HydrogenのSTOP限定履歴保存と全model_output本文集約、Decisionsの質問込み262,144トークン上限を訂正。監査103件・HTML原本監査exit 0・ガイド例モック・24図解析が成功。詳細はdocs/PROGRESS.mdを参照。

2026-11-15レビュー12件: 原本監査はobject式後の除算と文ブロック後の正規表現を区別し、分類不明のslashとrender前のsrc再代入を未解決とする。Carbon／Decisionsは承認・リスク判定を実行前へ移動。Hydrogenはコード入力とMAX_TOKENS時の履歴不変を追加。Moonshotは兄弟ddの価格を取得し、Fableはpause_turnで応答履歴をそのまま再送する。全体240 files／3076 tests・監査100件・Fable76件・pytest139件＋39 subtests・型・Biome・HTML監査が成功。ビルドはTurbopackのローカルポート制限で失敗。詳細はdocs/PROGRESS.mdを参照。

2026-11-15追加レビュー4件: 原本監査はCLASSDEFSの初期化とrendererへ至る呼び出し順を確認し、別名経由の図ソースは確定できなければ未解決とする。textarea等のraw-text／RCDATA内のscript・カード様文字列は不透明に保ち、実payloadを保持。Hydrogenは一時履歴で生成を要求し、成功時だけ署名付き応答と入力を保存する。監査100件・FableのHTML原本監査exit 0・失敗／再試行モックが成功。詳細はdocs/PROGRESS.mdを参照。

2026-11-15レビュー4件: 原本監査は図ソースのテンプレート補間を未解決として停止し、空codeの閉じタグ区切り前の空白も認識する。Hydrogenの履歴例はツールなしのテキスト専用と明記。Fableの費用例は集計キャッシュ書込のTTL未帰属分を非負に丸めて5分単価で加算し、原本・JSX・契約を同期。全体240 files／3075 tests・監査97件・Fable対象75件・型・lint657 files・HTML原本監査exit 0が成功。詳細はdocs/PROGRESS.mdを参照。

2026-11-15レビュー11件: 原本監査は独立scriptの文境界・render第2引数・括弧付きCLASSDEFS・HTMLタグの大小文字を扱う。Carbonは承認制御を試験運用の前へ移し、参照ラベルを保持した区切り修正でMarkdown lintを解消。Hydrogenはツール宣言をconfig経由へ訂正。Fableはstrictの入力検証とJSON応答を区別し、autoで未呼び出しの場合の扱いを原本・JSX・契約へ同期。当該レビュー時点では2026-11-14の115静的ページ成功後は未ビルドだった。後続の11月15日レビュー12件で失敗と再試行失敗を記録。全体240 files／3075 tests・監査95件・型・lint657 files・HTML原本監査exit 0が成功。検証結果はdocs/PROGRESS.mdを参照。

2026-11-15レビュー8件: 原本監査の境界走査は他タグの引用属性とコメントを丸ごと消費し、同名タグの深さだけを更新。CLASSDEFSは宣言がrenderを囲む範囲にあるか確認し、引数・catch・その他の曖昧な参照は未解決として停止。Carbonは認証コードを入力へ追加し、署名／履歴・暗黙キャッシュの移行項目とツール入力トークン課金を訂正。Hydrogenはxhighの品質判定とMAX_TOKENSの拒否を追加。監査91件・HTML原本監査exit 0・コード例のモック・19図解析・Hydrogen等のMarkdown lintが成功。Carbonの既存参照ラベルlint47件は不変。アプリと依存・設定は無変更。詳細はdocs/PROGRESS.mdを参照。

2026-11-14追加レビュー7件: 原本監査は一致ラッパー内の子カードを走査し、最も近い所有カードへpayloadを対応付ける。CLASSDEFSの16進・Unicodeエスケープを復号し、不正・未対応は未解決として停止。Hydrogenは提供条件・検索課金単位・prefix変更時のDROPを訂正。最新ユーザー指示によりHomeの両日付を価格更新日2026-11-13へ同期し、月次一覧も同日に合わせる。全体240 files／3075 tests・監査89件・型・lint657 files・Markdown lint・HTML原本監査exit 0が成功。バックエンド最新実測は138件＋39 subtests。ビルド・実API呼び出しは未実行。詳細はdocs/PROGRESS.mdを参照。

2026-11-14レビュー11コメント: 監査は未確定renderer対応とCLASSDEFS再代入を未解決として停止し、引用属性内の偽codeを除外。Hydrogenは非対応パラメータ・prefill除去・思考込みの出力見積り・会話別履歴へ訂正。月次Home確認日をregistryへ同期。Moonshotは定義リストの境界を保持。Fableは通常のツール例外を対応するエラー結果へ変換し、全結果バッチを保存して再開する。検証結果はdocs/PROGRESS.mdを参照。

2026-11-14レビュー4件: 原本監査は未解決のCLASSDEFSを空文字と区別し、unresolvedMermaidSourcesとして完了判定を停止。コードのマスクは正規表現を認識して後続宣言の位置を保持。HydrogenはContributor Tierの改善利用と有料サービスの監視用保持を明記。Fableのagent_loopはツール結果バッチを次のAPI呼び出し前にcheckpointへ保存し、API失敗後も再開できる。ターン上限時の保存は維持。全体240 files／3074 tests・Fable対象74件・監査84件・型・lint657 files・HTML原本監査exit 0・管理文書等のMarkdown lintが成功。保存Markdownの既存lint34件は不変。ビルド・実API呼び出しは未実行。詳細はdocs/PROGRESS.mdを参照。

2026-11-14追加レビュー5件: 原本監査はカード開始タグの引用属性を保持し、moduleごとのCLASSDEFSを静的カードセレクターで対応付ける。Hydrogenは必須機能を先に判定し、Long Decodeのフォアグラウンド／ステートレス／GenerateContent継続も案内。Fableのagent_loopは上限例外前に呼び出し元のcheckpointへツール結果込みの履歴を保存し、同じ辞書で再開できる。原本・JSX・対象コード契約を同期。全体240 files／3073 tests・対象73件・監査82件・型・lint657 files・HTML原本監査exit 0が成功。保存Markdownの既存lint34件は不変。ビルド・実API呼び出しは未実行。詳細はdocs/PROGRESS.mdを参照。

2026-11-14レビュー8件: 原本監査はrender呼び出しの括弧内だけでCLASSDEFSを判定し、通常タグの引用属性内のscript様文字列を除外。Moonshotはoutputラベル以降の価格を入力単価に流用しない。Homeの公開日を2026-10-24へ復元し、確認日のみ2026-11-14へ更新。Hydrogen原稿は完了状態の確認・output_text・共有コンテキスト・継続入力課金を訂正。全体240 files／3072 tests・監査80件・pytest137件＋39 subtests・型・lint657 files・Markdown lint・HTML原本監査exit 0が成功。ビルドと実API呼び出しは未実行。詳細はdocs/PROGRESS.mdを参照。

2026-11-14追加レビュー: 原本監査は文字列とコメントを隠したコードでrender呼び出しとCLASSDEFS宣言を検出し、リテラル抽出用の表現を分離。カードで表示済みのscriptを消費してdata-codeの二重処理を防止。Fable 5.2の著者・独立評価22行は空の内容セルを取得状況の前へ移動し、原文・URL・リンク属性を保持。webのDocker devステージだけにテスト用python3を追加。全体240 files／3071 tests・監査76件・対象72件・HTML原本監査exit 0・typecheck・lint657 filesが成功。Dockerデーモン停止中のためイメージのビルド検証は未実施。

2026-11-14追加レビュー: 原本監査の図挿入でドル記号を保持し、Moonshotの単一レコード内の入出力価格を取得するよう修正。Fable 5.2の費用例をTTL別課金・未定義キャッシュ単価の拒否へ修正し、agent_loopのキャッシュ明示設定と安全なPostToolUse引数渡しをHTML／Markdown・JSX・契約へ同期。全体240 files／3070 tests・対象71件・監査74件・pytest136件＋39 subtests・型・lint657 files・HTML原本監査exit 0・ビルド115静的ページ生成が成功。保存Markdownの既存lint指摘34件は対象外として保持。

2026-11-14: 原本監査のCLASSDEFS判定をコメント除去済みの実行用scriptへ限定し、カード内ではdata-for属性のない最初のtext/plain payloadを選択するよう修正。追加2件のRed確認後、監査73テストとFable 5.2のHTML原本監査exit 0が成功。アプリ・依存・設定は無変更。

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

価格データ更新（2026-12-19）: 公式の料金・非推奨ページで確認した変更だけを反映。Gemini Helium／4 Neon・GPT-6.3／6.2 Astra・6.2 Sol・6.1 Terra・GLM-5.4・Muse Ember 1.1／1.0を追加（API 107件／ツール34件）。
Carbon／Argonは$4/$20、GPT-5.6 Solを$5/$30へ訂正。Argon・2.5 Pro・2.5 Flash・Omni 1.1は後継へルーティング、提供終了・終了予定はtag-legと終了日で表示。
Homeの公開日・確認日を2026-12-19へ。AWSはライブ取得成功、Google・Meta・MicrosoftはChromium有無にかかわらずライブ抽出無効のハードコードfallback、ライブ抽出を試行する他API 6社とツール34件はPlaywright未導入で取得失敗しfallback（Vertex AI・Microsoft・Kimi K3.1 Pro等・ツール34件は今回未確認のため要手動確認、Google AI・Metaも常時手動確認対象）。2027-01-01以降に再生成が必要。詳細はdocs/PROGRESS.md。

価格データ更新（2026-11-13）: 公式料金表に基づきFable 5.2・利用制限付きMythos 5.2・Gemini 4 Carbon／Hydrogen・Omni 1.2 Flashを追加。
API 98件／ツール34件。Carbonは11月末まで$2/$10、12月から$4/$20へ生成時に切替。Homeの公開日・確認日を更新。
Moonshotの派生版・遠距離価格の誤抽出を防止。追加9契約のRedを確認。複数行の価格取得とレコード境界の回帰4件を追加し、pytest 135件＋39 subtestsが成功。詳細はdocs/PROGRESS.md。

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

OpenAI 最新モデルガイド `/codex/models-best-practices` を追加（2026-11-02）。
指定HTMLの全52見出し（H1×1／H2×14／H3×37）、34段落、62リスト項目、21表159行、
10コード例、8図、1 callout、49外部リンクをPure JSXへ転写。80原本CSS規則を固定し、
リストの点・番号・入れ子・marker色、表全列左寄せ、コード字下げ・highlight.js 11.11.1の全トークンを照合。
50契約（ページ32／操作18）と関連76契約が成功。全体Vitest **221 files／2347 tests**、
型・lint（597 files／0 diagnostics）、原本HTML監査exit 0、Mermaid 8図の解析、pytest 122件が成功。
目次・コピー・読書進捗処理は行／関数100%、分岐90.62%。コピー拒否・fallback・タイマー解除も検証。
300px固定目次と900pxモバイル開閉、実測バー高さ・inert・フォーカスを保持し、
共有ヘッダーの余白は一度だけ確保。確認日・公開日はregistryからヒーロー内へ表示する。
原本のブラウザ既定太字は共有リセットをページ内で補正。図の配置・サイズは共有コンポーネントへ委譲。
Codexカテゴリのregistryからナビ・検索・RSSへ導出。本文の情報基準日2026-10-23を維持する。
HTML／Markdownはarchive/html/OpenAI/／archive/md/OpenAI/へ内容無変更で保存（SHA-256一致）。
Markdownは見出し表記、独立目次、図3件に差があるため混在させず指定HTMLを正本とする。
無指定calloutを既定infoとして照合する監査対応を追加し、監査46テスト成功。
npm・ビルドは未実行。CSSキャッシュ更新後、通常devのlocalhost:3000で新規ルートHTTP 200を確認。
目視はユーザー担当。分離履歴は `docs/PROGRESS.md` を参照。

2026-11-02: Geminiモデルガイドの免責バナー直下の重複余白を解消し、日付をヒーロー内へ移動。
ページ限定のbody margin-topを0にし、固定ヘッダー／免責バナーの実測高さはpaddingで一度だけ確保する。
共有の日付バーは当該ページで非表示にし、最終確認日・公開日をregistryからヒーローへ表示。
原本固定期待値は保持し、追加メタ情報を別契約で検証。対象43契約、全体219 files／2297 tests、
型・lint（591 files／0 diagnostics）、HTML原本監査exit 0、再起動後HTTP 200が成功。
npm・ビルドは未実行。目視はユーザー担当。

2026-11-03: JetBrains Mono／SyneをWOFF2へ置換（可逆変換、cmap・グリフ順・wght軸一致、TTFは削除）。
変換手順・ハッシュは `web-next/public/fonts/latin/README.md`。全体Vitest **221 files／2348 tests**、監査51テスト成功。

2026-11-02: Turbopackの共通Googleフォント解決エラーを修正。
`lib/fonts.ts` のJetBrains Mono／Syneを `next/font/local` に切り替え、公式可変TTFとOFLを
`public/fonts/latin/` に保存した。CSS変数・公開export・swap・従来ウェイトを保持し、
Noto Sans JPは既存の自前ホスト方式を継続。通常の `bun run dev` でGeminiガイドとホームがHTTP 200、
配信2フォントのSHA-256が保存資産と一致。Webpackへの切り替えは不要。
新規7契約を含め全体Vitest **219 files／2295 tests**、関連108契約、型・lint（591 files／0 diagnostics）が成功。
npm・ビルド、依存・設定の変更はなし。出典・ハッシュは `web-next/public/fonts/latin/README.md` に記録。

Gemini 最新モデルガイド `/google/models-best-practices` を追加（2026-11-02）。
指定HTMLの全92見出し（H1×1／H2×17／H3×74）、28段落、67リスト項目、32表246行、
12コード例、10図解、8 callout、18チェック項目、65外部リンクをPure JSXへ転写。
原本由来の固定期待値と104 CSS規則を照合する41契約を追加し、全体Vitest **218 files／2288 tests**、
typecheck・lint（590 files／0 diagnostics）、HTML原本監査exit 0、Mermaid 10図の構文解析、pytest 122件が成功。
目次・モバイル開閉・進捗処理は行／関数100%、分岐91.66%。構文色は原本のhighlight.js 11.12.0で静的トークン化。
原本の288px固定目次、900pxモバイル開閉、リストの点・番号・入れ子、表全列左寄せを保持。
共有ヘッダーの実測高さに合わせて目次・アンカー・公開日バー・関連ページを補正し、図の配置は共有コンポーネントへ委譲。
registryのGoogleカテゴリからナビ・検索・RSSへ導出。本文の情報基準日2026-10-23を維持し、移行確認日は2026-11-02。
HTML／Markdownはarchive/html/Google/／archive/md/Google/へ内容無変更で保存（SHA-256一致）。
監査はtext/plainのdata-for形式とgood／tip同義マーカーに対応し、45監査テストで検証。
Markdownは独立した目次見出しと図の方向・表現が異なるため混在させず、指定HTMLを正本とする。
npm・ビルドは未実行、目視確認はユーザー担当。分離履歴と開発サーバーの状態は `docs/PROGRESS.md` を参照。

2026-11-01: Claudeモデルガイドの表構造直下の空白文字列を除去しhydration不整合を修正。
公開日バーの背景と本文幅をヒーローへ揃え、共有bodyの追加余白とサイドバーの固定値を実測ヘッダー高さへ補正。
root htmlにdata-scroll-behavior="smooth"を宣言。対象23契約・全体216 files／2243 tests・原本監査・型・lint成功。

Claude 最新モデルガイド `/claude/models-best-practices` を追加（2026-11-01）。
HTMLの全61見出し・66段落・36リスト項目・233表行・12コード例・5図をPure JSXへ転写。
19原本契約・確認日1契約とregistry／ナビを含む67関連契約が成功。原本監査exit 0、全体Vitest 215 files／2240 tests、型チェック・lint成功。
原本の目次追従・モバイル開閉・チェックリスト進捗とCSSを保持し、highlight.js 11.11.1で静的トークン化。
registryからナビを導出。HTML／MarkdownはAnthropicのarchiveへ内容無変更で保存（SHA-256一致）。
情報基準日2026-10-23を保持し、目視確認はユーザー担当（localhost:3000）。npm・ビルド未実行。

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

Knowledge Graphs and LLMs in Actionのサイドバー保守（2026-10-15）: `.layout a` の詳細度が目次の通常色・ホバー装飾を上書きする
競合をページ内で補正。CSSエンジンによるカスケード2契約とスクロール操作7契約を追加し、
原本の固定期待値を変えず計53契約で検証する。短い見出しの交差通知を取りこぼす問題は、
スクロール・リサイズ・初期表示時のviewport座標による位置判定で修正。通知順にも依存しない。
全体Vitest **201 files / 2039 tests**、typecheck・lint（553 files／0 diagnostics）・原本監査exit 0が成功。
npm・ビルドは未実行、目視はユーザー担当。

推薦書籍 `/books/knowledge-graphs-and-llms-in-action` を追加（2026-10-15）。指定HTMLの全95見出し・
80段落・53リスト／157項目・31表／195行・14コード例・18 Mermaid図解・14引用・18折りたたみ・
46根拠バッジをPure JSXへ転写。31ページ契約と13操作契約で本文・構造・CSS・コピー・目次追従を照合する。
320px固定目次と960px以下の通常フロー目次、原本の暗色配色・図解テーマ、リストの点・番号・入れ子を保持。
HTML／Markdownは内容無変更で `archive/html/books/`／`archive/md/books/` に保存。指定HTMLを正本とし、
本文の調査基準日2026年9月21日を維持する。両形式にはLangGraphのエラー分岐などに差がある。
原本監査exit 0、18図解の構文解析成功、全体Vitest **201 files / 2030 tests**、
typecheck・lint（553 files／0 diagnostics）が成功。操作処理は行・関数100%、分岐86.84%。
監査のDIAGRAMS配列・文字参照・JSXエスケープ対応を4つのRedテストから追加し、監査38件成功。
既存の未コミット監査変更は保持。依存・設定は変更せず、npm・ビルドは未実行。目視確認はユーザー担当。

推薦書籍 `/books/hands-on-large-language-models` を追加（2026-10-14）。指定HTMLの全10 H2・
22 H3・16 H4・96段落・56リスト項目・7表／64行（書籍情報kv表8行、アーキテクチャ比較表、
RAG/ファインチューニング比較表等）・27 Mermaid図解・17チェック項目・24参考文献カード（24外部リンク）を
Pure JSXへ転写。原本から固定した本文・構造を22件の契約テストで照合する。
表の全列左寄せ、アンカー移動の見出しめり込み防止を徹底。
書籍情報カード（O'Reilly公式ページリンク、著者Jay Alammar & Maarten Grootendorst）、Hero kicker、
メタ情報タグ4件、全27箇所の Mermaid 図解に淡色パレット（theme='base'）を適用。
ヒーローセクション内に日付（最終確認日・公開日）を黒文字（var(--text)）で統合し、
グローバルの黒背景鮮度バーを完全非表示（display: none !important）にして余白を解消。
関連ページフッターを固定サイドバー幅（340px）オフセットし、900px以下では全幅に戻す。
原本HTML／Markdownは `archive/html/books/Hands-on-large-language-models-guide.html`／
`archive/md/books/Hands-on-large-language-models-guide.md` に内容無変更で保存。
指定HTMLを正本とし、registryの追加・確認日は2026-10-14。HTML原本監査exit 0、全体Vitest **197 files / 1970 tests**、
typecheck、lint（545 files／0 diagnostics）が成功。npm・ビルドは未実行、目視確認はユーザー担当。

推薦書籍 `/books/adversarial-robustness` を追加（2026-10-14）。指定HTMLの全19 H2・
12 H3・41段落・34リスト項目・7表／66行（書籍情報kv表8行、全26章一覧表27行を含む）・
1数式ブロック（minimax最適化問題）・12 Mermaid図解・3 callout・10チェック項目・
22参考文献カード（23外部リンク）をPure JSXへ転写。原本から固定した本文・構造を20件の契約テストで照合する。
表の全列左寄せ、コードブロックのインデント、アンカー移動の見出しめり込み防止を徹底。
書籍情報カード（Plum callout、Elsevier公式リンク）、Hero kicker（AI Security 初学者ガイド）、
メタ情報タグ4件、全12箇所の Mermaid 図解に淡色パレット（theme='base'）を適用。
ヒーローセクション内に日付（最終確認日・公開日）を黒文字（var(--ink)、#241f18）で統合し、
グローバルの黒背景鮮度バーを完全非表示（display: none !important）にして余白を解消。
関連ページフッターを固定サイドバー幅（300px）オフセットし、背景色（#f6f1e3）および
カード配色（#fffdf7 / #e4dbc4）をメインコンテンツと完全に同期。
原本HTML／Markdownは `archive/html/books/Adversarial-robustness-for-machine-learning-guide.html`／
`archive/md/books/Adversarial-robustness-for-machine-learning-guide.md` に内容無変更で保存。
指定HTMLを正本とし、registryの追加・確認日は2026-10-14。HTML原本監査exit 0、全体Vitest **194 files / 1917 tests**、
typecheck、lint（535 files／0 diagnostics）が成功。npm・ビルドは未実行、目視確認はユーザー担当。

推薦書籍 `/books/llm-engineers-handbook` を追加（2026-10-14）。指定HTMLの全15 H2・
20 H3・55段落・83リスト項目・55表行・2コードブロック・8 Mermaid・5 callout・10チェック項目・
15参考文献リンクをPure JSXへ転写。原本から固定した本文・構造を21件の契約テストで照合する。
表の全列左寄せ、コードブロックのインデント、アンカー移動の見出しめり込み防止を徹底。
ヒーローセクション内に日付（最終確認日・公開日）を黒文字で統合し、グローバルの黒背景鮮度バーを
完全非表示（display: none !important）にしてディスクレイマー下の不要余白を解消。
関連ページフッターを固定サイドバー幅（280px）オフセットし、Mermaid 8図解に淡色パレット（theme='base'）を適用。
原本HTML／Markdownは `archive/html/books/Llm-engineers-handbook-beginner-guide.html`／
`archive/md/books/Llm-engineers-handbook-beginner-guide.md` に内容無変更で保存。指定HTMLを正本とし、
registryの追加・確認日は2026-10-14。HTML原本監査exit 0、全体Vitest **193 files / 1897 tests**、
typecheck、lint（531 files／0 diagnostics）が成功。npm・ビルドは未実行、目視確認はユーザー担当。

推薦書籍 `/books/generative-ai-with-langchain` を追加（2026-10-11）。指定HTMLの全13 H2・
38 H3・49段落（図解の代替説明8件を含む）・4リスト／15項目・11表／67行・12コード例・
8 Mermaid・5 callout・12ステップ・22参考文献カードをPure JSXへ転写。
原本から固定した本文・構造・76 CSS規則を32ページ契約と16操作契約で照合する。
コードの空白・改行・バックスラッシュ、箇条書きの点・番号、ブラウザ既定の見出し／リスト余白も保持。
900px以下の目次は原本どおり本文上部の通常フローとし、ハンバーガーメニューを追加しない。
固定サイドバーは280pxで、共有ヘッダーと動的免責バナーを避け、暗色ネイティブスクロールバーを使う。
共通日付バー・bodyは本文と同じ `#07111e`、関連ページはデスクトップのサイドバー幅を避ける。
補正はCSS Modulesのローカルクラスを含む `:has()` で本ページに限定する。
図のサイズ・中央寄せは共有部品へ委譲し、darkテーマとSVGラベルで原本の紫／青緑classDef配色を保持。
図解と代替段落はpage.tsxに直接記述し、描画待ち・失敗時は代替説明を表示、SVG成功時のみ隠す。
HTML／Markdownは `archive/html/books/Generative-ai-with-langchain-guide.html`／
`archive/md/books/Generative-ai-with-langchain-guide.md` に内容無変更で保存。
指定HTMLを正本とし、本文の情報基準日2026-09-23を維持。registryの追加・確認日は2026-10-11。
HTML原本監査exit 0、Mermaid 10.9.8で全8図の構文解析が成功。
Green時の全体Vitest **192 files / 1876 tests**、整理後の48契約・typecheck・
lint（527 files／0 diagnostics）が成功。npm・ビルド・スクレイパー検証・ブラウザ自動確認は未実行。
CSSキャッシュ退避後に開発サーバーを再起動し、目視確認はユーザー担当。

推薦書籍 `/books/generative-ai-on-aws` を追加（2026-10-11）。原本HTMLの全22 H2・著者3 H4・
76段落・本文7リスト／35項目・7表／39行・9 Mermaid・6 callout・13チェック項目・
23参考文献カードをPure JSXへ転写。原本から固定した本文・構造・109 CSS規則を28ページ契約と
15操作契約で照合する。registryの「推薦書籍」からナビ・検索・RSS・関連リンクを導出する。
原本HTML／Markdownは `archive/html/books/Generative-ai-on-aws-guide.html`／
`archive/md/books/Generative-ai-on-aws-guide.md` に内容無変更で保存。指定HTMLを正本とし、
本文の情報基準日2026-09-10、著者のH4、参考URLの文字列表示を保持する。
HTML原本監査exit 0、Mermaid 10.9.8の構文解析は全9図成功。共通クローム修正後のVitest **189 files / 1828 tests**、
typecheck、lint（519 files／0 diagnostics）が成功。npm・ビルドは実行禁止、
スクレイパー検証はユーザー指定で対象外。目視確認はユーザー担当。

同ページの共通クロームをページ限定で補正。ネイティブのスクロールバーを `color-scheme: light` で
原本の淡色表示へ戻し、共通日付バーとbodyを本文の紙色に揃える。共通関連ページは300pxの
固定サイドバーを避け、980px以下では全幅に戻す。CSS Modulesのローカルクラスを含む
`:has()` で他ルートへの影響を防ぐ。4件の回帰契約を追加し、元の本文・CSSオラクルは変更しない。

推薦書籍 `/books/effective-ml-teams` を追加（2026-10-04）。
`web-next/app/books/effective-ml-teams/` の `page.tsx`、`page.module.css`、`TocObserver.tsx` に
全13 H2・29 H3・59段落・18リスト／66項目・5表／26行・11図解・12チェック項目・18参考文献を移植。
原本由来の固定期待値で本文・構造・74 CSS規則を照合し、29ページ契約と15操作テストを追加した。
registry の「推薦書籍」からナビ・検索・RSS・関連リンクを導出する。原本HTML／Markdownは
`archive/html/books/Effective-ml-teams-guide.html`／`archive/md/books/Effective-ml-teams-guide.md` に
内容無変更で保存し、本文の情報基準日2026-09-13を維持する。図ごとのclassDef配色をIDで区切り、
原本の箇条書き・番号・チェックリスト構造を保持する。当時の実測は Vitest **185 files / 1779 tests**、
typecheck・lint（510 files）・pytest（104 tests）が成功。原本監査はexit 0。
ビルド・npmはユーザー指定で未実行、目視確認はユーザー担当。復旧の経緯は `docs/PROGRESS.md` を参照。

推薦書籍の `/books/ai-powered-developer` を追加（2026-10-03）。`page.tsx` と CSS Modules、
目次・モバイルメニュー・チェックリストを扱う `TocObserver.tsx` を配置し、
`page-registry.ts` の「推薦書籍」エントリからナビ・検索・RSS・関連リンクを導出する。
原本は `archive/html/books/AI-Powered-Developer.html` と `archive/md/books/AI-Powered-Developer.md` に内容無変更で保存。
この移行では原本から固定した構造・本文・CSSの期待値と45契約（表構造・日付・関連ページ配置の回帰5件を含む）を追加し、全体の実測は Vitest
**183 files / 1727 tests**、typecheck・lint は成功（2026-10-03）。この実行環境の既存 `localStorage`
失敗は `NODE_OPTIONS=--no-experimental-webstorage bun run test` で回避し、設定や依存は変更していない。
ビルドはユーザー指定で未実行、目視確認はユーザー担当。詳細と再開手順は `docs/PROGRESS.md` を参照。

```text
update.sh  ← オーケストレーター (scrape → copy)
├── scraper/            Python 3.12+ (uv, Pydantic v2, Playwright, httpx)
│   └── src/scraper/
│       ├── main.py              CLI エントリポイント
│       ├── models.py            PricingData / ApiModel / SubTool スキーマ
│       ├── exchange.py          USD/JPY レート取得 (Frankfurter API)
│       ├── browser.py           Playwright 共通ユーティリティ
│       ├── provenance.py        3層フォールバックの出自解決 (FallbackResolver)
│       ├── providers/           API プロバイダー別スクレイパー (anthropic, openai, google, aws, deepseek, xai, moonshot, zhipu, meta, microsoft。google / meta / microsoft はライブ抽出なしのフォールバック固定)
│       └── tools/               コーディングツール別スクレイパー (cursor, github_copilot, windsurf, claude_code, jetbrains, openai_codex, google_one, antigravity)
├── web-next/           Next.js 16 + React 19 + TypeScript + Tailwind v4 (bun)
│   ├── app/
│   │   ├── layout.tsx           ルートレイアウト (SiteHeader/DisclaimerBanner/PageFreshness マウント済み)
│   │   ├── page.tsx             コスト計算機ホーム (Server Component + Zod 検証 → HomePage へ委譲)
│   │   ├── sitemap.ts           page-registry から全ルートを導出 (lastmod = lastReviewed)
│   │   ├── rss.xml/route.ts     RSS 2.0 フィード (F-3'。force-static で out/rss.xml を静的生成)
│   │   ├── search/              横断検索 (F-5。自前実装。?q= / ?tag= で状態共有)
│   │   ├── whats-new/           What's New (新着 / 最近更新を page-registry から静的生成)
│   │   ├── globals.css          Tailwind v4 + legacy design tokens (227 行)
│   │   └── {claude,google,codex,copilot}/{skill,agent}/ および /google/agent-harness-engineering/、/google/notebook-lm/、/google/adk-best-practices/、/google/enterprise-agent-platform/、/google/enterprise-agent-platform-intermediate/、/google/gemma-best-practices-guide/、/google/stitch-guide/、/moonshot/kimi-llm-best-practices/、/claude/managed-agents/、/claude/self-hosted-sandboxes/、/claude/code-slash-commands/、/claude/fable-5-best-practices/、/claude/skills-sh/、/claude/tag-best-practices/、/mcp/mcp-best-practices/、/mcp/mcp-best-practices-intermediate/、/code-review/coderabbit-guide/、/code-review/copilot-code-review/、/code-review/sonar-qube/、/code-review/tool-pricing/、/agent/hermes-agent-advanced-guide/、/agent/loop-engineering/、/agent/openclaw-advanced-agent-security-guide/、/agent/skills/、/vercel/sandbox/、/vercel/eve-beginner-guide/、/cursor/complete-guide/、/cursor/complete-guide-intermediate/、/security/ai-security-best-practices/、/security/ai-security-best-practices-intermediate/、/governance/ai-governance/、/local-llm/self-hosting/、/local-llm/best-practices/、/local-llm/finetuning-best-practices/、/ci-cd/ai-cicd-automation-best-practices/、/agent/context-engineering-best-practices/、/rag/embeddings-best-practices/、/multimodal/generation-best-practices/、/multimodal/image-audio-best-practices-2026/、/llm-ops/evaluation-observability/、/model-data/gpt-5-6-best-practices/、/infra/amazon-bedrock-best-practices-2026-intermediate/、/infra/amazon-bedrock-best-practices-guide/、/infra/microsoft-foundry-best-practices-guide/、/infra/microsoft-foundry-best-practices-intermediate/、/sdd/ai-spec-driven-development-guide/、/sdd/spec-driven-development-guide/   Phase B–C および追加移行済みルート（詳細は [`docs/archive/MIGRATION_PROGRESS.md`](docs/archive/MIGRATION_PROGRESS.md)）
│   ├── components/
│   │   ├── HomePage.tsx         Client Component (Phase 10)
│   │   ├── ApiTable.tsx / SubTable.tsx / Hero.tsx / ...   (Phase 8-10 成果物)
│   │   └── site/                Phase A 共通インフラ（追加済み） (SiteHeader, DisclaimerBanner, PageFreshness, RelatedPages, nav-links)
│   │       └── nav-links.ts     page-registry からナビ木を導出 (buildNavLinks / 手書き禁止)
│   ├── lib/
│   │   ├── page-registry.ts     全ページのメタデータ SSoT (Zod / 鮮度表示・What's New・sitemap・ナビ・RSS・検索・関連リンク の導出元)
│   │   ├── nav-taxonomy.ts      ナビのグループ順・ネスト対象の SSoT (NAV_GROUPS / CATEGORY_ORDER)
│   │   ├── search.ts            横断検索の純粋関数 (F-5。searchEntries / allTopics)
│   │   ├── related-pages.ts     関連ページの導出 (F-7。topics 共有数 + 決定論的タイブレーク)
│   │   ├── cost.ts              純粋関数 (calcApiCost / calcSubCost / colorIndex / fmtUSD / fmtJPY)
│   │   ├── pricing.ts           Zod スキーマ + コンパイル時パリティアサート
│   │   ├── i18n.tsx             T オブジェクト + t() + tRich() (React 要素ファクトリ)
│   │   ├── fonts.ts             next/font/local (JetBrains Mono / Syne。Noto Sans JP は自前ホスト)
│   │   ├── noto-sans-jp-preload.ts  自動生成 (latin slice の preload 対象)
│   │   ├── metadata.ts          静的 Metadata / Viewport
│   │   └── site-url.ts          サイト URL 解決ユーティリティ (resolveSiteUrl / NEXT_PUBLIC_SITE_URL)
│   ├── types/pricing.ts         Pydantic 同期型定義
│   ├── data/pricing.json        ビルド時 static import 用 (update.sh がコピー)
│   ├── public/pricing.json      /pricing.json URL 配信用 (update.sh がコピー)
│   ├── public/fonts/            Noto Sans JP の自前ホスト資産 (woff2 124 本 + @font-face CSS。自動生成)
│   ├── scripts/vendor-noto-sans-jp.ts   上記の生成スクリプト (bun で手動実行)
│   ├── tests/                   vitest (最新のテスト結果や既知の Issue については CI または進捗ドキュメントを参照)
│   ├── next.config.ts           output: 'export' + images.unoptimized
│   ├── biome.json               Biome lint/format
│   └── vitest.config.ts         jsdom + @ alias
├── netlify.toml        Netlify デプロイ設定 (base=web-next, publish=out, Next.js SSG)
├── .githooks/          共有 Git フック (post-merge: ソース変更時にドキュメント更新漏れを警告)
├── legacy/             旧 Vite/HTML 資産 (.gitignore 済、ローカル参照専用)
│   ├── web/                     旧 Vite フロントエンド (Phase 14 でカットオーバー)
│   ├── index.html               旧ホーム (単一ファイル)
│   ├── shared/common-header.*   共通ヘッダー (Phase A で SiteHeader に置換済み)
│   ├── claude/ gemini/ codex/ copilot/   18 HTML ガイド (Phase B–E で全 page.tsx 化完了)
│   └── git_worktree.html        Mermaid v10 + 手書き SVG (Phase E 完了)
└── docs/
    ├── README.md                プロジェクト概要・アーキテクチャ
    ├── TESTING.md               テスト戦略・実行方法
    └── archive/                 完了済み計画書 (NEXTJS_MIGRATION_PLAN.md 等)
```

## データフロー

1. `scraper/` が各社ページをスクレイプ → `pricing.json` を生成
2. スクレイパーは既存 `pricing.json` をフォールバック値として使用（3層: スクレイプ成功 → 既存値 → ハードコード値）
3. `update.sh` が生成結果を **`web-next/data/pricing.json`（ビルド時 static import 用）** と **`web-next/public/pricing.json`（`/pricing.json` URL 配信用）** の 2 箇所へコピー
4. `web-next/` がビルド時に `data/pricing.json` を `import` し Zod で検証 → Server Component 内で型安全に参照
5. Next.js が `output: 'export'` で静的 HTML を `out/` へ生成 → Netlify CDN から配信（pure SSG、`@netlify/plugin-nextjs` 不要）

**注意**: `vite-plugin-singlefile` による単一 HTML 配布は廃止済（設計判断 9）。ルート `/pricing.json` URL は `public/` 経由で維持する。

## コマンド

### セットアップ

```bash
# スクレイパー
cd scraper && uv sync && uv run playwright install chromium

# フロントエンド
cd web-next && bun install

# Git フック（クローン後に一度だけ実行）
git config core.hooksPath .githooks
```

### 全体更新（scrape → copy）

```bash
bash update.sh              # フルパイプライン (Netlify 側でビルド)
bash update.sh --no-scrape  # 為替レートのみ更新、既存価格データ保持
```

### スクレイパー単体

```bash
cd scraper
uv run python -m scraper.main --output ../pricing.json
uv run python -m scraper.main --no-scrape  # 為替レートのみ
uv run scraper                              # pyproject.toml の scripts 経由でも起動可能
```

### フロントエンド

```bash
cd web-next
bun run dev         # Next.js 開発サーバー (http://localhost:3000)
bun run build       # Next.js ビルド → out/ に静的エクスポート
bun run lint        # Biome check
bun run lint:fix    # Biome check --write
bun run typecheck   # tsc --noEmit
bun run format      # Biome format --write
```

### テスト

```bash
cd web-next && bun run test   # フロントエンド (vitest, 最新のテスト結果や既知の Issue は CI 等を参照)
cd scraper && uv run pytest   # バックエンド (pytest, テスト結果は CI 等を参照)
```

### カバレッジ / SonarQube

カバレッジは既定の `test` には含めず明示コマンドで生成する（`uv run pytest` の出力を不変に保つ）。

```bash
cd web-next && bun run test:coverage   # web-next/coverage/lcov.info を生成
cd scraper && uv run pytest --cov --cov-report=xml   # scraper/coverage.xml を生成

export SONAR_TOKEN=xxxx   # SonarQube Cloud のトークン
make sonar               # カバレッジ生成→パス補正→Docker scanner で Cloud へ送信
```

SonarQube Cloud（public 無料プラン）解析は CI（`.github/workflows/sonarqube.yml`, `push:main,dev` + PR）と
ローカル（`make sonar`）の両方で実行する。設定は `sonar-project.properties`。
**初回のみ手動作業が必要**: ① Cloud でリポジトリ import → Automatic Analysis を OFF、
② 発行された org / projectKey を `sonar-project.properties` に反映、③ GitHub Secrets に `SONAR_TOKEN` を登録。

## Docker 環境

Docker Compose + Makefile でスクレイパーと開発サーバーを管理する。

### 初回セットアップ

```bash
make build-images   # イメージをビルド（初回 or Dockerfile 変更時）
make scrape         # pricing.json を最新化（Playwright 使用）
make dev            # 開発サーバー起動 → http://localhost:3000
```

### よく使うコマンド

| コマンド | 内容 |
|---|---|
| `make help` | 全ターゲット一覧 |
| `make dev` | Next.js 開発サーバー（ホットリロード） |
| `make scrape` | 全プロバイダー価格スクレイプ |
| `make scrape-no-scrape` | 為替レートのみ更新（Playwright スキップ） |
| `make build` | 静的エクスポート（`web-next/out/`） |
| `make test` | 全テスト（vitest + pytest） |
| `make coverage` | 両言語のカバレッジ生成（lcov + coverage.xml） |
| `make sonar` | SonarQube Cloud 解析（要 `SONAR_TOKEN`） |
| `make typecheck` | TypeScript 型チェック |
| `make lint` | Biome リント |
| `make down` | コンテナ停止 |
| `make clean` | 完全リセット |

### ボリューム設計

| ボリューム | マウント先 | 目的 |
|---|---|---|
| `scraper-venv` | `/app/scraper/.venv` | Linux 用 Python `.venv`（macOS バイナリの混入防止） |
| `web-node-modules` | `/app/node_modules` | Linux 用 `node_modules`（macOS バイナリの混入防止） |

Playwright ブラウザバイナリ（`/root/.cache/ms-playwright/`）はバインドマウント外のためイメージ層に保持される。

### 関連ファイル

- `docker/scraper/Dockerfile` — Python 3.13-slim + uv + Playwright Chromium
- `docker/web/Dockerfile` — oven/bun:1-debian マルチステージ（dev / build）
- `docker-compose.yml` — scraper / web サービス定義
- `Makefile` — Docker 管理インターフェース

## 重要な設計判断

- **Next.js 16 App Router + SSG**: `output: 'export'` で pure 静的エクスポート → Netlify CDN 配信。`@netlify/plugin-nextjs` 不要。Phase 1–14 でコスト計算機ホームが移行済、Phase A–F で残 18 ガイドページも全移行完了（計画書は `docs/archive/` に保存）。さらに `/google/agent-harness-engineering` や `/google/adk-best-practices`、`/google/stitch-guide`、`/claude/managed-agents`、`/claude/self-hosted-sandboxes`、`/claude/code-slash-commands`、`/claude/fable-5-best-practices`、`/claude/skills-sh`、`/code-review/coderabbit-guide`、`/code-review/copilot-code-review`、`/code-review/sonar-qube`、`/code-review/tool-pricing`、`/agent/hermes-agent-advanced-guide`、`/agent/skills`、`/security/ai-security-best-practices`、`/local-llm/best-practices`、`/ci-cd/ai-cicd-automation-best-practices`、`/agent/context-engineering-best-practices`、`/multimodal/image-audio-best-practices-2026`、`/llm-ops/evaluation-observability` ページを追加
- **ページレジストリ（`web-next/lib/page-registry.ts`）が全ページメタデータの SSoT**: 鮮度表示（`PageFreshness`）・What's New（`/whats-new`）・`sitemap.ts`・**ナビゲーション**・**RSS（`/rss.xml`）**・**横断検索（`/search`）**・**関連ページリンク（`RelatedPages`）** はすべて registry から導出する。属性を各 page.tsx に複製しない（複製した結果 sitemap が 24/55 ルートで腐った経緯がある）。**新規ページを追加したら registry への登録が必須** — 登録すればナビにも自動的に載る。`web-next/tests/page-registry-coverage.test.ts` が登録漏れ・幽霊エントリを、`web-next/tests/nav-derivation.test.ts` が registry ⇔ ナビの全単射を機械検知する。`lastReviewed`（最終確認日）は月次更新で当日日付へ書き戻す（`.claude/skills/monthly-update/`）
- **ナビは registry からの導出。`nav-links.ts` への直書きは禁止**（F-4' / `plans/008-nav-regrouping-f4.md`, 2026-07-14）: `web-next/components/site/nav-links.ts` は `buildNavLinks(pageRegistry)` の結果であり、手書きのリンクデータを持たない（以前は 170 行の手書きデータで registry と二重管理になっていた）。トップレベルは 8 グループ（Home / Providers / Agent 開発 / 開発プロセス / 運用・品質 / モデル・データ / 検索 / What's New。F-5 で「検索」を追加）で、**2 段ネストするのは Providers のみ**。グループの並び順とネスト対象は `web-next/lib/nav-taxonomy.ts` が持つ（registry のエントリは slug 昇順のため表示順を表現できない）。ドロップダウン内のリーフは `addedAt` 昇順 → `slug` 昇順。未知の `group` や Providers の `category` 欠落はビルド時に throw する（silent drop でページがナビから消えるのを防ぐため）
- **グローバルナビは件数が増えても画面内に収まる構造を CSS で保つ**（2026-12-20、2026-12-28 更新）:
  - サブグループを持つドロップダウン（Providers）には、`SiteHeader.tsx` が `.ch-dropdown-mega`／`.ch-megamenu`／`.ch-subdropdown-default` を付ける。DOM は `div.ch-megamenu > ul.ch-megamenu-rail > li.ch-subdropdown`。`globals.css` はこれをメガメニューとして描く（レールと多列グリッド）。
  - 表示の優先順位は、開いたカテゴリ > パネル内にキーボードフォーカスがあるカテゴリ > ホバー > 既定。`globals.css` の `:has()` と、`SiteHeaderClient.tsx` の `aria-expanded` の同期が同じ順を使うため、**変更するときは両方をそろえる**。
  - パネルは必ず画面の高さで打ち切り、`overflow-y: auto` にする。**`.ch-megamenu` と素の `.ch-submenu` には overflow を付けない**（内側の絶対配置パネルが切り取られるため）。カテゴリの一覧は `.ch-megamenu-rail` だけをスクロールする。**レールに `position` を付けない**（パネルの基準がレールに移り、切り取られるため）。レールの `direction: rtl` は、スクロールバーを左端に置くためのもの（右端にあると、パネルへ移る途中でホバーが外れる）。
  - `.ch-nav` の `backdrop-filter` が backdrop root になるので、内側のパネルの `backdrop-filter` は効かない。パネルの背景は `--ch-panel-bg`（不透明度 0.98）で描く。
  - ヘッダーのブレークポイントは 1200px／1201px。トップ行が約 1,200px を必要とするためで、免責バナーの 768px／480px とは独立している。
  - 契約は `web-next/tests/site-header-css.test.ts`（postcss でメディア条件ごとの宣言を完全一致で照合し、表示の規則は実際のセレクターを DOM で評価）にある。
- **横断導線（RSS / 検索 / 関連リンク）は registry からの導出**（F-3' / F-5 / F-7 / `plans/009-phase3-cross-navigation.md`, 2026-07-14）: ① **検索は自前実装で外部ライブラリを追加しない**（`web-next/lib/search.ts`）。58 ページの title/summary/topics は数十 KB であり全件走査の部分一致で十分。NFKC 正規化 + 空白区切り全トークンの AND 一致。② **タグ導線は `/search` 1 ページに集約**し `/tags/[tag]` の静的ページ群は作らない（1〜2 ページしか持たないタグで薄いページが量産されるため）。状態は `?q=` / `?tag=` の URL クエリで共有する。③ **関連リンクのスコアは決定論的**（`web-next/lib/related-pages.ts`）— 共有 topics 数 降順 → 同一 group 優先 → `addedAt` 降順 → `slug` 昇順。順序が一意でないと無関係なページ追加で全ページの関連リンクが揺れ、SSG 出力が不安定になる。④ RSS は Route Handler + `dynamic = "force-static"` で `output: 'export'` 下でも `out/rss.xml` として静的生成される
- **page.tsx は Server Component に保つ（metadata の前提）**: Next.js の規約により `"use client"` なファイルは `export const metadata` を持てない。スクロール監視等のクライアント処理は `TocObserver.tsx` 等へ切り出し、page.tsx 自体は Server Component に保つこと。已に全体が `"use client"` になっている `/code-review/coderabbit-guide` と `/code-review/sonar-qube` は、例外的にルート単位の `layout.tsx` から metadata を供給している
- **モバイル目次のアクセシビリティ状態を同期する**: オフキャンバス型サイドバーのトグルは `aria-expanded` と状態依存の `aria-label`（「目次を開く」/「目次を閉じる」）を同期し、`aria-controls` で一意なサイドバー ID を参照する。閉状態のサイドバーはオフスクリーン変形だけに頼らず `visibility: hidden` と `pointer-events: none` を併用し、開状態で両方を復元する
- **Mermaid 図解レイアウトは共有コンポーネントが真実の源**（2026-07-29）: 中央寄せ・全幅フレーム・列幅への縮小フィットは `web-next/components/docs/MermaidDiagram.tsx` の2層構造（外側 `width:100%` / 内側 `.mermaid` `display:flex; justify-content:center`、`useMaxWidth:false` + `mermaid.run` 後に svg へ `max-width:100%; height:auto` を付与）が一元的に担当する。列幅に収まる図は自然サイズで中央寄せ、広い図は列幅まで縮小して中央寄せ（切れ・左寄りなし）。`themeVariables.fontSize` は未指定時のみ `16px` を既定値とし、呼び出し側が指定した固定 px 値を保持する。
  少数ノードの stateDiagram など高さ制限が必要な図は共有 `maxHeight` prop を使う。**各ページの `page.module.css` で `:global(.mermaid)` / `:global(svg)` の `width` / `max-width` / `max-height` / `display:flex` を書いて中央寄せ・サイズ制限を再実装しない**。ページ側ラッパーは装飾（border/background/padding）および必要に応じた `overflow-x: auto` のみを担当。本文カラムの幅方針はレイアウト別に分ける: **サイドバー付きページ**（大半）は本文カラム（`.main`）を `min-width: 0` + `width: 100%` の流動幅（固定 `max-width` なし）でサイドバートラックを埋める。**単一カラム（サイドバーなし）ページ**は中央寄せコンテナに `max-width: 1440px` + `margin: 0 auto`（サイトの `.container` と同値）を用いてワイド画面でのバランスを取る。不変条件は `.claude/rules/mermaid-diagram-layout.md`、実装ガイドは `.claude/skills/fix-mermaid/SKILL.md`（Part 4）を参照
- **Noto Sans JP は自前ホスト。`next/font/google` へ戻さないこと**（2026-08-13）: `next/font/google` は Google Fonts が返す `@font-face` を**全件**ビルド時にダウンロードする（`subsets` は preload 判定にしか使われず、ダウンロード数を減らさない）。Noto Sans JP は CJK を `unicode-range` で 124 分割し weight 4 種を掛けた **496 `@font-face`** を返すため、Netlify のビルドで `fonts.gstatic.com` からの取得が失敗し、Turbopack が `Can't resolve '@vercel/turbopack-next/internal/font/google/font'` を 496 件出して停止した（`--webpack` 切り替えや SWC バイナリではなく、**ビルド時の外部ネットワーク依存**が原因）。対策として woff2 124 本と `@font-face` CSS を `web-next/public/fonts/` へ vendor し、`--font-sans` は `globals.css` の `:root` で定義、`app/layout.tsx` が React 19 の `precedence` 付き `<link rel="stylesheet">` と latin slice の preload を出す。フォント更新は `cd web-next && bun scripts/vendor-noto-sans-jp.ts` を実行して生成物をコミットする（出力は決定論的）。生成物のため `public/fonts` は `biome.json` の対象外
- **3層フォールバック**: スクレイパーは「スクレイプ成功 → 既存 JSON の値 → ハードコードフォールバック」の順で価格を決定。`scrape_status` フィールド (`success` | `fallback` | `manual`) で出自を追跡
- **既存 `pricing.json` の値を無条件にフォールバックへ採用しない**（2026-09-12。当初の採用条件は `scrape_status == "success"` だったが、**次項の `provenance` 導入で置き換え済み**）: 2 層目は本来「過去に実際にスクレイプ成功した値」を守るためのもの。出自を問わず既存値を優先していたため、**`_FALLBACKS` のハードコード値を書き換えても既存モデルの価格が永久に反映されない**状態だった（`anthropic.py` が Claude Sonnet 5 だけ個別ハックで回避していた経緯がある）。各 provider の既存値取り込み条件に `and m.scrape_status == "success"` を課し、個別ハックは削除済み。あわせて `openai` / `deepseek` / `moonshot` / `xai` / `zhipu` の抽出ループが `_FALLBACKS` を直接読んでおり例外パス以外で 2 層目が無視されていた不整合も `fallback_map` 参照へ統一した。月次の価格改定は `_FALLBACKS` の更新だけで反映される
- **価格の出自は `provenance` フィールドで実行をまたいで持ち越す**（2026-09-12）: `scrape_status` は「**その実行で**スクレイプが成功したか」しか表さないため、これだけを 2 層目の判定材料にすると、**スクレイプが 2 回連続で失敗したときに 1 回目で `fallback` へ落ちた過去の成功値が 2 回目で破棄され**、ハードコード値まで巻き戻る。`ApiModel.provenance`（`origin` + 記録時点のハードコード値 `fallback_in` / `fallback_out`）を持たせ、`scraper/src/scraper/provenance.py` の `FallbackResolver` が全 API プロバイダーの 2 層目判定を一元的に担う。採用ルールは ① `origin == "scraped"` かつ記録時点のハードコード値が現在の `_FALLBACKS` と一致 → 既存値を採用、② ハードコード値が改定されていれば **ハードコード値が勝つ**（上記の月次更新の設計判断を維持）、③ `provenance` を持たない旧スキーマの JSON は従来どおり `scrape_status == "success"` のときのみ採用。フィールドは既定値 `None` の後方互換追加のため既存 `pricing.json` はそのまま読める（次回スクレイプで自動的に埋まる）。**TypeScript 側（`web-next/types/pricing.ts` の `PriceProvenance` / `lib/pricing.ts` の `PriceProvenanceSchema`）と対で更新すること**
- **価格抽出パターンのギャップは必ず上限付きで書く**（2026-09-12）: `[^$\n]*?` のような無制限ギャップは、改行の少ない巨大な 1 塊テキスト（GitHub Copilot の料金ページは約 890KB / 改行 520 行）を横断して無関係な金額に到達する。実際に Copilot Max ティア新設後、Pro / Pro+ の双方が Max の特典クレジット `$100/month in GitHub credits` を拾って `success` 判定され `pricing.json` が汚染された。`tools/github_copilot.py` の `_GAP = r"[^$\n]{0,80}?"` のように距離を制限し、近傍に無ければ fallback へ落とす
- **Google AI/Vertex はライブ抽出を行わずフォールバック固定**（2026-07-24）: `providers/google.py` の `scrape()` は `get_page_text` を呼ばず、常に `_FALLBACKS`（WebSearch 確定値）を返す。Google AI 料金ページ (`ai.google.dev/pricing`) は ① モデル名が目次(TOC)に複数回先行出現、② 価格が `/1M` 等のアンカーを伴わない `Input price ... $1.50` ラベル、③ 1モデルに標準/キャッシュ等の複数価格が併記される、という構造のため正規表現抽出が構造的に不安定（実測で正しく取れるモデルが 0 件で、近傍の無関係な額を誤取得し `price_in` を汚染していた）。**この挙動を「スクレイプ復活」で戻さないこと**。価格改定は月次で `_FALLBACKS` を更新して反映する
- **型の同期**: `scraper/src/scraper/models.py` (Pydantic) が SSoT、`web-next/types/pricing.ts` (TypeScript) が手動ミラー、`web-next/lib/pricing.ts` の `_AssertParity` でコンパイル時検証。**片方を変更したら必ずもう片方も更新すること**
- **JA/EN バイリンガル**: `web-next/lib/i18n.tsx` で全テキストを管理（`T` オブジェクト + `t()` / `tRich()` の React 要素ファクトリ）。各スクレイパーも `sub_ja` / `sub_en` や `note_ja` / `note_en` のペアで日英テキストを持つ。ガイドページ（Phase B–E）は当面 JA 固定
- **XSS 対策**: 生 HTML 文字列挿入 API は `web-next/` 内で一切使わない。`tRich()` で React 要素として合成し、静的検査テストで CI 毎に確認
- **Netlify デプロイ**: `netlify.toml` で `base = "web-next"` / `command = "bun install && bun run build"` / `publish = "out"` を設定。ビルドのみ実行（スクレイパーは走らない）。リポジトリ内の既存 `pricing.json` をそのまま使用

## TypeScript 制約

- `strict: true` + `noUnusedLocals` + `noUnusedParameters`
- `erasableSyntaxOnly: true` — **enum と namespace は使用禁止**（TypeScript 5.8+ の制約）
- Biome: `web-next/biome.json` で space 2 / 100 col / `noExplicitAny` / `noDoubleEquals` 他を適用
- **`app/**/page.module.css` では `noImportantStyles` と `noDescendingSpecificity` を `overrides` で無効化している**（`biome.json` は厳密 JSON でコメントを書けないため理由をここに記す。コメントを入れると設定がパース不能になり、Biome がデフォルト設定へフォールバックして `node_modules` まで走査する）。理由: ガイドページの CSS Modules は `globals.css` の**素の要素セレクタ**（例 `thead th:not(:first-child) { text-align: right }`）を打ち消す必要があり、かつ Next.js 本番ビルドは CSS をルート単位でチャンク分割するため `globals.css` と `page.module.css` の読み込み順が保証されない（経緯: `.claude/rules/css-cache-reset.md`）。`!important` と詳細度の逆転は意図的な防御であり、除去すると表・コードブロック・Mermaid 図の表示が壊れる
- `web-next/AGENTS.md` の注意書き遵守: Next.js 16 は訓練データと挙動が異なる可能性があるため、`web-next/node_modules/next/dist/docs/` を都度参照

## 新しいプロバイダー/ツールの追加パターン

1. `scraper/src/scraper/providers/<name>.py` (API) または `tools/<name>.py` (ツール) を作成
2. `_FALLBACKS` 辞書にハードコードフォールバック値を定義
3. `scrape(existing)` 関数を実装 → `list[ApiModel]` または `list[SubTool]` を返す
4. `providers/__init__.py` または `tools/__init__.py` にインポート追加
5. `main.py` の `_scrape_all()` にエントリ追加
6. フロント型は `web-next/types/pricing.ts` を手動で同期（Pydantic と一致）。`web-next/lib/pricing.ts` の `_AssertParity` が型不整合をコンパイル時に検出する

## ランタイム要件

- Python 3.12+, uv (パッケージマネージャー)
- Playwright ブラウザ (`uv run playwright install chromium`)
- Bun (フロントエンドビルド)

## AI 変更ルール

このリポジトリは AI アシスト対象。全 AI エージェント (Jules, Claude, Copilot 等) は以下を厳守すること。

### 禁止事項

- ファイル全体の書き直し（明示的な指示がない限り）
- 依存関係のアップグレード
- CI ワークフロー構造の変更（明示的な指示がない限り。ただしユーザー指示による追加・修正は許容される。例: `.github/workflows/auto-fix.yml`）
- ビルドツール設定の変更 (next, bun, biome, pytest, tsconfig)
- ディレクトリのリネーム・ファイルの `web-next/` ↔ `scraper/` 間移動
- リポジトリ全体の自動フォーマット
- 新しいフレームワークの導入
- 環境変数・Netlify 設定の変更
- スタイル目的のリライト
- **`legacy/` 配下の編集**（Phase A–F 遂行中は凍結。`.gitignore` により事故的な push は防止されているが、編集自体を避ける）
- **元 HTML / Markdown ガイドページの 100% Faithful 移植 & スタイリング防犯原則（絶対ルール）**:
  1. **完全転写**: ガイドページの Next.js 移植および更新時、元ファイルの全セクション、全サブセクション、全段落、全リスト項目、全コードブロック、全 SVG、全 callout/alert、全 table、全参考文献/外部リンクを何一つ落とさずに **100% 漏れなく JSX へ完全移植** すること。代表例のみの抜粋や文章の要約は重大な規約違反とする。
  2. **マークダウン表の全列左寄せ上書き**: `globals.css` の `thead th:not(:first-child)` (右寄せルール) が干渉するのを完全に防ぐため、`page.module.css` の表ラッパー（`.tableScroll` / `.tableWrap` 等）では `:global(th)`, `:global(td)`, `:global(thead th:not(:first-child))` 等に `text-align: left !important;` を必ず強制設定すること。
  3. **コードブロックの明示的インデント保持**: Python のネスト構造や YAML 等の先頭インデントが Biome や JSX 空白圧縮で消失しないよう、明示的 JS 文字列式 `{"  "}` / `{"    "}` / `{"        "}` を先頭ノードとして埋め込み、`.codeLine { white-space: pre; }` で固定すること。
  4. **レイアウトグリッド・リストの完全復元**: チェックリストは原本 HTML の構造に従い、カードグリッド、縦1列リスト、表などを別の構造へ変換しないこと。参考文献カード内が原本でブレットリストの場合は `list-style-type: disc; padding-left: 1.1rem;` 等の表示を再現すること。
  5. **スクロールマージン（アンカーめり込み防止）**: 固定ヘッダー（`SiteHeader` + `DisclaimerBanner`）で `h2`/`h3` が隠れないよう `scroll-margin-top: calc(var(--header-height, 60px) + 80px);` を必ず指定すること。
- **元のHTML/Markdownオリジナルファイルの完全削除は厳禁**: 移行元のファイルは絶対に削除してはならず、必ず `archive/` ディレクトリ配下に移動（`git mv` または `mv`）して退避保存すること

### 許可される変更

- テスト追加（既存テストファイルがある場合、またはユーザー指示）
- import 修正
- CI 修正
- 小規模な型修正

### テストポリシー

許可: import スモークテスト、純粋関数テスト、決定論的コンポーネントレンダリングテスト

禁止: スナップショットテスト、ブラウザ自動化テスト、ネットワークテスト、重い結合テスト

### インポート安全性

モジュールの動的クロスディレクトリインポート禁止。`scraper/` → `scraper/` のみ、`web-next/` → `web-next/` のみ。

### CI 定義

```text
Frontend:  cd web-next && bun run test
Backend:   cd scraper && uv run pytest
Typecheck: cd web-next && bun run typecheck
Lint:      cd web-next && bun run lint
Build:     cd web-next && bun run build
```

### コミット前チェック

以下を全て確認してからコミットすること：

1. `cd web-next && bun run build` が成功（※Antigravityサンドボックス環境では実行禁止。他環境やCIでは必須）
2. `cd web-next && bun run test` が完全に成功（246 files / 3245 tests pass、2026-12-28 の実測。`NODE_OPTIONS=--no-experimental-webstorage` と `--maxWorkers=1 --testTimeout=30000` を使用。収集失敗もブロッキング失敗として原因を調査する）
3. `cd web-next && bun run typecheck` が成功
4. `cd web-next && bun run lint` が成功
5. `cd scraper && uv run pytest` が成功
6. 設定ファイルが意図せず変更されていない
7. コミット対象の差分（`git diff --cached`）および新規ファイルに、個人情報（PII）やローカル環境固有の絶対パス（例: `file:///Users/` やローカルユーザー名など）が含まれていないことを確認

いずれか失敗 → **停止してユーザーに確認**。

### CI 失敗時の対応

1. 失敗しているエラーのみ修正
2. リファクタリング禁止
3. 依存関係変更禁止
4. テスト書き直しは壊れている場合のみ

### パッチ戦略

small diff > medium diff > large diff — 常に最小の差分を選択。

### Phase A–F ガイドページ移行ルール

Phase A–F 遂行中、新規ガイドページ (`claude/`, `gemini/`, `codex/`, `copilot/`, `git-worktree`, `code-review/`) は以下に従う:

- 配置先: `web-next/app/<provider>/<slug>/page.tsx`（`.html` 拡張子は URL に含めない）
- 旧 legacy URL (`.html` 付き) からの 301 リダイレクトは **Phase F で一括設定**（`netlify.toml [[redirects]]`）
- 各ページは CSS Modules (`page.module.css`) + 契約テスト (`page.test.tsx`) で実装。`DocLayout.tsx` / `CodeBlock.tsx` は Phase D 以降で共通化を検討（現在未作成）。Mermaid は Phase E で `next/dynamic({ ssr: false })` の遅延ロードを導入
- 契約テスト（タイトル・セクション数・外部リンク rel・metadata）を `page.test.tsx` に配置
- プロジェクト固有スキル `/nextjs-page-migration` で 1 ページ移行手順を自動化可能

### 静的 HTML ドキュメント（legacy/ 配下、移行完了）

`legacy/` 配下の **18 HTML** は `.gitignore` により remote から隔離済。Phase A–F で `web-next/app/*` の page.tsx への置換が**全完了**。
移行計画詳細は **[`docs/archive/NEXTJS_PHASE_A_F_PLAN.md`](docs/archive/NEXTJS_PHASE_A_F_PLAN.md)** を参照（アーカイブ）。
現在の進捗は **[`docs/PROGRESS.md`](docs/PROGRESS.md)** を、過去の移行進捗詳細は **[`docs/archive/MIGRATION_PROGRESS.md`](docs/archive/MIGRATION_PROGRESS.md)** を参照。

- **オリジナルファイルの保存**: 移行元の HTML / Markdown オリジナルファイルは勝手に削除せず、必ず `archive/` ディレクトリ配下に退避させて保存すること。

#### AI モデルバージョンの扱い

ドキュメント・プロンプト・WebSearch クエリに AI モデルのバージョン番号を記載する際は慎重に判断する。

- **背景**: AI の知識カットオフと実際の日付の間にギャップがあるため、自身が把握しているバージョンが最新とは限らない。特に「最新情報を取得するための WebSearch クエリ」にバージョンを固定すると、新バージョンリリース時点でクエリが機能しなくなる逆説が生じる
- **バージョン不要なケース（目安）**: WebSearch クエリ、一般的な機能紹介、ベストプラクティス文書 → `latest` / `newest` + 年号を優先
- **バージョン明記が適切なケース（目安）**: バージョン間の破壊的変更の説明、特定バージョンの既知バグ、ユーザーが明示的にバージョンを指定した場合
- **判断が難しい場合はユーザーに確認する**（例: 「現在お使いのバージョンを教えていただけますか？」）

#### HTML ドキュメント編集時の注意

- Mermaid v10 の `<div class="mermaid">` 内コンテンツは**左端揃え（インデントなしのカラム0配置）必須**。HTML インデントが混ざると構文エラーの原因になる。
- Mermaid 各ステートメントは必ず**改行で分離**すること。（例: `gitGraph LR:` の後に改行。1行に連結するとエラーになる）
- SVG の `viewBox` 高さとコンテンツ座標の整合性を常に確認
- SVG `<marker>` の色は対応する `<line>` の `stroke` 色と一致させる
- Playwright MCP ツールはこのプロジェクトでは使用しない（トークン大量消費のため）。HTML の目視確認はユーザーが手動で行う

### トークン効率ガイドライン

- 単一ファイルの修正には Task エージェントを使わず直接 Read → Edit する
- Playwright MCP ツールを使用しない（検証はユーザーが手動で行う）
- 同一ファイルの重複読み込みを避ける（エージェントに読ませたら再度読まない）
