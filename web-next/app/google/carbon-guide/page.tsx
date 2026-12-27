import type { Metadata } from "next";
import MermaidDiagram from "@/components/docs/MermaidDiagram";
import { metadata as siteMetadata } from "@/lib/metadata";
import { findBySlug } from "@/lib/page-registry";
import styles from "./page.module.css";
import TocObserver from "./TocObserver";

const TITLE = "Gemini 4 Carbon 完全ガイド（中級〜上級者向け）";
const DESCRIPTION =
  "Gemini 4 Carbon の位置づけ・仕様・料金・モデル選定・thinking_level・long decode・Argon/3.xからの移行・マルチエージェント・セキュリティと評価を学ぶ中級〜上級ガイド。調査基準日2026-12-06。";
const PATH = "/google/carbon-guide";

// Next.js は alternates と openGraph を丸ごと置き換えるため、サイト共通の値を引き継ぐ。
// ルートの言語別 URL はホームを指すため引き継がない。
export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: PATH, types: siteMetadata.alternates?.types },
  openGraph: { ...siteMetadata.openGraph, title: TITLE, description: DESCRIPTION, url: PATH },
};

const DIAGRAM_0 =
  'flowchart TB\n    accTitle: Gemini 4 ファミリーと Carbon のリリース・価格改定タイムライン\n    A["10月13日<br/>Argon 公開"] --> B["10月28日<br/>Carbon 発表<br/>Fairwind限定"]\n    B --> C["11月10日<br/>Carbon 一般提供"]\n    C --> D["11月12日<br/>Hydrogen 公開"]\n    D --> E["11月18日<br/>Neon 公開"]\n    E --> F["11月30日<br/>導入価格が終了"]\n    F --> G["12月1日<br/>標準価格 $4 と $20<br/>Argon 非推奨を発表"]\n    G --> H["12月15日<br/>Argon の呼び出しが<br/>Carbon へ自動ルーティング"]';
const DIAGRAM_1 =
  'flowchart TD\n    accTitle: ベンチマーク数値の出典別読み取りと採用判断フロー\n    accDescr: ベンチマーク数値の出典に応じて扱いを分岐し、Google自身なら条件やガードレール有無と発表日を確認して上限値の目安とし、独立評価なら順位より得点差とコストを見て測定日と思考レベルを記録し、掲示板や解説記事は仮説として扱う。いずれの場合も自社タスクで再測定してから採用判断を行う。\n    A["ベンチマーク数値を見る"] --> B{"出典は誰か"}\n    B -- "Google自身" --> C["上限値の目安として扱う<br/>条件 ガードレール有無 発表日を確認"]\n    B -- "独立評価" --> D["順位より得点差とコストを見る<br/>測定日と思考レベルを記録"]\n    B -- "掲示板 解説記事" --> E["仮説として扱う"]\n    C --> F["自社タスクで再測定"]\n    D --> F\n    E --> F\n    F --> G["採用判断"]';
const DIAGRAM_2 =
  'flowchart TD\n    accTitle: Gemini 4 ファミリーにおける Carbon・Neon・Hydrogen のモデル選定フロー\n    accDescr: 推論の深さが成果を左右する最難関タスクかを判定する。該当する場合は誤答のコストが高ければ検証工程を併用して Carbon を採用し、そうでなければ thinking_level を medium から Carbon を採用する。該当しない場合は日常的なコーディングや高頻度対話が中心なら Hydrogen を既定にし、それ以外は Neon を試して品質が足りなければ Carbon へ切り替え、足りれば Neon を維持する。\n    S["タスクの特性を確認"] --> Q1{"推論の深さが成果を左右する最難関か<br/>長時間の自律作業 深い調査 複雑な根本原因分析"}\n    Q1 -- "いいえ" --> Q2{"日常的なコーディングや<br/>高頻度の対話が中心か"}\n    Q2 -- "はい" --> H["Hydrogen を既定にする<br/>難所だけ xhigh"]\n    Q2 -- "いいえ" --> N["Neon を試す<br/>複雑な業務を速く完了したい場合"]\n    Q1 -- "はい" --> Q3{"誤答のコストが高いか"}\n    Q3 -- "はい" --> V["Carbon に検証工程を併用<br/>幻覚率を自社データで測定"]\n    Q3 -- "いいえ" --> C["Carbon を採用<br/>thinking_level は medium から"]\n    N --> Q4{"Neon で品質が足りないか"}\n    Q4 -- "はい" --> C\n    Q4 -- "いいえ" --> K["Neon を維持"]';
const DIAGRAM_3 =
  'flowchart TD\n    accTitle: Carbon の thinking_level 選定フロー\n    accDescr: 新規タスクをまず medium で実行して品質を確認する。品質が十分なら単純で定型的な場合に low を評価し、そうでなければ medium を維持する。推論不足の兆候があれば high に上げて再評価し、品質要件とコスト・遅延の両方が許容内なら high を採用し、いずれかを満たさなければタスク分割や Neon xhigh など別モデルを検討する。\n    S["新規タスク"] --> M["まず medium で実行"]\n    M --> R{"品質は十分か"}\n    R -- "はい" --> L{"単純で定型的か"}\n    L -- "はい" --> LO["low を評価する"]\n    L -- "いいえ" --> K["medium を維持"]\n    R -- "いいえ 推論不足の兆候" --> Hh["high に上げて再評価"]\n    Hh --> HQ{"high の結果は品質要件を満たすか"}\n    HQ -- "はい" --> R2{"コストと遅延は許容内か"}\n    HQ -- "いいえ" --> D["タスク分割 または Neon xhigh など別モデルを検討"]\n    R2 -- "はい" --> K2["high を採用 長い出力なら long decode 併用"]\n    R2 -- "いいえ" --> D';
const DIAGRAM_4 =
  'flowchart TD\n    accTitle: 出力トークン上限と long decode の実行方式判断フロー\n    accDescr: 必要な出力量が非ストリーミング 32,768 またはストリーミング 65,536 の1セグメント上限以内なら単一セグメントの通常呼び出しを使う。上限を超える場合は遅延に敏感ならタスク分割とし、許容できる場合は長時間接続を避けてサーバー側で非同期実行したいなら background を true にして完了後に model_output を連結、そうでなければ SDK の自動継続で複数セグメントを連結し、いずれも usage と課金を監視する。\n    A["1回の応答で必要な出力量"] --> B{"フォアグラウンドの1セグメント上限を超えるか<br/>非ストリーミング 32,768 / ストリーミング 65,536"}\n    B -- "いいえ" --> C["単一セグメントの通常呼び出し<br/>max_output_tokens は 32,768 以上"]\n    B -- "はい" --> D{"遅延に敏感か"}\n    D -- "はい" --> E["タスクを分割して対応"]\n    D -- "いいえ" --> M{"サーバー側で非同期実行したいか<br/>長時間接続を避けたいか"}\n    M -- "いいえ" --> AC["max_output_tokens をセグメント上限超に設定<br/>対応 SDK の自動継続で複数セグメントを連結"]\n    M -- "はい" --> F["代替: background を true にして<br/>max_output_tokens を 65,536 超に設定"]\n    AC --> G["usage と課金を監視"]\n    F --> H["完了後に model_output を連結<br/>usage と課金を監視"]';
const DIAGRAM_5 =
  'flowchart TD\n    accTitle: 既存モデルから Gemini 4 Carbon への移行フロー\n    accDescr: SDK 更新、モデルID の gemini-4-carbon 固定、thinking_budget と MINIMAL の置換、サンプリング設定と明示的キャッシュ呼び出しの削除、max_output_tokens 引き上げとタイムアウト延長を順に行う。長い出力が必要なら long decode と十分な max_output_tokens を追加設定し、不要ならそのまま自社評価セットで Neon も含めて比較した後、カナリア配備を経て全量切替へ進む。\n    S["移行開始"] --> SDK["SDK を最新版に更新"]\n    SDK --> ID["モデルIDを gemini-4-carbon に固定<br/>Argon は 12月15日まで"]\n    ID --> TB["thinking_budget と MINIMAL を除去<br/>thinking_level に置換"]\n    TB --> SP["temperature top_p top_k を削除"]\n    SP --> CA["明示的キャッシュ呼び出しを削除"]\n    CA --> OT["max_output_tokens を 32,768 以上に<br/>タイムアウトを延長"]\n    OT --> LD{"長い出力が必要か"}\n    LD -- "はい" --> LDON["long decode（SDK 自動継続または background）と<br/>十分な max_output_tokens を設定"]\n    LD -- "いいえ" --> EV\n    LDON --> EV["自社評価セットで比較<br/>Neon も候補に含める"]\n    EV --> CAN["一部トラフィックでカナリア配備"]\n    CAN --> FULL["問題なければ全量切替"]';
const DIAGRAM_6 =
  'flowchart TD\n    accTitle: Carbon オーケストレーターと並列ワーカーのマルチエージェント構成フロー\n    accDescr: オーケストレーターの Carbon がユーザーの指示から計画とインターフェースを定義し、Hydrogen または Neon のワーカー A・B・C へ並列に振り分ける。各出力を検証役が敵対的テストで検証したのち Carbon が監査して統合し、合格すれば成果物と振り返りレポートを出力、不合格なら計画とインターフェース定義へ戻してやり直す。\n    U["ユーザーの指示"] --> O["オーケストレーター<br/>Carbon medium または high"]\n    O --> P["計画とインターフェース定義"]\n    P --> W1["ワーカー A<br/>Hydrogen または Neon"]\n    P --> W2["ワーカー B<br/>Hydrogen または Neon"]\n    P --> W3["ワーカー C<br/>Hydrogen または Neon"]\n    W1 --> V["検証役<br/>敵対的テスト"]\n    W2 --> V\n    W3 --> V\n    V --> AU["Carbon が監査して統合"]\n    AU --> D{"合格か"}\n    D -- "いいえ" --> P\n    D -- "はい" --> R["成果物と振り返りレポート"]';
const DIAGRAM_7 =
  'flowchart TD\n    accTitle: プロンプトインジェクション対策と人間承認ゲートの防御設計フロー\n    accDescr: 外部コンテンツは信頼境界でデータとして分離し、最小権限のもとで Carbon が要求するツール呼び出しを検査する。金銭・データ削除・外部送信・本番デプロイ・不可逆操作などの保護対象であれば人間の承認を必須とし、承認済みなら実行、拒否なら要求段階へ戻す。保護対象外はそのまま実行し、すべてログ記録したうえでタスク未完了なら継続し、完了後は定期的に監査する。\n    IN["外部コンテンツ<br/>Web PDF メール 顧客文書"] --> TR["信頼境界<br/>データとして扱い 指示として扱わない"]\n    TR --> LP["ツール権限を最小化"]\n    LP --> RUN["Carbon がタスクを進め<br/>ツール呼び出しを要求"]\n    RUN --> RISK{"保護対象の操作か<br/>金銭 データ削除 外部送信 本番デプロイ 不可逆操作"}\n    RISK -- "はい" --> HU["実行前に人間の承認を必須にする"]\n    RISK -- "いいえ" --> EXEC["ツール呼び出しを実行"]\n    HU -- "承認済み" --> EXEC\n    HU -- "拒否" --> RUN\n    EXEC --> LOG["ツール呼び出しと結果をログ記録"]\n    LOG --> NEXT{"タスク完了か"}\n    NEXT -- "いいえ" --> RUN\n    NEXT -- "はい" --> AUD["定期的に監査"]';
const DIAGRAM_8 =
  'flowchart TD\n    accTitle: Carbon の事前評価と本番導入フロー\n    accDescr: 実タスク 20〜50 件と正解基準・失敗ケースを用意し、現行モデル・Carbon・Neon を thinking_level 3段階すべてで同条件実行して品質・幻覚・トークン・遅延・コストを記録し、各モデルの単価（Carbon $4/$20・Neon $3/$15・現行モデルは各単価）でコストを再計算する。目標を満たさなければタスク分割や設定見直し・別モデル検討へ戻して再評価し、満たせば試験運用から監視・ログ・人間承認の設計を経て段階的に拡大する。\n    A["実タスク 20〜50件を収集"] --> B["正解基準と失敗ケースを定義"]\n    B --> C["現行モデル Carbon Neon を同条件で実行<br/>thinking_level は3段階とも評価"]\n    C --> D["正答 幻覚 トークン 遅延 コストを記録"]\n    D --> E["各モデルの単価でコストを再計算<br/>Carbon $4/$20・Neon $3/$15・現行モデルは各単価"]\n    E --> F{"目標を満たすか"}\n    F -- "はい" --> G["一部トラフィックで試験運用"]\n    F -- "いいえ" --> H["タスク分割 設定見直し 別モデル検討"]\n    H --> C\n    G --> I["監視 ログ 人間承認を設計"]\n    I --> J["段階的に拡大"]';

const THEME_VARS = {
  fontFamily: '"Noto Sans JP","Hiragino Kaku Gothic ProN",system-ui,sans-serif',
  fontSize: "16px",
  background: "#0b1a2b",
  primaryColor: "#14304f",
  primaryTextColor: "#e6edf7",
  primaryBorderColor: "#7c9eff",
  secondaryColor: "#0f2a44",
  tertiaryColor: "#0b1a2b",
  lineColor: "#8fa6d6",
  textColor: "#e6edf7",
  nodeBorder: "#7c9eff",
  mainBkg: "#14304f",
  edgeLabelBackground: "#0b1a2b",
  clusterBkg: "#0f2a44",
} as const;

/** 原本のGemini 4 Carbonガイド全文と図解、目次、公開・確認日を描画する。 */
export default function Gemini4CarbonGuidePage() {
  const entry = findBySlug("/google/carbon-guide");
  return (
    <div id="carbon-guide" className={styles.root}>
      <TocObserver />
      <link rel="preconnect" href="https://fonts.googleapis.com" />
      <link
        href="https://fonts.googleapis.com/css2?family=Noto+Sans+JP:wght@400;500;700&family=JetBrains+Mono:wght@400;500&display=swap"
        rel="stylesheet"
      />
      <link
        rel="stylesheet"
        href="https://cdn.jsdelivr.net/npm/@highlightjs/cdn-assets@11.9.0/styles/github-dark.min.css"
        integrity="sha384-wH75j6z1lH97ZOpMOInqhgKzFkAInZPPSPlZpYKYTOqsaizPvhQZmAtLcPKXpLyH"
        crossOrigin="anonymous"
      />
      <div className={styles.layout} data-testid="layout-root">
        <div id="carbon-drawer">
          <aside className={styles.sidebar} id="carbon-sidebar">
            <div className={styles.brand}>
              {"Gemini 4 Carbon"}
              <small>{"完全ガイド 2026-12-06"}</small>
            </div>
            <nav id="carbon-nav" aria-label="目次" data-testid="sidebar-nav">
              <a
                className={[styles["nav-a"], styles.active].join(" ")}
                href="#sec-0"
                data-target="sec-0"
                aria-current="location"
                data-testid="sidebar-nav-link"
              >
                {"0. この記事の信頼度ラベル"}
              </a>
              <a
                className={styles["nav-a"]}
                href="#sec-1"
                data-target="sec-1"
                data-testid="sidebar-nav-link"
              >
                {"1. Carbonの位置づけ"}
              </a>
              <a
                className={styles["nav-a"]}
                href="#sec-2"
                data-target="sec-2"
                data-testid="sidebar-nav-link"
              >
                {"2. 仕様と料金と提供面"}
              </a>
              <a
                className={styles["nav-a"]}
                href="#sec-3"
                data-target="sec-3"
                data-testid="sidebar-nav-link"
              >
                {"3. 性能をどう読むか"}
              </a>
              <a
                className={styles["nav-a"]}
                href="#sec-4"
                data-target="sec-4"
                data-testid="sidebar-nav-link"
              >
                {"4. モデル選定"}
              </a>
              <a
                className={styles["nav-a"]}
                href="#sec-5"
                data-target="sec-5"
                data-testid="sidebar-nav-link"
              >
                {"5. 最初のAPI呼び出し"}
              </a>
              <a
                className={styles["nav-a"]}
                href="#sec-6"
                data-target="sec-6"
                data-testid="sidebar-nav-link"
              >
                {"6. thinking_levelの設計"}
              </a>
              <a
                className={styles["nav-a"]}
                href="#sec-7"
                data-target="sec-7"
                data-testid="sidebar-nav-link"
              >
                {"7. 長い出力と長時間タスク"}
              </a>
              <a
                className={styles["nav-a"]}
                href="#sec-8"
                data-target="sec-8"
                data-testid="sidebar-nav-link"
              >
                {"8. Argonや3.xからの移行手順"}
              </a>
              <a
                className={styles["nav-a"]}
                href="#sec-9"
                data-target="sec-9"
                data-testid="sidebar-nav-link"
              >
                {"9. 長期タスクのプロンプト設計"}
              </a>
              <a
                className={styles["nav-a"]}
                href="#sec-10"
                data-target="sec-10"
                data-testid="sidebar-nav-link"
              >
                {"10. マルチエージェント構成"}
              </a>
              <a
                className={styles["nav-a"]}
                href="#sec-11"
                data-target="sec-11"
                data-testid="sidebar-nav-link"
              >
                {"11. コストとレイテンシの最適化"}
              </a>
              <a
                className={styles["nav-a"]}
                href="#sec-12"
                data-target="sec-12"
                data-testid="sidebar-nav-link"
              >
                {"12. セキュリティと信頼性"}
              </a>
              <a
                className={styles["nav-a"]}
                href="#sec-13"
                data-target="sec-13"
                data-testid="sidebar-nav-link"
              >
                {"13. 評価と本番導入の手順"}
              </a>
              <a
                className={styles["nav-a"]}
                href="#sec-14"
                data-target="sec-14"
                data-testid="sidebar-nav-link"
              >
                {"14. よくある落とし穴"}
              </a>
              <a
                className={styles["nav-a"]}
                href="#sec-15"
                data-target="sec-15"
                data-testid="sidebar-nav-link"
              >
                {"15. まとめ"}
              </a>
              <a
                className={styles["nav-a"]}
                href="#sec-16"
                data-target="sec-16"
                data-testid="sidebar-nav-link"
              >
                {"16. 補足 ベストプラクティスと根拠ソース"}
              </a>
            </nav>
            <button id="carbon-close" className={styles["close-btn"]} type="button" hidden>
              {"目次を閉じる"}
            </button>
          </aside>
        </div>
        <button
          id="carbon-backdrop"
          className={styles.overlay}
          type="button"
          aria-label="目次を閉じる"
          tabIndex={-1}
        />
        <div className={styles.main} data-guide-content="">
          <div className={styles["mobile-bar"]} id="carbon-mobile-bar">
            <button
              id="carbon-menu"
              type="button"
              aria-label="目次を開く"
              aria-controls="carbon-sidebar"
              aria-expanded="false"
            >
              {"目次"}
            </button>
            <span>{"Gemini 4 Carbon ガイド"}</span>
          </div>
          <header className={styles.hero}>
            {entry ? (
              <div className={styles.heroDates} data-testid="hero-dates">
                <span>
                  {"最終確認日: "}
                  <time dateTime={entry.lastReviewed}>{entry.lastReviewed}</time>
                </span>
                <span>
                  {"公開日: "}
                  <time dateTime={entry.addedAt}>{entry.addedAt}</time>
                </span>
              </div>
            ) : null}{" "}
            <h1>{"Gemini 4 Carbon 完全ガイド（中級〜上級者向け）"}</h1>{" "}
            <p>
              {" "}
              <strong>{"対象"}</strong>
              {
                ": Gemini API / Google AI Studio / Gemini Enterprise Agent Platform でエージェントや業務自動化を作る中級〜上級の開発者"
              }
            </p>{" "}
            <p>
              <strong>{"モデルID"}</strong>
              {": "}
              <code>{"gemini-4-carbon"}</code>
            </p>{" "}
            <p>
              <strong>{"調査基準日"}</strong>
              {": 2026年12月6日（一般提供開始 11月10日から約4週間後）"}
            </p>{" "}
            <p>
              {" "}
              <strong>{"前回版からの主な更新"}</strong>
              {": 導入価格の終了（12月1日から $4 / $20）、"}
              <strong>{"Gemini 4 Argon の非推奨化と12月15日の Carbon への自動ルーティング"}</strong>
              {"、Gemini 4 Neon の登場、Interactions API での long decode（"}
              <code>{"background"}</code>
              {"）の公式手順"}
            </p>{" "}
            <p>
              {" "}
              <strong>{"読み方"}</strong>
              {
                ": 1章から順に読むと「選ぶ → 呼ぶ → 調整する → 移行する → 運用する」の流れで理解できます。各主張の末尾の "
              }
              <code>{"[S番号]"}</code>
              {" は、末尾「16. 補足」のソース一覧に対応します。"}
            </p>{" "}
          </header>
          <section className={styles.section} id="sec-0">
            <h2 id="sec-0-heading">{"0. この記事の信頼度ラベル"}</h2>
            <p>
              {
                "発表から日が浅く、情報も頻繁に更新されます。本文では次のラベルで情報源を区別します。"
              }
            </p>
            <div className={styles["table-wrap"]}>
              <table>
                <thead>
                  <tr>
                    <th>{"ラベル"}</th>
                    <th>{"意味"}</th>
                    <th>{"扱い方"}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>
                      <strong>{"公式"}</strong>
                    </td>
                    <td>{"Google / DeepMind / Google Cloud のブログ・ドキュメント"}</td>
                    <td>{"仕様・料金・API挙動の根拠にする"}</td>
                  </tr>
                  <tr>
                    <td>
                      <strong>{"開発者発信"}</strong>
                    </td>
                    <td>{"著名な開発者本人の投稿（Philipp Schmid、Simon Willison など）"}</td>
                    <td>{"実運用の勘所として参考にする"}</td>
                  </tr>
                  <tr>
                    <td>
                      <strong>{"独立評価"}</strong>
                    </td>
                    <td>{"Artificial Analysis など第三者のベンチマーク"}</td>
                    <td>{"公式数値と必ず突き合わせる"}</td>
                  </tr>
                  <tr>
                    <td>
                      <strong>{"二次情報"}</strong>
                    </td>
                    <td>{"解説記事・まとめ・掲示板の報告"}</td>
                    <td>{"仮説として扱い、自社環境で再現する"}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <blockquote>
              {" "}
              <p>
                {" "}
                <strong>{"注意"}</strong>
                {
                  ": 順位・速度・価格は発表後も変わります。本ガイドの数値は2026年12月6日時点の観測値です。意思決定の前に各ソースで再確認してください。"
                }
              </p>{" "}
            </blockquote>
          </section>
          <section className={styles.section} id="sec-1">
            <h2 id="sec-1-heading">{"1. Carbonの位置づけ"}</h2>
            <p>
              {
                "Gemini 4 Carbon は、Google が「最も強い推論モデル」と位置づける Gemini 4 ファミリーの最上位です。複雑なソフトウェア開発、マルチモーダルなナレッジワーク、科学的推論、サイバー防御といった「深く掘る」仕事を想定しています "
              }
              <a className={styles.cite} href="#src-S2">
                {"S2"}
              </a>
              <a className={styles.cite} href="#src-S31">
                {"S31"}
              </a>
              {"。"}
            </p>
            <h3 id="sec-1-1-1-gemini-4-ファミリーの現在地-12月6日時点">
              {"1.1 Gemini 4 ファミリーの現在地（12月6日時点）"}
            </h3>
            <div className={styles["table-wrap"]}>
              <table>
                <thead>
                  <tr>
                    <th>{"モデル"}</th>
                    <th>{"位置づけ"}</th>
                    <th>{"価格（標準・100万トークン）"}</th>
                    <th>{"思考レベル"}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>
                      <strong>{"Carbon"}</strong>
                    </td>
                    <td>{"最上位。推論の深さが必要な最難関タスク向け"}</td>
                    <td>{"$4 入力 / $20 出力"}</td>
                    <td>
                      <code>{"low"}</code>
                      {" / "}
                      <code>{"medium"}</code>
                      {"（既定）/ "}
                      <code>{"high"}</code>
                    </td>
                  </tr>
                  <tr>
                    <td>
                      <strong>{"Neon"}</strong>
                      {"（11月18日公開）"}
                    </td>
                    <td>{"Hydrogen と Carbon の間。フロンティア級の知能を速い完了時間で提供"}</td>
                    <td>{"$3 入力 / $15 出力"}</td>
                    <td>
                      {" "}
                      <code>{"low"}</code>
                      {" / "}
                      <code>{"medium"}</code>
                      {" / "}
                      <code>{"high"}</code>
                      {"（既定）/ "}
                      <code>{"xhigh"}</code>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td>
                      <strong>{"Hydrogen"}</strong>
                      {"（11月12日公開）"}
                    </td>
                    <td>
                      {"高速・低コスト。日常的なコーディングと並列サブエージェント向け。無料枠あり"}
                    </td>
                    <td>{"$1.50 入力 / $7.50 出力"}</td>
                    <td>
                      <code>{"xhigh"}</code>
                      {" を含む4段階"}
                    </td>
                  </tr>
                  <tr>
                    <td>
                      <strong>{"Argon"}</strong>
                      {"（10月13日公開）"}
                    </td>
                    <td>
                      <strong>{"非推奨"}</strong>
                      {"。12月15日に Carbon へ自動ルーティング"}
                    </td>
                    <td>{"$4 入力 / $20 出力（Carbon と同一）"}</td>
                    <td>{"－"}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p>
              {"出典: "}
              <a className={styles.cite} href="#src-S31">
                {"S31"}
              </a>
              <a className={styles.cite} href="#src-S32">
                {"S32"}
              </a>
              <a className={styles.cite} href="#src-S33">
                {"S33"}
              </a>
              <a className={styles.cite} href="#src-S34">
                {"S34"}
              </a>
              <a className={styles.cite} href="#src-S36">
                {"S36"}
              </a>
              {"。"}
            </p>
            <p>
              {
                "Google は Carbon を「推論の深さの限界に挑むタスク向けで、1ターンのトークン消費と遅延が増える」と位置づけています "
              }
              <a className={styles.cite} href="#src-S31">
                {"S31"}
              </a>
              {"。つまり "}
              <strong>
                {
                  "Carbon は「常に最強だから使う」モデルではなく、「難しい仕事にだけ投入する」モデル"
                }
              </strong>
              {" です。"}
            </p>
            <h3 id="sec-1-1-2-リリースの流れ">{"1.2 リリースの流れ"}</h3>
            <div className={styles["diagram-wrap"]}>
              <div className={styles["diagram-canvas"]} data-diagram-id="d0">
                <MermaidDiagram chart={DIAGRAM_0} theme="base" themeVariables={THEME_VARS} />
                <p className={styles["diagram-fallback"]}>
                  {
                    "図解（1.2 リリースの流れ）を表示するには JavaScript を有効にし、Mermaid ライブラリを読み込める環境で開いてください。"
                  }
                </p>
              </div>
            </div>
            <h3 id="sec-1-1-3-carbon-の-強み-を3行で">{"1.3 Carbon の「強み」を3行で"}</h3>
            <ol>
              {" "}
              <li>
                {" "}
                <strong>{"長期（ロングホライズン）の自律作業"}</strong>
                {
                  ": Google社内では、数日にわたり行き詰まりを乗り越えて大規模コードベースの根本原因を特定・修正する事例が報告されています "
                }
                <a className={styles.cite} href="#src-S1">
                  {"S1"}
                </a>
                {"。"}
              </li>{" "}
              <li>
                {" "}
                <strong>{"サイバーセキュリティ"}</strong>
                {": 脆弱性の発見・悪用検証・修正の各段階で最先端の成績を主張しています "}
                <a className={styles.cite} href="#src-S1">
                  {"S1"}
                </a>
                <a className={styles.cite} href="#src-S2">
                  {"S2"}
                </a>
                {"。"}
              </li>{" "}
              <li>
                {" "}
                <strong>{"誠実さと範囲遵守"}</strong>
                {
                  ": 根拠のない主張の削減、曖昧さがあるときの確認、スコープ逸脱の抑制を重点的に改善したと説明されています "
                }
                <a className={styles.cite} href="#src-S1">
                  {"S1"}
                </a>
                <a className={styles.cite} href="#src-S2">
                  {"S2"}
                </a>
                {"。"}
              </li>{" "}
            </ol>
          </section>
          <section className={styles.section} id="sec-2">
            <h2 id="sec-2-heading">{"2. 仕様と料金と提供面"}</h2>
            <h3 id="sec-2-2-1-仕様">{"2.1 仕様"}</h3>
            <div className={styles["table-wrap"]}>
              <table>
                <thead>
                  <tr>
                    <th>{"項目"}</th>
                    <th>{"内容"}</th>
                    <th>{"出典"}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>{"モデルID"}</td>
                    <td>
                      {" "}
                      <code>{"gemini-4-carbon"}</code>
                      {"（サイバー向け: "}
                      <code>{"gemini-4-carbon-cyber-permissive"}</code>
                      {"、Fairwind 承認プロジェクトのみ）"}
                    </td>
                    <td>
                      {" "}
                      <a className={styles.cite} href="#src-S5">
                        {"S5"}
                      </a>
                      <a className={styles.cite} href="#src-S6">
                        {"S6"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td>{"ステータス"}</td>
                    <td>{"GA（2026-11-10）。シャットダウン日は未発表"}</td>
                    <td>
                      {" "}
                      <a className={styles.cite} href="#src-S5">
                        {"S5"}
                      </a>
                      <a className={styles.cite} href="#src-S32">
                        {"S32"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td>{"コンテキスト"}</td>
                    <td>
                      {"入力・思考・出力で共有する "}
                      <strong>{"1,048,576 トークン"}</strong>
                    </td>
                    <td>
                      {" "}
                      <a className={styles.cite} href="#src-S3">
                        {"S3"}
                      </a>
                      <a className={styles.cite} href="#src-S31">
                        {"S31"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td>{"出力上限（1セグメント / long decode）"}</td>
                    <td>
                      {"フォアグラウンドの1セグメント上限は非ストリーミングで "}
                      <strong>{"32,768 トークン"}</strong>
                      {"、ストリーミングで "}
                      <strong>{"65,536 トークン"}</strong>
                      {
                        "。これを超える出力は long decode を使い、対応 SDK は自動継続（automatic continuation）で複数セグメントを連結可能。代替としてバックグラウンド実行（"
                      }
                      <code>{"background=True"}</code>
                      {"）も使える"}
                    </td>
                    <td>
                      {" "}
                      <a className={styles.cite} href="#src-S6">
                        {"S6"}
                      </a>
                      <a className={styles.cite} href="#src-S31">
                        {"S31"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td>{"入力モダリティ"}</td>
                    <td>
                      {
                        "テキスト、画像、音声、動画（Gemini API では PDF やコードも直接入力可）。出力はテキスト"
                      }
                    </td>
                    <td>
                      {" "}
                      <a className={styles.cite} href="#src-S3">
                        {"S3"}
                      </a>
                      <a className={styles.cite} href="#src-S5">
                        {"S5"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td>{"思考レベル"}</td>
                    <td>
                      {" "}
                      <code>{"low"}</code>
                      {" / "}
                      <code>{"medium"}</code>
                      {"（既定）/ "}
                      <code>{"high"}</code>
                      {"。"}
                      <strong>
                        <code>{"xhigh"}</code>
                        {" は非対応"}
                      </strong>{" "}
                    </td>
                    <td>
                      {" "}
                      <a className={styles.cite} href="#src-S31">
                        {"S31"}
                      </a>
                      <a className={styles.cite} href="#src-S36">
                        {"S36"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td>{"対応機能"}</td>
                    <td>
                      {"Thinking、システム指示、構造化出力、"}
                      <strong>{"暗黙的キャッシュ"}</strong>
                      {"、エージェント的な動画理解"}
                    </td>
                    <td>
                      {" "}
                      <a className={styles.cite} href="#src-S5">
                        {"S5"}
                      </a>
                      <a className={styles.cite} href="#src-S31">
                        {"S31"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td>{"非対応"}</td>
                    <td>
                      {" "}
                      <strong>{"明示的コンテキストキャッシュ"}</strong>
                      {"（"}
                      <code>{"cachedContents"}</code>
                      {"）、RAG Engine、チューニング、Gemini Live API（提供面により異なる）"}
                    </td>
                    <td>
                      {" "}
                      <a className={styles.cite} href="#src-S5">
                        {"S5"}
                      </a>
                      <a className={styles.cite} href="#src-S31">
                        {"S31"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td>{"対応API"}</td>
                    <td>{"Interactions API、GenerateContent、Count Tokens、Chat Completions"}</td>
                    <td>
                      <a className={styles.cite} href="#src-S5">
                        {"S5"}
                      </a>
                    </td>
                  </tr>
                  <tr>
                    <td>{"無料枠"}</td>
                    <td>
                      <strong>{"なし"}</strong>
                      {"（有料枠のみ）"}
                    </td>
                    <td>
                      <a className={styles.cite} href="#src-S31">
                        {"S31"}
                      </a>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <h3 id="sec-2-2-2-料金-2026年12月1日以降の標準価格">
              {"2.2 料金（2026年12月1日以降の標準価格）"}
            </h3>
            <div className={styles["table-wrap"]}>
              <table>
                <thead>
                  <tr>
                    <th>{"モード"}</th>
                    <th>{"入力"}</th>
                    <th>{"キャッシュ入力"}</th>
                    <th>{"出力（思考トークンを含む）"}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>{"Standard"}</td>
                    <td>{"$4.00"}</td>
                    <td>{"$0.20"}</td>
                    <td>{"$20.00"}</td>
                  </tr>
                  <tr>
                    <td>{"Batch / Flex"}</td>
                    <td>{"$2.00"}</td>
                    <td>{"$0.10"}</td>
                    <td>{"$10.00"}</td>
                  </tr>
                  <tr>
                    <td>{"Priority"}</td>
                    <td>{"$7.20"}</td>
                    <td>{"$0.36"}</td>
                    <td>{"$36.00"}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p>
              {"出典: "}
              <a className={styles.cite} href="#src-S31">
                {"S31"}
              </a>
              {"（価格は100万トークンあたり USD）。"}
            </p>
            <ul>
              {" "}
              <li>
                {"導入価格（入力 $2 / 出力 $10）は "}
                <strong>{"11月30日で終了"}</strong>
                {" しました。11月の検証で得たコスト感は、そのままでは12月の請求と合いません "}
                <a className={styles.cite} href="#src-S2">
                  {"S2"}
                </a>
                <a className={styles.cite} href="#src-S31">
                  {"S31"}
                </a>
                {"。"}
              </li>{" "}
              <li>
                {"キャッシュ入力は95%割引ですが、"}
                <strong>{"暗黙的キャッシュのみ"}</strong>
                {" です。暗黙的キャッシュは4,096トークン以上のプロンプトで既定で有効になります "}
                <a className={styles.cite} href="#src-S31">
                  {"S31"}
                </a>
                {"。"}
              </li>{" "}
              <li>
                {"Google 検索によるグラウンディングは、"}
                <strong>{"検索クエリ単位"}</strong>
                {
                  "でカウント・課金されます（月5,000検索クエリまで無料・Gemini 3 以降のモデルで共有、それ以降は1,000検索クエリあたり $14、1日あたり1,500検索クエリの上限）。1回の Gemini リクエスト内で複数の検索クエリを実行した場合は、クエリごとに1件として課金対象になります "
                }
                <a className={styles.cite} href="#src-S31">
                  {"S31"}
                </a>
                {"。"}
              </li>{" "}
              <li>
                {" "}
                <strong>{"課金されるのは、モデルが処理したすべてのトークン"}</strong>
                {
                  " です。思考トークンに加え、グラウンディング利用時の内部ツール指示や関数宣言も含まれます "
                }
                <a className={styles.cite} href="#src-S31">
                  {"S31"}
                </a>
                {"。"}
              </li>{" "}
            </ul>
            <h3 id="sec-2-2-3-どこで使えるか">{"2.3 どこで使えるか"}</h3>
            <div className={styles["table-wrap"]}>
              <table>
                <thead>
                  <tr>
                    <th>{"対象"}</th>
                    <th>{"入口"}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>{"開発者"}</td>
                    <td>{"Gemini API 有料枠（Google AI Studio、Android Studio）"}</td>
                  </tr>
                  <tr>
                    <td>{"企業"}</td>
                    <td>{"Gemini for business、Agent Platform、Antigravity、CodeMender"}</td>
                  </tr>
                  <tr>
                    <td>{"一般ユーザー"}</td>
                    <td>{"Google AI Ultra 加入者向けに Gemini アプリ、AI Mode、Antigravity"}</td>
                  </tr>
                  <tr>
                    <td>{"研究者"}</td>
                    <td>{"申請制で Antigravity の最上位利用枠を6か月無償（順次受け入れ）"}</td>
                  </tr>
                  <tr>
                    <td>{"サイバー防御"}</td>
                    <td>
                      {"Fairwind Program に申請（"}
                      <code>{"cyber"}</code>
                      {" 版）"}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p>
              {"出典: "}
              <a className={styles.cite} href="#src-S2">
                {"S2"}
              </a>
              <a className={styles.cite} href="#src-S3">
                {"S3"}
              </a>
              <a className={styles.cite} href="#src-S36">
                {"S36"}
              </a>
              {"。Neon は Pro と Ultra、Carbon は Ultra が対象です "}
              <a className={styles.cite} href="#src-S36">
                {"S36"}
              </a>
              {"。"}
            </p>
          </section>
          <section className={styles.section} id="sec-3">
            <h2 id="sec-3-heading">{"3. 性能をどう読むか"}</h2>
            <h3 id="sec-3-3-1-google-が公表している主な数値-公式">
              {"3.1 Google が公表している主な数値（公式）"}
            </h3>
            <div className={styles["table-wrap"]}>
              <table>
                <thead>
                  <tr>
                    <th>{"領域"}</th>
                    <th>{"指標"}</th>
                    <th>{"結果"}</th>
                    <th>{"出典"}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>{"脆弱性発見"}</td>
                    <td>{"SEC-bench Pro"}</td>
                    <td>{"88.2%"}</td>
                    <td>
                      <a className={styles.cite} href="#src-S1">
                        {"S1"}
                      </a>
                    </td>
                  </tr>
                  <tr>
                    <td>{"脆弱性の悪用検証"}</td>
                    <td>{"ExploitGym"}</td>
                    <td>{"54.8%"}</td>
                    <td>
                      <a className={styles.cite} href="#src-S1">
                        {"S1"}
                      </a>
                    </td>
                  </tr>
                  <tr>
                    <td>{"修正（パッチ）"}</td>
                    <td>{"CWE-bench"}</td>
                    <td>{"71.0%"}</td>
                    <td>
                      <a className={styles.cite} href="#src-S1">
                        {"S1"}
                      </a>
                    </td>
                  </tr>
                  <tr>
                    <td>{"Web開発"}</td>
                    <td>{"WebDev Arena"}</td>
                    <td>{"+89 Elo で 4位（1768）"}</td>
                    <td>
                      <a className={styles.cite} href="#src-S1">
                        {"S1"}
                      </a>
                    </td>
                  </tr>
                  <tr>
                    <td>{"不正行為抑制"}</td>
                    <td>{"Terminal-Bench 4.0"}</td>
                    <td>{"成功した不正 0.0%、試行 0.4%"}</td>
                    <td>
                      <a className={styles.cite} href="#src-S1">
                        {"S1"}
                      </a>
                    </td>
                  </tr>
                  <tr>
                    <td>{"プロンプトインジェクション"}</td>
                    <td>{"Gray Swan IPI"}</td>
                    <td>{"攻撃成功率 0.0%（Argon は 0.7%）"}</td>
                    <td>
                      <a className={styles.cite} href="#src-S1">
                        {"S1"}
                      </a>
                    </td>
                  </tr>
                  <tr>
                    <td>{"根拠のない主張"}</td>
                    <td>{"社内テスト"}</td>
                    <td>{"Argon 比で約半減"}</td>
                    <td>
                      <a className={styles.cite} href="#src-S1">
                        {"S1"}
                      </a>
                    </td>
                  </tr>
                  <tr>
                    <td>{"過剰実行 / 過少実行"}</td>
                    <td>{"社内テスト"}</td>
                    <td>{"それぞれ 26% / 29% 削減"}</td>
                    <td>
                      <a className={styles.cite} href="#src-S1">
                        {"S1"}
                      </a>
                    </td>
                  </tr>
                  <tr>
                    <td>{"エージェント誠実性"}</td>
                    <td>{"375タスク"}</td>
                    <td>{"合格率 92%（Argon は 70%）"}</td>
                    <td>
                      <a className={styles.cite} href="#src-S2">
                        {"S2"}
                      </a>
                    </td>
                  </tr>
                  <tr>
                    <td>{"実務ベンチ"}</td>
                    <td>{"CursorBench 4.0、Perplexity WANDR、Zapier AutomationBench"}</td>
                    <td>
                      {"発表時点で1位、次点の外部モデルよりタスク当たりコストが2倍以上低いと主張"}
                    </td>
                    <td>
                      <a className={styles.cite} href="#src-S2">
                        {"S2"}
                      </a>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <blockquote>
              {" "}
              <p>
                {" "}
                <strong>{"読み方の注意"}</strong>
                {": 多くは Google 自身の測定です。サイバー系は "}
                <strong>{"ガードレールなしの条件"}</strong>
                {" で評価されたと明記されています "}
                <a className={styles.cite} href="#src-S1">
                  {"S1"}
                </a>
                {
                  "。また Neon の発表では、Zapier AutomationBench で Neon（56.3%）が1位とされており、Carbon が発表時に主張した「1位」は11月18日以降は当てはまりません "
                }
                <a className={styles.cite} href="#src-S34">
                  {"S34"}
                </a>
                {"。"}
              </p>{" "}
            </blockquote>
            <h3 id="sec-3-3-2-独立評価の見え方">{"3.2 独立評価の見え方"}</h3>
            <div className={styles["table-wrap"]}>
              <table>
                <thead>
                  <tr>
                    <th>{"評価者"}</th>
                    <th>{"観測値"}</th>
                    <th>{"メモ"}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>{"Artificial Analysis（Intelligence Index v5）"}</td>
                    <td>
                      {"発表時 59 で首位。その後の報告では 58〜60 の範囲。Neon は xhigh で 61"}
                    </td>
                    <td>
                      {"順位は時期と設定で変わる。引用時は日付と設定を添える "}
                      <a className={styles.cite} href="#src-S14">
                        {"S14"}
                      </a>
                      <a className={styles.cite} href="#src-S17">
                        {"S17"}
                      </a>
                      <a className={styles.cite} href="#src-S35">
                        {"S35"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td>{"Artificial Analysis（Coding Agent Index）"}</td>
                    <td>{"Antigravity CLI 利用で 59（Claude Code + Opus 5.5 は 62）"}</td>
                    <td>
                      {"コーディングエージェントでは首位ではない "}
                      <a className={styles.cite} href="#src-S14">
                        {"S14"}
                      </a>
                      <a className={styles.cite} href="#src-S26">
                        {"S26"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td>{"Artificial Analysis（AA-Omniscience）"}</td>
                    <td>
                      {"正答率は Argon より約10ポイント向上。一方で "}
                      <strong>{"幻覚率は 4% から 11% に上昇"}</strong>{" "}
                    </td>
                    <td>
                      {"それでも全モデル中2番目に低い水準 "}
                      <a className={styles.cite} href="#src-S16">
                        {"S16"}
                      </a>
                      <a className={styles.cite} href="#src-S26">
                        {"S26"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td>{"ARC Prize / Vals AI / Arena"}</td>
                    <td>{"項目により首位〜上位。ARC-AGI-3 では差を付けられたとの報告"}</td>
                    <td>
                      {"二次情報経由。一次ページで再確認 "}
                      <a className={styles.cite} href="#src-S17">
                        {"S17"}
                      </a>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <h3 id="sec-3-3-3-速度と冗長性-開発者の実測を含む">
              {"3.3 速度と冗長性（開発者の実測を含む）"}
            </h3>
            <p>
              {
                "Simon Willison が同一プロンプトで測った実例（11月10日、導入価格 $2 / $10 での金額）です "
              }
              <a className={styles.cite} href="#src-S11">
                {"S11"}
              </a>
              <a className={styles.cite} href="#src-S35">
                {"S35"}
              </a>
              {"。"}
            </p>
            <div className={styles["table-wrap"]}>
              <table>
                <thead>
                  <tr>
                    <th>{"thinking_level"}</th>
                    <th>{"出力トークン"}</th>
                    <th>{"所要時間"}</th>
                    <th>{"当時の費用"}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>
                      <code>{"low"}</code>
                    </td>
                    <td>{"9,153"}</td>
                    <td>{"約1分34秒"}</td>
                    <td>{"9.16セント"}</td>
                  </tr>
                  <tr>
                    <td>
                      <code>{"medium"}</code>
                    </td>
                    <td>{"11,020"}</td>
                    <td>{"約1分53秒"}</td>
                    <td>{"11.03セント"}</td>
                  </tr>
                  <tr>
                    <td>
                      <code>{"high"}</code>
                    </td>
                    <td>{"20,305"}</td>
                    <td>{"約4分11秒"}</td>
                    <td>{"20.31セント"}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <ul>
              {" "}
              <li>
                {"単純なイラスト生成でも "}
                <code>{"high"}</code>
                {" では約2万トークン、4分超を使っています。"}
                <strong>
                  {"12月以降は単価が2倍なので、同じ処理は約2倍の金額になります。"}
                </strong>{" "}
              </li>{" "}
              <li>
                {
                  "Google の比較スライドでは、速度評価は Carbon が最も低く（5段階中2）、Neon は3.5とされています "
                }
                <a className={styles.cite} href="#src-S35">
                  {"S35"}
                </a>
                {"。"}
              </li>{" "}
              <li>
                {
                  "Artificial Analysis のデータでは、出力速度は計測により80〜96トークン/秒、High での最初の回答トークンまでの時間は1分超と報告されています "
                }
                <a className={styles.cite} href="#src-S15">
                  {"S15"}
                </a>
                <a className={styles.cite} href="#src-S17">
                  {"S17"}
                </a>
                {"。"}
              </li>{" "}
              <li>
                {
                  "Hacker News では「待ち時間が長く実用になりにくい」という報告と、「未完成の論文に他モデルが見落とした指摘をくれた」という肯定的な報告が混在しています "
                }
                <a className={styles.cite} href="#src-S17">
                  {"S17"}
                </a>
                <a className={styles.cite} href="#src-S28">
                  {"S28"}
                </a>
                {"。"}
              </li>{" "}
            </ul>
            <h3 id="sec-3-3-4-読み取りのまとめ">{"3.4 読み取りのまとめ"}</h3>
            <div className={styles["diagram-wrap"]}>
              <div className={styles["diagram-canvas"]} data-diagram-id="d1">
                <MermaidDiagram chart={DIAGRAM_1} theme="base" themeVariables={THEME_VARS} />
                <p className={styles["diagram-fallback"]}>
                  {
                    "図解（3.4 読み取りのまとめ）を表示するには JavaScript を有効にし、Mermaid ライブラリを読み込める環境で開いてください。"
                  }
                </p>
              </div>
            </div>
          </section>
          <section className={styles.section} id="sec-4">
            <h2 id="sec-4-heading">{"4. モデル選定"}</h2>
            <h3 id="sec-4-4-1-判断フロー">{"4.1 判断フロー"}</h3>
            <div className={styles["diagram-wrap"]}>
              <div className={styles["diagram-canvas"]} data-diagram-id="d2">
                <MermaidDiagram chart={DIAGRAM_2} theme="base" themeVariables={THEME_VARS} />
                <p className={styles["diagram-fallback"]}>
                  {
                    "図解（4.1 判断フロー）を表示するには JavaScript を有効にし、Mermaid ライブラリを読み込める環境で開いてください。"
                  }
                </p>
              </div>
            </div>
            <h3 id="sec-4-4-2-neon-と-carbon-の使い分け早見表">
              {"4.2 Neon と Carbon の使い分け早見表"}
            </h3>
            <div className={styles["table-wrap"]}>
              <table>
                <thead>
                  <tr>
                    <th>{"観点"}</th>
                    <th>{"Neon"}</th>
                    <th>{"Carbon"}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>{"位置づけ"}</td>
                    <td>{"フロンティア級の知能と速い完了時間"}</td>
                    <td>{"推論の深さの限界に挑む"}</td>
                  </tr>
                  <tr>
                    <td>{"価格（標準）"}</td>
                    <td>{"$3 / $15"}</td>
                    <td>{"$4 / $20"}</td>
                  </tr>
                  <tr>
                    <td>{"思考レベル"}</td>
                    <td>
                      {" "}
                      <code>{"low"}</code>
                      {" / "}
                      <code>{"medium"}</code>
                      {" / "}
                      <code>{"high"}</code>
                      {"（既定）/ "}
                      <code>{"xhigh"}</code>{" "}
                    </td>
                    <td>
                      <code>{"low"}</code>
                      {" / "}
                      <code>{"medium"}</code>
                      {"（既定）/ "}
                      <code>{"high"}</code>
                    </td>
                  </tr>
                  <tr>
                    <td>{"1タスクのコスト"}</td>
                    <td>
                      {"既定の "}
                      <code>{"high"}</code>
                      {" で Carbon より32%低いと Google が主張 "}
                      <a className={styles.cite} href="#src-S34">
                        {"S34"}
                      </a>{" "}
                    </td>
                    <td>{"基準"}</td>
                  </tr>
                  <tr>
                    <td>{"速度"}</td>
                    <td>{"速い（5段階で3.5）"}</td>
                    <td>
                      {"遅い傾向（5段階で2）"}
                      <a className={styles.cite} href="#src-S35">
                        {"S35"}
                      </a>
                    </td>
                  </tr>
                  <tr>
                    <td>{"幻覚率（AA-Omniscience）"}</td>
                    <td>{"－"}</td>
                    <td>{"11%"}</td>
                  </tr>
                  <tr>
                    <td>{"向く仕事"}</td>
                    <td>{"複雑なコーディング、分析、本番の業務フロー"}</td>
                    <td>
                      {
                        "複雑な根本原因分析、アーキテクチャ設計、密なマルチモーダル統合、科学的証明、セキュリティ監査 "
                      }
                      <a className={styles.cite} href="#src-S31">
                        {"S31"}
                      </a>{" "}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <h3 id="sec-4-4-3-2段構え-が基本戦略">{"4.3 「2段構え」が基本戦略"}</h3>
            <p>
              {"Google の開発者ガイドは、"}
              <strong>
                {"Carbon を計画・調整・最終検証に、実装の並列スライスを軽量モデルに委譲する"}
              </strong>
              {" 構成を推奨しています "}
              <a className={styles.cite} href="#src-S3">
                {"S3"}
              </a>
              <a className={styles.cite} href="#src-S4">
                {"S4"}
              </a>
              {
                "。Philipp Schmid（Google AI Studio）も、アーキテクチャとコードレビューに Carbon、並列編集に 3.8 Flash を当てる使い方を紹介しています "
              }
              <a className={styles.cite} href="#src-S10">
                {"S10"}
              </a>
              {"。"}
            </p>
            <blockquote>
              {" "}
              <p>
                {" "}
                <strong>{"更新点"}</strong>
                {
                  ": 開発者ガイドの委譲先には Argon が挙げられていましたが、Argon は12月15日で Carbon にルーティングされます。委譲先は Hydrogen や Neon に置き換える設計が安全です（編集者の推奨）。Antigravity の Orchestrator も、Hydrogen と Carbon を組み合わせる構成です "
                }
                <a className={styles.cite} href="#src-S19">
                  {"S19"}
                </a>
                {"。"}
              </p>{" "}
            </blockquote>
          </section>
          <section className={styles.section} id="sec-5">
            <h2 id="sec-5-heading">{"5. 最初のAPI呼び出し"}</h2>
            <h3 id="sec-5-5-1-前提">{"5.1 前提"}</h3>
            <ul>
              {" "}
              <li>
                {"SDK は最新版へ。Interactions API の自動継続を使うには、Python "}
                <code>{"google-genai"}</code>
                {" 2.34.0 以上、JS/TS "}
                <code>{"@google/genai"}</code>
                {" 2.32.0 以上、Go 1.77.0 以上、Java 1.80.0 以上が目安です "}
                <a className={styles.cite} href="#src-S6">
                  {"S6"}
                </a>
                {"。"}
              </li>{" "}
              <li>
                {"公式の最新クイックスタートは "}
                <strong>{"Interactions API"}</strong>
                {" です。GenerateContent も引き続き使えます "}
                <a className={styles.cite} href="#src-S5">
                  {"S5"}
                </a>
                <a className={styles.cite} href="#src-S31">
                  {"S31"}
                </a>
                {"。"}
              </li>{" "}
            </ul>
            <h3 id="sec-5-5-2-python-interactions-api・公式クイックスタート">
              {"5.2 Python（Interactions API・公式クイックスタート）"}
            </h3>
            <pre data-testid="code-block">
              <code className="language-python hljs">
                <span className={styles.codeLine}>
                  <span className="hljs-keyword">{"from"}</span>
                  {" google "}
                  <span className="hljs-keyword">{"import"}</span>
                  {" genai"}
                </span>
                {"\n"}
                <span className={styles.codeLine}></span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"client = genai.Client()  "}
                  <span className="hljs-comment">{"# 環境変数 GEMINI_API_KEY を使用"}</span>
                </span>
                {"\n"}
                <span className={styles.codeLine}></span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"interaction = client.interactions.create("}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"    model="}
                  <span className="hljs-string">{'"gemini-4-carbon"'}</span>
                  {","}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"    "}
                  <span className="hljs-built_in">{"input"}</span>
                  {"="}
                  <span className="hljs-string">
                    {
                      '"決済APIのリトライ時に発生する競合状態を調査し、根本原因と修正案を示してください。"'
                    }
                  </span>
                  {","}
                </span>
                {"\n"}
                <span className={styles.codeLine}>{"    generation_config={"}</span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"        "}
                  <span className="hljs-string">{'"thinking_level"'}</span>
                  {": "}
                  <span className="hljs-string">{'"medium"'}</span>
                  {",  "}
                  <span className="hljs-comment">{"# 既定。Interactions API では小文字"}</span>
                </span>
                {"\n"}
                <span className={styles.codeLine}>{"    },"}</span>
                {"\n"}
                <span className={styles.codeLine}>{")"}</span>
                {"\n"}
                <span className={styles.codeLine}></span>
                {"\n"}
                <span className={styles.codeLine}>
                  <span className="hljs-built_in">{"print"}</span>
                  {"(interaction.output_text)"}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  <span className="hljs-built_in">{"print"}</span>
                  {"(interaction.usage)  "}
                  <span className="hljs-comment">
                    {"# 思考トークンも課金対象なので必ず記録する"}
                  </span>
                </span>
                {"\n"}
                <span className={styles.codeLine}></span>
              </code>
            </pre>
            <h3 id="sec-5-5-3-python-generatecontent">{"5.3 Python（GenerateContent）"}</h3>
            <pre data-testid="code-block">
              <code className="language-python hljs">
                <span className={styles.codeLine}>
                  <span className="hljs-keyword">{"from"}</span>
                  {" google "}
                  <span className="hljs-keyword">{"import"}</span>
                  {" genai"}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  <span className="hljs-keyword">{"from"}</span>
                  {" google.genai "}
                  <span className="hljs-keyword">{"import"}</span>
                  {" types"}
                </span>
                {"\n"}
                <span className={styles.codeLine}></span>
                {"\n"}
                <span className={styles.codeLine}>{"client = genai.Client()"}</span>
                {"\n"}
                <span className={styles.codeLine}></span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"response = client.models.generate_content("}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"    model="}
                  <span className="hljs-string">{'"gemini-4-carbon"'}</span>
                  {","}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"    contents="}
                  <span className="hljs-string">
                    {
                      '"このリポジトリの認証フローの競合状態を調査し、根本原因と修正案を示してください。"'
                    }
                  </span>
                  {","}
                </span>
                {"\n"}
                <span className={styles.codeLine}>{"    config=types.GenerateContentConfig("}</span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"        thinking_config=types.ThinkingConfig(thinking_level="}
                  <span className="hljs-string">{'"medium"'}</span>
                  {"),"}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"        "}
                  <span className="hljs-comment">
                    {"# temperature / top_p / top_k は指定しない（無視される）"}
                  </span>
                </span>
                {"\n"}
                <span className={styles.codeLine}>{"    ),"}</span>
                {"\n"}
                <span className={styles.codeLine}>{")"}</span>
                {"\n"}
                <span className={styles.codeLine}></span>
                {"\n"}
                <span className={styles.codeLine}>
                  <span className="hljs-built_in">{"print"}</span>
                  {"(response.text)"}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  <span className="hljs-built_in">{"print"}</span>
                  {"(response.usage_metadata)"}
                </span>
                {"\n"}
                <span className={styles.codeLine}></span>
              </code>
            </pre>
            <blockquote>
              {" "}
              <p>
                {
                  "Gen AI SDK の引数名は更新されます。GenerateContent 側の書き方は、実装前に公式ドキュメントで確認してください。"
                }
              </p>{" "}
            </blockquote>
            <h3 id="sec-5-5-4-チェックポイント">{"5.4 チェックポイント"}</h3>
            <div className={styles["table-wrap"]}>
              <table>
                <thead>
                  <tr>
                    <th>{"項目"}</th>
                    <th>{"推奨"}</th>
                    <th>{"理由"}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>
                      <code>{"thinking_level"}</code>
                    </td>
                    <td>
                      {"まず "}
                      <code>{"medium"}</code>
                    </td>
                    <td>
                      {"既定値。Schmid も「ほぼすべてに medium を使う」と述べている "}
                      <a className={styles.cite} href="#src-S10">
                        {"S10"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td>
                      <code>{"max_output_tokens"}</code>
                    </td>
                    <td>
                      {
                        "32,768 以上（1セグメント上限は非ストリーミング 32,768 / ストリーミング 65,536）"
                      }
                    </td>
                    <td>
                      {
                        "思考と出力の合計の上限。低すぎると回答が途中で切れる。セグメント上限超は long decode（SDK 自動継続または "
                      }
                      <code>{"background=True"}</code>
                      {"）で対応 "}
                      <a className={styles.cite} href="#src-S6">
                        {"S6"}
                      </a>
                      <a className={styles.cite} href="#src-S31">
                        {"S31"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td>{"HTTP タイムアウト"}</td>
                    <td>
                      {"15分以上、または "}
                      <code>{"background=True"}</code>
                    </td>
                    <td>
                      {"難しいプロンプトは数分かかる "}
                      <a className={styles.cite} href="#src-S31">
                        {"S31"}
                      </a>
                    </td>
                  </tr>
                  <tr>
                    <td>
                      <code>{"temperature"}</code>
                      {" など"}
                    </td>
                    <td>{"指定しない"}</td>
                    <td>
                      {"渡しても無視される "}
                      <a className={styles.cite} href="#src-S31">
                        {"S31"}
                      </a>
                    </td>
                  </tr>
                  <tr>
                    <td>{"会話状態"}</td>
                    <td>
                      {"サーバー側で保持し "}
                      <code>{"previous_interaction_id"}</code>
                      {" を使う"}
                    </td>
                    <td>
                      {"マルチターンと関数呼び出しの推奨方式 "}
                      <a className={styles.cite} href="#src-S31">
                        {"S31"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td>{"使用量の記録"}</td>
                    <td>{"毎回保存"}</td>
                    <td>
                      {"思考トークンも含め全トークンが課金される "}
                      <a className={styles.cite} href="#src-S31">
                        {"S31"}
                      </a>{" "}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>
          <section className={styles.section} id="sec-6">
            <h2 id="sec-6-heading">{"6. thinking_levelの設計"}</h2>
            <p>
              {" "}
              <code>{"thinking_level"}</code>
              {" は "}
              <strong>{"品質・遅延・トークン消費を決める最大のつまみ"}</strong>
              {" です。Carbon は "}
              <code>{"low"}</code>
              {" / "}
              <code>{"medium"}</code>
              {" / "}
              <code>{"high"}</code>
              {" の3段階で、"}
              <code>{"xhigh"}</code>
              {" はありません "}
              <a className={styles.cite} href="#src-S31">
                {"S31"}
              </a>
              <a className={styles.cite} href="#src-S36">
                {"S36"}
              </a>
              {"。"}
            </p>
            <h3 id="sec-6-6-1-公式の目安">{"6.1 公式の目安"}</h3>
            <div className={styles["table-wrap"]}>
              <table>
                <thead>
                  <tr>
                    <th>{"レベル"}</th>
                    <th>{"トークン消費"}</th>
                    <th>{"使いどころ（公式）"}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>
                      <code>{"low"}</code>
                    </td>
                    <td>{"最少、最短の遅延"}</td>
                    <td>
                      {
                        "単純なタスクとコスト重視の作業。軽い思考で足りる分析・執筆。難しいタスクでは品質が落ちることがある"
                      }
                    </td>
                  </tr>
                  <tr>
                    <td>
                      <code>{"medium"}</code>
                      {"（既定）"}
                    </td>
                    <td>{"バランス"}</td>
                    <td>{"複雑なコードやエージェント用途を含む大半のタスクに推奨"}</td>
                  </tr>
                  <tr>
                    <td>
                      <code>{"high"}</code>
                    </td>
                    <td>{"最多、最初のトークンまでが最も遅い"}</td>
                    <td>
                      {
                        "複雑な推論、高度な数学・科学、最難関のコード・エージェントタスク。長い出力には long decode と併用"
                      }
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p>
              {"出典: "}
              <a className={styles.cite} href="#src-S31">
                {"S31"}
              </a>
              {"。Google は "}
              <strong>
                {"「3つのレベルすべてで評価を走らせ、品質基準を満たす最も低いレベルを選ぶ」"}
              </strong>
              {" ことを推奨しています。"}
            </p>
            <h3 id="sec-6-6-2-選び方のフロー">{"6.2 選び方のフロー"}</h3>
            <div className={styles["diagram-wrap"]}>
              <div className={styles["diagram-canvas"]} data-diagram-id="d3">
                <MermaidDiagram chart={DIAGRAM_3} theme="base" themeVariables={THEME_VARS} />
                <p className={styles["diagram-fallback"]}>
                  {
                    "図解（6.2 選び方のフロー）を表示するには JavaScript を有効にし、Mermaid ライブラリを読み込める環境で開いてください。"
                  }
                </p>
              </div>
            </div>
            <h3 id="sec-6-6-3-思考トークンの落とし穴">{"6.3 思考トークンの落とし穴"}</h3>
            <ul>
              {" "}
              <li>
                {"課金は "}
                <strong>{"思考トークンを含む出力トークン"}</strong>
                {" に対して行われます "}
                <a className={styles.cite} href="#src-S31">
                  {"S31"}
                </a>
                {"。Willison の実測のとおり、"}
                <code>{"high"}</code>
                {" は "}
                <code>{"medium"}</code>
                {" の約2倍のトークンを使うことがあります "}
                <a className={styles.cite} href="#src-S11">
                  {"S11"}
                </a>
                {"。"}
              </li>{" "}
              <li>
                {
                  "古いアプリで出力上限を32K未満にしていると、Carbon は思考に上限の多くを使うため回答が切れます。"
                }
                <strong>{"32,768以上に引き上げる"}</strong>
                {" か、思考レベルを下げてください "}
                <a className={styles.cite} href="#src-S31">
                  {"S31"}
                </a>
                {"。"}
              </li>{" "}
            </ul>
          </section>
          <section className={styles.section} id="sec-7">
            <h2 id="sec-7-heading">{"7. 長い出力と長時間タスク"}</h2>
            <h3 id="sec-7-7-1-統合された-100万トークン枠">{"7.1 統合された 100万トークン枠"}</h3>
            <p>
              {"Carbon（と Neon、Hydrogen）では、入力・思考・出力が "}
              <strong>{"1つの 1,048,576 トークン枠を共有"}</strong>
              {
                " します。Carbon のフォアグラウンド呼び出しにおける1セグメントあたりの上限は、非ストリーミングで "
              }
              <strong>{"32,768 トークン"}</strong>
              {"、ストリーミングで "}
              <strong>{"65,536 トークン"}</strong>
              {" です。このセグメント上限を超える出力では "}
              <strong>{"long decode"}</strong>
              {
                " を使い、対応 SDK であれば自動継続（automatic continuation）によって複数の継続セグメントを連結して返せます。代替として、サーバー側で継続ホップを回すバックグラウンド実行（"
              }
              <code>{"background=True"}</code>
              {"）も利用できます "}
              <a className={styles.cite} href="#src-S3">
                {"S3"}
              </a>
              <a className={styles.cite} href="#src-S6">
                {"S6"}
              </a>
              <a className={styles.cite} href="#src-S31">
                {"S31"}
              </a>
              {"。"}
            </p>
            <h3 id="sec-7-7-2-interactions-api-での-long-decode-公式の推奨手順">
              {"7.2 long decode の仕組みと実行方式（自動継続とバックグラウンド実行）"}
            </h3>
            <p>
              {
                "1セグメント上限（非ストリーミング 32,768 トークン / ストリーミング 65,536 トークン）を超える "
              }
              <code>{"max_output_tokens"}</code>
              {
                " を指定すると、モデルは継続トークン付きの複数セグメントで生成します。対応 SDK（Python "
              }
              <code>{"google-genai"}</code>
              {" 2.34.0 以上、JS/TS "}
              <code>{"@google/genai"}</code>
              {" 2.32.0 以上など）では"}
              <strong>{"自動継続（automatic continuation）"}</strong>
              {
                "により、フォアグラウンド呼び出しでも継続セグメントを自動的に連結できます（S6 の Long decode examples）。代替として、長時間接続を維持したくない場合は Interactions API の"
              }
              <strong>
                {"バックグラウンド実行（"}
                <code>{"background=True"}</code>
                {"）"}
              </strong>
              {"を使うと、サーバー側が継続ホップを回し、モデルが終わるか "}
              <code>{"max_output_tokens"}</code>
              {" に達するまで非同期で進められます "}
              <a className={styles.cite} href="#src-S6">
                {"S6"}
              </a>
              <a className={styles.cite} href="#src-S31">
                {"S31"}
              </a>
              {"。"}
            </p>
            <pre data-testid="code-block">
              <code className="language-python hljs">
                <span className={styles.codeLine}>
                  <span className="hljs-keyword">{"import"}</span>
                  {" time"}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  <span className="hljs-keyword">{"from"}</span>
                  {" google "}
                  <span className="hljs-keyword">{"import"}</span>
                  {" genai"}
                </span>
                {"\n"}
                <span className={styles.codeLine}></span>
                {"\n"}
                <span className={styles.codeLine}>{"client = genai.Client()"}</span>
                {"\n"}
                <span className={styles.codeLine}></span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"interaction = client.interactions.create("}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"    model="}
                  <span className="hljs-string">{'"gemini-4-carbon"'}</span>
                  {","}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"    "}
                  <span className="hljs-built_in">{"input"}</span>
                  {"="}
                  <span className="hljs-string">
                    {'"素数定理の完全で厳密な証明を書いてください。"'}
                  </span>
                  {","}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"    background="}
                  <span className="hljs-literal">{"True"}</span>
                  {","}
                </span>
                {"\n"}
                <span className={styles.codeLine}>{"    generation_config={"}</span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"        "}
                  <span className="hljs-string">{'"max_output_tokens"'}</span>
                  {": "}
                  <span className="hljs-number">{"262144"}</span>
                  {",  "}
                  <span className="hljs-comment">{"# 既定の 65,536 を超える上限を明示"}</span>
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"        "}
                  <span className="hljs-string">{'"thinking_level"'}</span>
                  {": "}
                  <span className="hljs-string">{'"high"'}</span>
                  {","}
                </span>
                {"\n"}
                <span className={styles.codeLine}>{"    },"}</span>
                {"\n"}
                <span className={styles.codeLine}>{")"}</span>
                {"\n"}
                <span className={styles.codeLine}></span>
                {"\n"}
                <span className={styles.codeLine}>
                  <span className="hljs-keyword">{"while"}</span>
                  {" interaction.status "}
                  <span className="hljs-keyword">{"in"}</span>
                  {" ("}
                  <span className="hljs-string">{'"in_progress"'}</span>
                  {", "}
                  <span className="hljs-string">{'"queued"'}</span>
                  {"):"}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"    time.sleep("}
                  <span className="hljs-number">{"5"}</span>
                  {")"}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"    interaction = client.interactions.get("}
                  <span className="hljs-built_in">{"id"}</span>
                  {"=interaction."}
                  <span className="hljs-built_in">{"id"}</span>
                  {")"}
                </span>
                {"\n"}
                <span className={styles.codeLine}></span>
                {"\n"}
                <span className={styles.codeLine}>
                  <span className="hljs-keyword">{"if"}</span>
                  {" interaction.status == "}
                  <span className="hljs-string">{'"incomplete"'}</span>
                  {":"}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"    "}
                  <span className="hljs-keyword">{"raise"}</span>
                  {" RuntimeError("}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"        "}
                  <span className="hljs-string">
                    {'f"Interaction incomplete (id='}
                    <span className="hljs-subst">
                      {"{interaction."}
                      <span className="hljs-built_in">{"id"}</span>
                      {"}"}
                    </span>
                    {'): "'}
                  </span>
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"        "}
                  <span className="hljs-string">
                    {'"continuation_token がある場合は上限を引き上げて明示的に再開してください"'}
                  </span>
                </span>
                {"\n"}
                <span className={styles.codeLine}>{"    )"}</span>
                {"\n"}
                <span className={styles.codeLine}>
                  <span className="hljs-keyword">{"if"}</span>
                  {" interaction.status != "}
                  <span className="hljs-string">{'"completed"'}</span>
                  {":"}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"    "}
                  <span className="hljs-keyword">{"raise"}</span>
                  {" RuntimeError("}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"        "}
                  <span className="hljs-string">
                    {'f"Interaction failed or stopped (status='}
                    <span className="hljs-subst">{"{interaction.status}"}</span>
                    {', "'}
                  </span>
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"        "}
                  <span className="hljs-string">
                    {'f"errors='}
                    <span className="hljs-subst">
                      {"{"}
                      <span className="hljs-built_in">{"getattr"}</span>
                      {"(interaction, "}
                      <span className="hljs-string">{"'errors'"}</span>
                      {", "}
                      <span className="hljs-literal">{"None"}</span>
                      {")}"}
                    </span>
                    {')"'}
                  </span>
                </span>
                {"\n"}
                <span className={styles.codeLine}>{"    )"}</span>
                {"\n"}
                <span className={styles.codeLine}></span>
                {"\n"}
                <span className={styles.codeLine}>
                  <span className="hljs-comment">
                    {
                      "# completed を確認したうえで、ホップごとの model_output ステップをすべて連結する"
                    }
                  </span>
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"text = "}
                  <span className="hljs-string">{'""'}</span>
                  {".join("}
                </span>
                {"\n"}
                <span className={styles.codeLine}>{"    content.text"}</span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"    "}
                  <span className="hljs-keyword">{"for"}</span>
                  {" step "}
                  <span className="hljs-keyword">{"in"}</span>
                  {" interaction.steps"}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"    "}
                  <span className="hljs-keyword">{"if"}</span>
                  {" step."}
                  <span className="hljs-built_in">{"type"}</span>
                  {" == "}
                  <span className="hljs-string">{'"model_output"'}</span>
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"    "}
                  <span className="hljs-keyword">{"for"}</span>
                  {" content "}
                  <span className="hljs-keyword">{"in"}</span>
                  {" step.content"}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"    "}
                  <span className="hljs-keyword">{"if"}</span>
                  {" content."}
                  <span className="hljs-built_in">{"type"}</span>
                  {" == "}
                  <span className="hljs-string">{'"text"'}</span>
                </span>
                {"\n"}
                <span className={styles.codeLine}>{")"}</span>
                {"\n"}
                <span className={styles.codeLine}>
                  <span className="hljs-built_in">{"print"}</span>
                  {"(text)"}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  <span className="hljs-built_in">{"print"}</span>
                  {"("}
                  <span className="hljs-string">{'"Status:"'}</span>
                  {", interaction.status)"}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  <span className="hljs-built_in">{"print"}</span>
                  {"("}
                  <span className="hljs-string">{'"Usage:"'}</span>
                  {", interaction.usage)"}
                </span>
                {"\n"}
                <span className={styles.codeLine}></span>
              </code>
            </pre>
            <div className={styles["table-wrap"]}>
              <table>
                <thead>
                  <tr>
                    <th>{"項目"}</th>
                    <th>{"内容"}</th>
                    <th>{"出典"}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>{"1セグメント上限（フォアグラウンド）"}</td>
                    <td>
                      {"非ストリーミング "}
                      <strong>{"32,768 トークン"}</strong>
                      {" / ストリーミング "}
                      <strong>{"65,536 トークン"}</strong>{" "}
                    </td>
                    <td>
                      {" "}
                      <a className={styles.cite} href="#src-S6">
                        {"S6"}
                      </a>
                      <a className={styles.cite} href="#src-S31">
                        {"S31"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td>{"自動継続（フォアグラウンド）"}</td>
                    <td>
                      {" "}
                      <code>{"max_output_tokens"}</code>
                      {
                        " をセグメント上限超に設定すると、対応 SDK が複数の継続セグメントを自動で連結する"
                      }
                    </td>
                    <td>
                      <a className={styles.cite} href="#src-S6">
                        {"S6"}
                      </a>
                    </td>
                  </tr>
                  <tr>
                    <td>{"バックグラウンド実行（代替）"}</td>
                    <td>
                      {" "}
                      <code>{"background=True"}</code>
                      {" かつ "}
                      <code>{"max_output_tokens"}</code>
                      {" を 65,536 超に設定してサーバー側で非同期に継続する"}
                    </td>
                    <td>
                      <a className={styles.cite} href="#src-S31">
                        {"S31"}
                      </a>
                    </td>
                  </tr>
                  <tr>
                    <td>
                      <strong>{"落とし穴"}</strong>
                    </td>
                    <td>
                      {" "}
                      <code>{"background: true"}</code>
                      {" でも "}
                      <code>{"max_output_tokens"}</code>
                      {" を指定しないと "}
                      <strong>{"65,536（64K）で止まる"}</strong>
                      {
                        "。また自動継続を使わない非ストリーミング呼び出し（REST 直接呼び出しや自動継続無効時）は1セグメント "
                      }
                      <strong>{"32,768"}</strong>
                      {" で止まる"}
                    </td>
                    <td>
                      {" "}
                      <a className={styles.cite} href="#src-S6">
                        {"S6"}
                      </a>
                      <a className={styles.cite} href="#src-S31">
                        {"S31"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td>{"出力の取得"}</td>
                    <td>
                      {
                        "フォアグラウンドの自動継続では SDK が継続セグメントを連結して返す。バックグラウンド実行ではすべての "
                      }
                      <code>{"model_output"}</code>
                      {" ステップのテキストを連結する"}
                    </td>
                    <td>
                      {" "}
                      <a className={styles.cite} href="#src-S6">
                        {"S6"}
                      </a>
                      <a className={styles.cite} href="#src-S31">
                        {"S31"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td>{"細かい制御が必要な場合"}</td>
                    <td>
                      {
                        "クライアント側の継続（Interactions API または GenerateContent）。ストアしたくない場合も同様"
                      }
                    </td>
                    <td>
                      <a className={styles.cite} href="#src-S31">
                        {"S31"}
                      </a>
                    </td>
                  </tr>
                  <tr>
                    <td>
                      <code>{"max_output_tokens"}</code>
                      {" の目安"}
                    </td>
                    <td>
                      {
                        "通常は既定、複雑な推論・コーディングは 131,072 または 262,144（上限は入力を引いた 1,048,576）"
                      }
                    </td>
                    <td>
                      <a className={styles.cite} href="#src-S31">
                        {"S31"}
                      </a>
                    </td>
                  </tr>
                  <tr>
                    <td>{"向かない用途"}</td>
                    <td>{"遅延に敏感なリクエスト（数分かかる）"}</td>
                    <td>
                      {" "}
                      <a className={styles.cite} href="#src-S6">
                        {"S6"}
                      </a>
                      <a className={styles.cite} href="#src-S21">
                        {"S21"}
                      </a>{" "}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <blockquote>
              {" "}
              <p>
                {" "}
                <strong>{"誤解しやすい点"}</strong>
                {": long decode は「回答を長くする」機能ではなく、"}
                <strong>{"モデルが考える余地を増やして完結した回答を返させる"}</strong>
                {" 機能です。推論の深さは "}
                <code>{"thinking_level"}</code>
                {" で制御します "}
                <a className={styles.cite} href="#src-S6">
                  {"S6"}
                </a>
                {"。"}
              </p>{" "}
            </blockquote>
            <h3 id="sec-7-7-3-判断フロー">{"7.3 判断フロー"}</h3>
            <div className={styles["diagram-wrap"]}>
              <div className={styles["diagram-canvas"]} data-diagram-id="d4">
                <MermaidDiagram chart={DIAGRAM_4} theme="base" themeVariables={THEME_VARS} />
                <p className={styles["diagram-fallback"]}>
                  {
                    "図解（7.3 判断フロー）を表示するには JavaScript を有効にし、Mermaid ライブラリを読み込める環境で開いてください。"
                  }
                </p>
              </div>
            </div>
          </section>
          <section className={styles.section} id="sec-8">
            <h2 id="sec-8-heading">{"8. Argonや3.xからの移行手順"}</h2>
            <h3 id="sec-8-8-1-argon-からの移行-12月15日が期限">
              {"8.1 Argon からの移行（12月15日が期限）"}
            </h3>
            <p>
              {"Google の公式ドキュメントでは、"}
              <code>{"gemini-4-argon"}</code>
              {" は非推奨です。"}
              <strong>
                {"2026年12月15日以降、AI Studio で選択できなくなり、API 呼び出しは自動的に "}
                <code>{"gemini-4-carbon"}</code>
                {" にルーティングされます"}
              </strong>
              {
                "。料金は Carbon のレートです（Standard、Batch、Flex、Priority の単価は Argon と同じ）"
              }
              <a className={styles.cite} href="#src-S31">
                {"S31"}
              </a>
              <a className={styles.cite} href="#src-S32">
                {"S32"}
              </a>
              {"。"}
            </p>
            <div className={styles["table-wrap"]}>
              <table>
                <thead>
                  <tr>
                    <th>{"項目"}</th>
                    <th>{"内容"}</th>
                    <th>{"出典"}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>{"何も変えないと"}</td>
                    <td>
                      {"12月15日から Carbon が応答する。単価は同じだが、"}
                      <strong>{"トークン消費と遅延が増える"}</strong>{" "}
                    </td>
                    <td>
                      {" "}
                      <a className={styles.cite} href="#src-S31">
                        {"S31"}
                      </a>
                      <a className={styles.cite} href="#src-S32">
                        {"S32"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td>{"リクエストスキーマ"}</td>
                    <td>{"変更不要（モデル文字列の差し替えのみ）"}</td>
                    <td>
                      <a className={styles.cite} href="#src-S31">
                        {"S31"}
                      </a>
                    </td>
                  </tr>
                  <tr>
                    <td>{"差し替え対象"}</td>
                    <td>
                      {" "}
                      <code>{"model"}</code>
                      {" に加え、Managed Agents の "}
                      <code>{"agent_config"}</code>
                      {" のモデル指定も"}
                    </td>
                    <td>
                      <a className={styles.cite} href="#src-S31">
                        {"S31"}
                      </a>
                    </td>
                  </tr>
                  <tr>
                    <td>{"思考レベル"}</td>
                    <td>
                      <code>{"medium"}</code>
                      {"（既定）のまま、または遅延重視なら "}
                      <code>{"low"}</code>
                    </td>
                    <td>
                      <a className={styles.cite} href="#src-S31">
                        {"S31"}
                      </a>
                    </td>
                  </tr>
                  <tr>
                    <td>{"出力上限とタイムアウト"}</td>
                    <td>
                      {" "}
                      <code>{"max_output_tokens"}</code>
                      {" を 32,768 以上、HTTPタイムアウトを延長、または "}
                      <code>{"background=True"}</code>{" "}
                    </td>
                    <td>
                      <a className={styles.cite} href="#src-S31">
                        {"S31"}
                      </a>
                    </td>
                  </tr>
                  <tr>
                    <td>{"速度が重要な場合"}</td>
                    <td>{"Neon（$3 / $15）や Hydrogen を検討"}</td>
                    <td>
                      {" "}
                      <a className={styles.cite} href="#src-S31">
                        {"S31"}
                      </a>
                      <a className={styles.cite} href="#src-S32">
                        {"S32"}
                      </a>{" "}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <blockquote>
              {" "}
              <p>
                {" "}
                <strong>{"推奨"}</strong>
                {": 12月15日の自動ルーティングに任せず、"}
                <strong>
                  {"事前に明示的に "}
                  <code>{"gemini-4-carbon"}</code>
                  {"（または "}
                  <code>{"gemini-4-neon"}</code>
                  {"）へ固定して評価"}
                </strong>
                {" してください。挙動の変化（遅延、トークン量、幻覚率）を計画的に確認できます。"}
              </p>{" "}
            </blockquote>
            <h3 id="sec-8-8-2-gemini-3-x-以前からの移行チェックリスト">
              {"8.2 Gemini 3.x 以前からの移行チェックリスト"}
            </h3>
            <div className={styles["table-wrap"]}>
              <table>
                <thead>
                  <tr>
                    <th>{"項目"}</th>
                    <th>{"以前のモデル"}</th>
                    <th>{"Gemini 4（Carbon）"}</th>
                    <th>{"対応"}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>{"モデルID"}</td>
                    <td>
                      <code>{"gemini-3.1-pro-preview"}</code>
                      {" など"}
                    </td>
                    <td>
                      <code>{"gemini-4-carbon"}</code>
                    </td>
                    <td>{"文字列を差し替え"}</td>
                  </tr>
                  <tr>
                    <td>
                      <code>{"thinking_budget"}</code>
                    </td>
                    <td>{"レベルにマップされていた"}</td>
                    <td>
                      {"Agent Platform では "}
                      <strong>{"HTTP 400"}</strong>
                      {"、Gemini API では非推奨の警告（ドキュメントで記述が異なる）"}
                    </td>
                    <td>
                      {" "}
                      <code>{"thinking_level"}</code>
                      {" に置換 "}
                      <a className={styles.cite} href="#src-S3">
                        {"S3"}
                      </a>
                      <a className={styles.cite} href="#src-S7">
                        {"S7"}
                      </a>
                      <a className={styles.cite} href="#src-S8">
                        {"S8"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td>
                      <code>{'thinking_level="MINIMAL"'}</code>
                    </td>
                    <td>{"対応"}</td>
                    <td>
                      <strong>{"HTTP 400"}</strong>
                    </td>
                    <td>
                      {" "}
                      <code>{"low"}</code>
                      {" を使用 "}
                      <a className={styles.cite} href="#src-S7">
                        {"S7"}
                      </a>
                      <a className={styles.cite} href="#src-S8">
                        {"S8"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td>
                      <code>{"temperature"}</code>
                      {" / "}
                      <code>{"top_p"}</code>
                      {" / "}
                      <code>{"top_k"}</code>
                    </td>
                    <td>{"一部有効"}</td>
                    <td>{"無視される"}</td>
                    <td>
                      {"削除 "}
                      <a className={styles.cite} href="#src-S31">
                        {"S31"}
                      </a>
                    </td>
                  </tr>
                  <tr>
                    <td>{"明示的キャッシュ"}</td>
                    <td>
                      <code>{"cachedContents"}</code>
                      {" / "}
                      <code>{"caches.create"}</code>
                    </td>
                    <td>
                      <strong>{"非対応"}</strong>
                    </td>
                    <td>
                      {"呼び出しを削除し、暗黙的キャッシュ（4,096トークン以上で既定有効）へ "}
                      <a className={styles.cite} href="#src-S31">
                        {"S31"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td>{"出力上限"}</td>
                    <td>{"32K未満の設定が多い"}</td>
                    <td>{"思考に多く使う"}</td>
                    <td>
                      {"32,768以上へ引き上げ "}
                      <a className={styles.cite} href="#src-S31">
                        {"S31"}
                      </a>
                    </td>
                  </tr>
                  <tr>
                    <td>{"タイムアウト"}</td>
                    <td>{"短め"}</td>
                    <td>{"難問は数分かかる"}</td>
                    <td>
                      {"15分以上、または background "}
                      <a className={styles.cite} href="#src-S31">
                        {"S31"}
                      </a>
                    </td>
                  </tr>
                  <tr>
                    <td>{"会話状態"}</td>
                    <td>{"クライアント側で保持"}</td>
                    <td>{"サーバー側を推奨"}</td>
                    <td>
                      {" "}
                      <code>{"previous_interaction_id"}</code>{" "}
                      <a className={styles.cite} href="#src-S31">
                        {"S31"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td>{"トークン課金"}</td>
                    <td>{"一部のみ課金"}</td>
                    <td>
                      <strong>{"全トークン課金"}</strong>
                      {"（思考、内部ツール指示を含む）"}
                    </td>
                    <td>
                      {"予算とアラートを再設計 "}
                      <a className={styles.cite} href="#src-S31">
                        {"S31"}
                      </a>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <h3 id="sec-8-8-3-移行フロー">{"8.3 移行フロー"}</h3>
            <div className={styles["diagram-wrap"]}>
              <div className={styles["diagram-canvas"]} data-diagram-id="d5">
                <MermaidDiagram chart={DIAGRAM_5} theme="base" themeVariables={THEME_VARS} />
                <p className={styles["diagram-fallback"]}>
                  {
                    "図解（8.3 移行フロー）を表示するには JavaScript を有効にし、Mermaid ライブラリを読み込める環境で開いてください。"
                  }
                </p>
              </div>
            </div>
            <p>
              {"Google は、コーディングエージェントに "}
              <code>{"gemini-api-dev"}</code>
              {" スキルを入れて「アプリを "}
              <code>{"gemini-4-carbon"}</code>
              {" に移行して」と依頼する方法も案内しています "}
              <a className={styles.cite} href="#src-S31">
                {"S31"}
              </a>
              {"。自動移行の結果は、上のチェックリストで必ず人が確認してください。"}
            </p>
          </section>
          <section className={styles.section} id="sec-9">
            <h2 id="sec-9-heading">{"9. 長期タスクのプロンプト設計"}</h2>
            <p>
              {"Google の開発者ガイドが示す実践パターンを、実装観点で整理します "}
              <a className={styles.cite} href="#src-S3">
                {"S3"}
              </a>
              <a className={styles.cite} href="#src-S4">
                {"S4"}
              </a>
              {"。"}
            </p>
            <h3 id="sec-9-9-1-パターン1-長い実行の前に意図を揃える">
              {"9.1 パターン1: 長い実行の前に意図を揃える"}
            </h3>
            <p>
              {"Carbon は長時間、自律的に作業できます。だからこそ "}
              <strong>{"走り出す前"}</strong>
              {" にゴールと成功条件を確認させます。"}
            </p>
            <pre data-testid="code-block">
              <code className="language-markdown hljs">
                <span className={styles.codeLine}>
                  <span className="hljs-section">{"## 目的"}</span>
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"決済APIのタイムアウト時に二重課金が起きる問題を根本原因から修正する。"}
                </span>
                {"\n"}
                <span className={styles.codeLine}></span>
                {"\n"}
                <span className={styles.codeLine}>
                  <span className="hljs-section">{"## 成功条件"}</span>
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  <span className="hljs-bullet">{"-"}</span>
                  {" 再現テストが追加され、修正後に通ること"}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  <span className="hljs-bullet">{"-"}</span>
                  {" 既存テストが全て通ること"}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  <span className="hljs-bullet">{"-"}</span>
                  {" 公開APIの互換性を壊さないこと"}
                </span>
                {"\n"}
                <span className={styles.codeLine}></span>
                {"\n"}
                <span className={styles.codeLine}>
                  <span className="hljs-section">{"## 制約"}</span>
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  <span className="hljs-bullet">{"-"}</span>
                  {" 変更は "}
                  <span className="hljs-code">{"`payments/`"}</span>
                  {" 配下に限定する"}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  <span className="hljs-bullet">{"-"}</span>
                  {" 本番設定ファイルには触れない"}
                </span>
                {"\n"}
                <span className={styles.codeLine}></span>
                {"\n"}
                <span className={styles.codeLine}>
                  <span className="hljs-section">{"## 最初にやること"}</span>
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {
                    "実装に入る前に、エッジケースと成功条件について確認が必要な点を質問として列挙してください。"
                  }
                </span>
                {"\n"}
                <span className={styles.codeLine}></span>
              </code>
            </pre>
            <p>
              {
                "Carbon は曖昧さがあるとき、推測で進めずに関連ソースを調べて食い違いを提示する方向に調整されています "
              }
              <a className={styles.cite} href="#src-S1">
                {"S1"}
              </a>
              {"。この性質を活かし、"}
              <strong>{"質問を先に出させる"}</strong>
              {" のが有効です。"}
            </p>
            <h3 id="sec-9-9-2-パターン2-実フィードバックループを与える">
              {"9.2 パターン2: 実フィードバックループを与える"}
            </h3>
            <p>
              {"Google は、Carbon が "}
              <strong>
                {"自分の変更を実際のフィードバック（テスト、ビルド、画面表示）で検証できるとき"}
              </strong>
              {" に最も力を発揮すると説明しています "}
              <a className={styles.cite} href="#src-S4">
                {"S4"}
              </a>
              {
                "。Web アプリ開発では、コードだけでなく描画された UI も確認しながら修正する挙動が紹介されています "
              }
              <a className={styles.cite} href="#src-S2">
                {"S2"}
              </a>
              {"。"}
            </p>
            <div className={styles["table-wrap"]}>
              <table>
                <thead>
                  <tr>
                    <th>{"与えるもの"}</th>
                    <th>{"例"}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>{"テスト実行手段"}</td>
                    <td>
                      <code>{"pytest"}</code>
                      {"、"}
                      <code>{"npm test"}</code>
                      {" を実行できる権限"}
                    </td>
                  </tr>
                  <tr>
                    <td>{"ビルド検証"}</td>
                    <td>{"型チェック、リンター、CI の結果"}</td>
                  </tr>
                  <tr>
                    <td>{"視覚的検証"}</td>
                    <td>{"ブラウザのスクリーンショット、レンダリング確認"}</td>
                  </tr>
                  <tr>
                    <td>{"受け入れ基準"}</td>
                    <td>{"成功条件を機械的に判定できる形で記述"}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <h3 id="sec-9-9-3-パターン3-マルチモーダルをそのまま渡す">
              {"9.3 パターン3: マルチモーダルをそのまま渡す"}
            </h3>
            <p>
              {"画像、音声、動画、PDF、コード、テキストを直接渡せます "}
              <a className={styles.cite} href="#src-S3">
                {"S3"}
              </a>
              {"。Word、PowerPoint、Excel の処理にも対応しています "}
              <a className={styles.cite} href="#src-S31">
                {"S31"}
              </a>
              {"。図面、スキーマ図、グラフ入りの密な資料は、"}
              <strong>{"文字起こししてから渡すよりも原本のまま"}</strong>
              {" 渡す方が、図表の情報を保てます。"}
            </p>
            <h3 id="sec-9-9-4-パターン4-振り返りをさせる">{"9.4 パターン4: 振り返りをさせる"}</h3>
            <p>
              {
                "複数ファイルにまたがる長い自律作業のあとは、差分を読むだけでは全体像をつかみにくくなります。Carbon に "
              }
              <strong>
                {
                  "インタラクティブな可視化（アーキテクチャ図、データフロー図、パイプラインの手順解説）"
                }
              </strong>
              {" を作らせると、変更内容をすばやく把握できます "}
              <a className={styles.cite} href="#src-S3">
                {"S3"}
              </a>
              <a className={styles.cite} href="#src-S4">
                {"S4"}
              </a>
              {"。"}
            </p>
            <pre data-testid="code-block">
              <code className="language-markdown hljs">
                <span className={styles.codeLine}>{"ここまでの作業を振り返ってください。"}</span>
                {"\n"}
                <span className={styles.codeLine}>
                  <span className="hljs-bullet">{"1."}</span>
                  {" 当初の目的と、現時点の差分のずれ"}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  <span className="hljs-bullet">{"2."}</span>
                  {" 試して失敗したアプローチとその理由"}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  <span className="hljs-bullet">{"3."}</span>
                  {" 残っているリスクと未検証の項目"}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"最後に、変更全体を説明するデータフロー図をHTMLで作成してください。"}
                </span>
                {"\n"}
                <span className={styles.codeLine}></span>
              </code>
            </pre>
            <h3 id="sec-9-9-5-パターン5-他のモデルへの指示役にする">
              {"9.5 パターン5: 他のモデルへの指示役にする"}
            </h3>
            <p>
              {"Carbon は、画像・動画・音声・音楽などを生成する "}
              <strong>{"他の Gemini モデルへのプロンプトを書くのも得意"}</strong>
              {" と紹介されています "}
              <a className={styles.cite} href="#src-S4">
                {"S4"}
              </a>
              {
                "。素材生成の指示書づくりを Carbon に任せ、生成そのものは専用モデルに任せる構成が取れます。"
              }
            </p>
          </section>
          <section className={styles.section} id="sec-10">
            <h2 id="sec-10-heading">{"10. マルチエージェント構成"}</h2>
            <h3 id="sec-10-10-1-基本構成">{"10.1 基本構成"}</h3>
            <div className={styles["diagram-wrap"]}>
              <div className={styles["diagram-canvas"]} data-diagram-id="d6">
                <MermaidDiagram chart={DIAGRAM_6} theme="base" themeVariables={THEME_VARS} />
                <p className={styles["diagram-fallback"]}>
                  {
                    "図解（10.1 基本構成）を表示するには JavaScript を有効にし、Mermaid ライブラリを読み込める環境で開いてください。"
                  }
                </p>
              </div>
            </div>
            <h3 id="sec-10-10-2-役割の割り当て">{"10.2 役割の割り当て"}</h3>
            <div className={styles["table-wrap"]}>
              <table>
                <thead>
                  <tr>
                    <th>{"役割"}</th>
                    <th>{"推奨モデル"}</th>
                    <th>{"根拠"}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>{"アーキテクチャ設計、タスク調整、最終検証"}</td>
                    <td>
                      {"Carbon（"}
                      <code>{"medium"}</code>
                      {" または "}
                      <code>{"high"}</code>
                      {"）"}
                    </td>
                    <td>
                      {"深い推論が要る役割に配置 "}
                      <a className={styles.cite} href="#src-S3">
                        {"S3"}
                      </a>
                      <a className={styles.cite} href="#src-S4">
                        {"S4"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td>{"葉モジュールの移行、単体テスト作成、高頻度のチェック"}</td>
                    <td>{"Hydrogen または Neon（Argon は12月15日で終了）"}</td>
                    <td>
                      {
                        "並列実装の高速実行。Antigravity の Orchestrator は Hydrogen と Carbon を組み合わせる "
                      }
                      <a className={styles.cite} href="#src-S19">
                        {"S19"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td>{"敵対的検証"}</td>
                    <td>{"軽量モデルを複数"}</td>
                    <td>
                      {"変更ごとに検証者がテストする設計 "}
                      <a className={styles.cite} href="#src-S2">
                        {"S2"}
                      </a>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <h3 id="sec-10-10-3-google-antigravity-の-swarm-プレビュー">
              {"10.3 Google Antigravity の "}
              <code>{"/swarm"}</code>
              {"（プレビュー）"}
            </h3>
            <ul>
              {" "}
              <li>
                {"1つのプロンプトから "}
                <strong>{"協調するエージェントチーム"}</strong>
                {
                  " を作り、進行状況をリアルタイムで追跡できます。作業は隔離されたワークスペースで並列に進みます "
                }
                <a className={styles.cite} href="#src-S2">
                  {"S2"}
                </a>
                <a className={styles.cite} href="#src-S3">
                  {"S3"}
                </a>
                {"。"}
              </li>{" "}
              <li>
                {"Schmid は、エージェント同士が "}
                <strong>{"メッセージボード"}</strong>
                {" で連絡する点を紹介しています "}
                <a className={styles.cite} href="#src-S10">
                  {"S10"}
                </a>
                {"。"}
              </li>{" "}
              <li>
                {"Antigravity のモデル選択には "}
                <strong>{"Orchestrator"}</strong>
                {
                  " があり、Hydrogen と Carbon などを組み合わせて品質・効率・遅延のバランスを取ります。Google は、発表から数日で数万の swarm が起動されたと述べています "
                }
                <a className={styles.cite} href="#src-S19">
                  {"S19"}
                </a>
                {"。"}
              </li>{" "}
              <li>
                {
                  "Antigravity SDK を使うと、役割ごとにどのモデルを使うかをプログラムで明示的に配線できます "
                }
                <a className={styles.cite} href="#src-S19">
                  {"S19"}
                </a>
                {"。"}
              </li>{" "}
            </ul>
            <blockquote>
              {" "}
              <p>
                {" "}
                <strong>{"留意点"}</strong>
                {": The New Stack は、"}
                <code>{"/swarm"}</code>
                {
                  " がエージェント間でコンテキストをどう共有するか、競合する変更をどう扱うか、どのタスクに Carbon が必要かをどう判断するかについて、Google が十分に説明していないと指摘しています "
                }
                <a className={styles.cite} href="#src-S18">
                  {"S18"}
                </a>
                {"。プレビュー機能なので、重要なリポジトリでは "}
                <strong>{"ブランチ隔離とレビューを前提"}</strong>
                {" に使ってください。"}
              </p>{" "}
            </blockquote>
            <h3 id="sec-10-10-4-managed-agents-での利用">{"10.4 Managed Agents での利用"}</h3>
            <p>
              {"Gemini API の Managed Agents では、Antigravity エージェントのモデルとして "}
              <code>{"gemini-4-carbon"}</code>
              {" を指定できます "}
              <a className={styles.cite} href="#src-S31">
                {"S31"}
              </a>
              {"。"}
            </p>
            <pre data-testid="code-block">
              <code className="language-python hljs">
                <span className={styles.codeLine}>
                  <span className="hljs-keyword">{"from"}</span>
                  {" google "}
                  <span className="hljs-keyword">{"import"}</span>
                  {" genai"}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  <span className="hljs-keyword">{"from"}</span>
                  {" google.genai "}
                  <span className="hljs-keyword">{"import"}</span>
                  {" types"}
                </span>
                {"\n"}
                <span className={styles.codeLine}></span>
                {"\n"}
                <span className={styles.codeLine}>{"client = genai.Client("}</span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"    http_options=types.HttpOptions(api_version="}
                  <span className="hljs-string">{'"v1beta"'}</span>
                  {")"}
                </span>
                {"\n"}
                <span className={styles.codeLine}>{")"}</span>
                {"\n"}
                <span className={styles.codeLine}></span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"interaction = client.interactions.create("}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"    agent="}
                  <span className="hljs-string">{'"antigravity-preview-09-2026"'}</span>
                  {","}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"    "}
                  <span className="hljs-built_in">{"input"}</span>
                  {"="}
                  <span className="hljs-string">
                    {
                      '"https://web.dev のパフォーマンスと SEO を監査し、優先度付きの改善表を作成してください。"'
                    }
                  </span>
                  {","}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"    environment="}
                  <span className="hljs-string">{'"remote"'}</span>
                  {","}
                </span>
                {"\n"}
                <span className={styles.codeLine}>{"    agent_config={"}</span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"        "}
                  <span className="hljs-string">{'"type"'}</span>
                  {": "}
                  <span className="hljs-string">{'"antigravity"'}</span>
                  {","}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"        "}
                  <span className="hljs-string">{'"model"'}</span>
                  {": "}
                  <span className="hljs-string">{'"gemini-4-carbon"'}</span>
                  {","}
                </span>
                {"\n"}
                <span className={styles.codeLine}>{"    },"}</span>
                {"\n"}
                <span className={styles.codeLine}>{")"}</span>
                {"\n"}
                <span className={styles.codeLine}></span>
                {"\n"}
                <span className={styles.codeLine}>
                  <span className="hljs-built_in">{"print"}</span>
                  {"(interaction.output_text)"}
                </span>
                {"\n"}
                <span className={styles.codeLine}></span>
              </code>
            </pre>
          </section>
          <section className={styles.section} id="sec-11">
            <h2 id="sec-11-heading">{"11. コストとレイテンシの最適化"}</h2>
            <h3 id="sec-11-11-1-コストを決める4要素">{"11.1 コストを決める4要素"}</h3>
            <div className={styles["table-wrap"]}>
              <table>
                <thead>
                  <tr>
                    <th>{"要素"}</th>
                    <th>{"内容"}</th>
                    <th>{"対策"}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>{"単価"}</td>
                    <td>{"12月1日から $4 / $20。Batch / Flex は半額、Priority は約1.8倍"}</td>
                    <td>{"用途ごとにモードを選ぶ（非対話の処理は Batch / Flex）"}</td>
                  </tr>
                  <tr>
                    <td>{"トークン消費"}</td>
                    <td>
                      {"Carbon は探索と検証で多く使う。"}
                      <code>{"high"}</code>
                      {" は "}
                      <code>{"medium"}</code>
                      {" の約2倍の例も"}
                    </td>
                    <td>
                      <code>{"medium"}</code>
                      {" 既定、難所だけ "}
                      <code>{"high"}</code>
                    </td>
                  </tr>
                  <tr>
                    <td>{"キャッシュ"}</td>
                    <td>
                      {"暗黙的キャッシュのみ。4,096トークン以上で既定有効、ヒット時は95%割引"}
                    </td>
                    <td>
                      {"共通プレフィックス（システム指示、資料）を先頭に固定 "}
                      <a className={styles.cite} href="#src-S31">
                        {"S31"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td>{"役割分担"}</td>
                    <td>{"全工程を Carbon で回さない"}</td>
                    <td>{"実装スライスは Hydrogen / Neon へ"}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <h3 id="sec-11-11-2-コスト試算ヘルパー">{"11.2 コスト試算ヘルパー"}</h3>
            <pre data-testid="code-block">
              <code className="language-python hljs">
                <span className={styles.codeLine}>
                  <span className="hljs-comment">
                    {"# 100万トークンあたりの単価（USD）。2026-12-01 以降の標準価格"}
                  </span>
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"STANDARD = {"}
                  <span className="hljs-string">{'"in"'}</span>
                  {": "}
                  <span className="hljs-number">{"4.00"}</span>
                  {", "}
                  <span className="hljs-string">{'"cached"'}</span>
                  {": "}
                  <span className="hljs-number">{"0.20"}</span>
                  {", "}
                  <span className="hljs-string">{'"out"'}</span>
                  {": "}
                  <span className="hljs-number">{"20.00"}</span>
                  {"}"}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"BATCH = {"}
                  <span className="hljs-string">{'"in"'}</span>
                  {": "}
                  <span className="hljs-number">{"2.00"}</span>
                  {", "}
                  <span className="hljs-string">{'"cached"'}</span>
                  {": "}
                  <span className="hljs-number">{"0.10"}</span>
                  {", "}
                  <span className="hljs-string">{'"out"'}</span>
                  {": "}
                  <span className="hljs-number">{"10.00"}</span>
                  {"}"}
                </span>
                {"\n"}
                <span className={styles.codeLine}></span>
                {"\n"}
                <span className={styles.codeLine}></span>
                {"\n"}
                <span className={styles.codeLine}>
                  <span className="hljs-keyword">{"def"}</span>{" "}
                  <span className="hljs-title function_">{"estimate_cost"}</span>
                  {"("}
                  <span className="hljs-params">{"usage, rates"}</span>
                  {"):"}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"    "}
                  <span className="hljs-string">
                    {
                      '"""GenerateContent の usage_metadata からコストを概算する。\n\n    前提: prompt_token_count にはキャッシュ分が含まれ、\n    tool_use_prompt_token_count も入力単価で課金対象に加算する。\n    思考トークンは出力と同単価で課金される（公式料金表の「出力（思考トークンを含む）」）。\n    Interactions API の interaction.usage はフィールド名が異なるため、\n    実際の構造を確認して読み替えること。\n    """'
                    }
                  </span>
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"    cached = "}
                  <span className="hljs-built_in">{"getattr"}</span>
                  {"(usage, "}
                  <span className="hljs-string">{'"cached_content_token_count"'}</span>
                  {", "}
                  <span className="hljs-number">{"0"}</span>
                  {") "}
                  <span className="hljs-keyword">{"or"}</span>{" "}
                  <span className="hljs-number">{"0"}</span>
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"    prompt = ("}
                  <span className="hljs-built_in">{"getattr"}</span>
                  {"(usage, "}
                  <span className="hljs-string">{'"prompt_token_count"'}</span>
                  {", "}
                  <span className="hljs-number">{"0"}</span>
                  {") "}
                  <span className="hljs-keyword">{"or"}</span>{" "}
                  <span className="hljs-number">{"0"}</span>
                  {") - cached"}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"    tool_prompt = "}
                  <span className="hljs-built_in">{"getattr"}</span>
                  {"(usage, "}
                  <span className="hljs-string">{'"tool_use_prompt_token_count"'}</span>
                  {", "}
                  <span className="hljs-number">{"0"}</span>
                  {") "}
                  <span className="hljs-keyword">{"or"}</span>{" "}
                  <span className="hljs-number">{"0"}</span>
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"    thoughts = "}
                  <span className="hljs-built_in">{"getattr"}</span>
                  {"(usage, "}
                  <span className="hljs-string">{'"thoughts_token_count"'}</span>
                  {", "}
                  <span className="hljs-number">{"0"}</span>
                  {") "}
                  <span className="hljs-keyword">{"or"}</span>{" "}
                  <span className="hljs-number">{"0"}</span>
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"    candidates = "}
                  <span className="hljs-built_in">{"getattr"}</span>
                  {"(usage, "}
                  <span className="hljs-string">{'"candidates_token_count"'}</span>
                  {", "}
                  <span className="hljs-number">{"0"}</span>
                  {") "}
                  <span className="hljs-keyword">{"or"}</span>{" "}
                  <span className="hljs-number">{"0"}</span>
                </span>
                {"\n"}
                <span className={styles.codeLine}>{"    output = candidates + thoughts"}</span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"    "}
                  <span className="hljs-keyword">{"return"}</span>
                  {" ((prompt + tool_prompt) * rates["}
                  <span className="hljs-string">{'"in"'}</span>
                  {"] + cached * rates["}
                  <span className="hljs-string">{'"cached"'}</span>
                  {"] + output * rates["}
                  <span className="hljs-string">{'"out"'}</span>
                  {"]) / "}
                  <span className="hljs-number">{"1_000_000"}</span>
                </span>
                {"\n"}
                <span className={styles.codeLine}></span>
              </code>
            </pre>
            <h3 id="sec-11-11-3-レイテンシの扱い">{"11.3 レイテンシの扱い"}</h3>
            <ul>
              {" "}
              <li>
                {"High では最初の回答トークンまで長い待ち時間が報告されています "}
                <a className={styles.cite} href="#src-S15">
                  {"S15"}
                </a>
                <a className={styles.cite} href="#src-S17">
                  {"S17"}
                </a>
                {"。"}
                <strong>{"対話UIに直結させない"}</strong>
                {" か、進捗表示とバックグラウンド実行を組み合わせてください。"}
              </li>{" "}
              <li>
                {"long decode は数分かかり得るため、遅延に敏感な経路では使いません "}
                <a className={styles.cite} href="#src-S6">
                  {"S6"}
                </a>
                {"。"}
              </li>{" "}
              <li>
                {
                  "非同期バッチ的な処理（夜間の調査、コードベース全体の監査）は Carbon の得意領域で、Batch / Flex の半額単価も使えます "
                }
                <a className={styles.cite} href="#src-S31">
                  {"S31"}
                </a>
                {"。Google の事例にも、複数の夜間ループで大規模な再構築を行う例があります "}
                <a className={styles.cite} href="#src-S2">
                  {"S2"}
                </a>
                {"。"}
              </li>{" "}
              <li>{"速度が最優先の経路は、Neon や Hydrogen に振り分けます。"}</li>{" "}
            </ul>
          </section>
          <section className={styles.section} id="sec-12">
            <h2 id="sec-12-heading">{"12. セキュリティと信頼性"}</h2>
            <h3 id="sec-12-12-1-google-の公表内容">{"12.1 Google の公表内容"}</h3>
            <div className={styles["table-wrap"]}>
              <table>
                <thead>
                  <tr>
                    <th>{"項目"}</th>
                    <th>{"内容"}</th>
                    <th>{"出典"}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>{"安全スタック"}</td>
                    <td>
                      {
                        "多層構成（モデル学習、リアルタイムの悪用防御、プロンプトインジェクション耐性、思考過程の監視）"
                      }
                    </td>
                    <td>
                      <a className={styles.cite} href="#src-S1">
                        {"S1"}
                      </a>
                    </td>
                  </tr>
                  <tr>
                    <td>{"悪用対策"}</td>
                    <td>
                      {
                        "適応的レッドチーミングで攻撃経路の99%を遮断、1回あたりの突破率 0.8%（Argon は 3.1%）"
                      }
                    </td>
                    <td>
                      <a className={styles.cite} href="#src-S2">
                        {"S2"}
                      </a>
                    </td>
                  </tr>
                  <tr>
                    <td>{"外部テスト"}</td>
                    <td>
                      {
                        "Trajectory Labs が 132 時間・1.3万超のリクエストで新たな汎用ジェイルブレイクを確認せず"
                      }
                    </td>
                    <td>
                      <a className={styles.cite} href="#src-S2">
                        {"S2"}
                      </a>
                    </td>
                  </tr>
                  <tr>
                    <td>{"間接プロンプトインジェクション"}</td>
                    <td>
                      {"Gray Swan IPI で攻撃成功率 0.0%。ただし "}
                      <strong>{"「改善の余地は残る」と Google 自身が明記"}</strong>{" "}
                    </td>
                    <td>
                      <a className={styles.cite} href="#src-S2">
                        {"S2"}
                      </a>
                    </td>
                  </tr>
                  <tr>
                    <td>{"利用条件"}</td>
                    <td>
                      {
                        "Google Frontier Model として、サービス固有条件の第34条（不正利用モニタリング）の対象"
                      }
                    </td>
                    <td>
                      {" "}
                      <a className={styles.cite} href="#src-S5">
                        {"S5"}
                      </a>
                      <a className={styles.cite} href="#src-S6">
                        {"S6"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td>{"評価の範囲"}</td>
                    <td>
                      {
                        "新たな全面評価ではなく Argon の知見を引き継いだ部分がある（二次情報の読み解き）"
                      }
                    </td>
                    <td>
                      {" "}
                      <a className={styles.cite} href="#src-S17">
                        {"S17"}
                      </a>
                      <a className={styles.cite} href="#src-S24">
                        {"S24"}
                      </a>{" "}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <h3 id="sec-12-12-2-実装側の防御設計">{"12.2 実装側の防御設計"}</h3>
            <div className={styles["diagram-wrap"]}>
              <div className={styles["diagram-canvas"]} data-diagram-id="d7">
                <MermaidDiagram chart={DIAGRAM_7} theme="base" themeVariables={THEME_VARS} />
                <p className={styles["diagram-fallback"]}>
                  {
                    "図解（12.2 実装側の防御設計）を表示するには JavaScript を有効にし、Mermaid ライブラリを読み込める環境で開いてください。"
                  }
                </p>
              </div>
            </div>
            <div className={styles["table-wrap"]}>
              <table>
                <thead>
                  <tr>
                    <th>{"対策"}</th>
                    <th>{"内容"}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>{"最小権限"}</td>
                    <td>{"読み取り専用から始め、書き込みは対象を限定"}</td>
                  </tr>
                  <tr>
                    <td>{"人間の承認"}</td>
                    <td>{"金銭、削除、外部送信、本番デプロイは必ず承認を挟む"}</td>
                  </tr>
                  <tr>
                    <td>{"出典の確認"}</td>
                    <td>{"事実の主張には根拠を出させ、独立ソースで検証する"}</td>
                  </tr>
                  <tr>
                    <td>{"ログと監査"}</td>
                    <td>{"プロンプト、ツール呼び出し、出力を記録して追跡可能にする"}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <h3 id="sec-12-12-3-誠実さ-と-幻覚率-を両方見る">
              {"12.3 「誠実さ」と「幻覚率」を両方見る"}
            </h3>
            <p>
              {
                "Google は誠実性ベンチ（375タスク）で合格率 92%、データが欠けているときに埋めずに指摘する挙動を強調しています "
              }
              <a className={styles.cite} href="#src-S2">
                {"S2"}
              </a>
              {"。一方、Artificial Analysis の知識系ベンチでは "}
              <strong>{"幻覚率が Argon より上がった"}</strong>
              {" と報告されています "}
              <a className={styles.cite} href="#src-S16">
                {"S16"}
              </a>
              <a className={styles.cite} href="#src-S26">
                {"S26"}
              </a>
              {
                "。両者は測っているものが異なります（前者は欠損データや方法論の欠陥への対応、後者は知識問題で「分からない」と言うべき場面での誤答）。"
              }
              <strong>
                {
                  "法務・医療・金融のように誤答が高くつく用途では、自社データで幻覚率を測定してから採用してください。"
                }
              </strong>{" "}
            </p>
          </section>
          <section className={styles.section} id="sec-13">
            <h2 id="sec-13-heading">{"13. 評価と本番導入の手順"}</h2>
            <h3 id="sec-13-13-1-導入フロー">{"13.1 導入フロー"}</h3>
            <div className={styles["diagram-wrap"]}>
              <div className={styles["diagram-canvas"]} data-diagram-id="d8">
                <MermaidDiagram chart={DIAGRAM_8} theme="base" themeVariables={THEME_VARS} />
                <p className={styles["diagram-fallback"]}>
                  {
                    "図解（13.1 導入フロー）を表示するには JavaScript を有効にし、Mermaid ライブラリを読み込める環境で開いてください。"
                  }
                </p>
              </div>
            </div>
            <h3 id="sec-13-13-2-評価シートの項目">{"13.2 評価シートの項目"}</h3>
            <div className={styles["table-wrap"]}>
              <table>
                <thead>
                  <tr>
                    <th>{"項目"}</th>
                    <th>{"記録内容"}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>{"タスクID"}</td>
                    <td>
                      {"実際の業務から選ぶ。過去に失敗した5件と、誤答が高くつく5件を必ず含める"}
                    </td>
                  </tr>
                  <tr>
                    <td>{"設定"}</td>
                    <td>
                      {"モデル、"}
                      <code>{"thinking_level"}</code>
                      {"、"}
                      <code>{"max_output_tokens"}</code>
                      {"、background の有無"}
                    </td>
                  </tr>
                  <tr>
                    <td>{"正確性"}</td>
                    <td>{"正解 / 部分的 / 不正解"}</td>
                  </tr>
                  <tr>
                    <td>{"幻覚"}</td>
                    <td>{"根拠のない事実を述べたか（有 / 無）"}</td>
                  </tr>
                  <tr>
                    <td>{"トークン"}</td>
                    <td>{"入力、キャッシュ、思考、出力"}</td>
                  </tr>
                  <tr>
                    <td>{"時間"}</td>
                    <td>{"最初のトークンまで、完了まで"}</td>
                  </tr>
                  <tr>
                    <td>{"コスト"}</td>
                    <td>{"標準価格と Batch / Flex 価格の両方で算出"}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <h3 id="sec-13-13-3-運用開始後">{"13.3 運用開始後"}</h3>
            <ol>
              {" "}
              <li>
                {" "}
                <strong>{"12月15日までに Argon の呼び出しを棚卸し"}</strong>
                {" し、Carbon か Neon へ明示的に移す。"}
              </li>{" "}
              <li>
                {"順位や速度は更新されるため、"}
                <strong>{"月次で同じ評価セットを再実行"}</strong>
                {" する。"}
              </li>{" "}
              <li>
                {"プレビュー機能（"}
                <code>{"/swarm"}</code>
                {" など）は仕様変更を前提に、バージョンと設定を記録する。"}
              </li>{" "}
            </ol>
          </section>
          <section className={styles.section} id="sec-14">
            <h2 id="sec-14-heading">{"14. よくある落とし穴"}</h2>
            <div className={styles["table-wrap"]}>
              <table>
                <thead>
                  <tr>
                    <th>{"落とし穴"}</th>
                    <th>{"症状"}</th>
                    <th>{"対処"}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>{"全タスクを Carbon で処理"}</td>
                    <td>{"コストと遅延が膨らむ"}</td>
                    <td>{"Hydrogen / Neon を既定にし、難所だけ Carbon"}</td>
                  </tr>
                  <tr>
                    <td>{"Argon の呼び出しを放置"}</td>
                    <td>{"12月15日から Carbon が応答し、遅延とトークン量が増える"}</td>
                    <td>{"事前に明示的に移行し、評価する"}</td>
                  </tr>
                  <tr>
                    <td>
                      <code>{"xhigh"}</code>
                      {" を Carbon に指定"}
                    </td>
                    <td>{"エラー（Carbon は非対応）"}</td>
                    <td>
                      <code>{"high"}</code>
                      {" を使う。"}
                      <code>{"xhigh"}</code>
                      {" は Neon / Hydrogen"}
                    </td>
                  </tr>
                  <tr>
                    <td>
                      <code>{"thinking_budget"}</code>
                      {" を残したまま"}
                    </td>
                    <td>{"HTTP 400 または警告"}</td>
                    <td>
                      <code>{"thinking_level"}</code>
                      {" に置換"}
                    </td>
                  </tr>
                  <tr>
                    <td>
                      <code>{"MINIMAL"}</code>
                      {" を指定"}
                    </td>
                    <td>{"HTTP 400"}</td>
                    <td>
                      <code>{"low"}</code>
                      {" に変更"}
                    </td>
                  </tr>
                  <tr>
                    <td>
                      <code>{"temperature"}</code>
                      {" を調整して品質を上げようとする"}
                    </td>
                    <td>{"効果なし"}</td>
                    <td>
                      {"削除し、プロンプトと "}
                      <code>{"thinking_level"}</code>
                      {" で制御"}
                    </td>
                  </tr>
                  <tr>
                    <td>
                      {"明示的キャッシュ（"}
                      <code>{"cachedContents"}</code>
                      {"）を使う"}
                    </td>
                    <td>{"非対応でエラー"}</td>
                    <td>{"暗黙的キャッシュに切り替える"}</td>
                  </tr>
                  <tr>
                    <td>{"出力が32K／64Kで切れる"}</td>
                    <td>
                      {" "}
                      <code>{"background"}</code>
                      {" を true にしたが "}
                      <code>{"max_output_tokens"}</code>
                      {
                        " が未指定（65,536で停止）、または自動継続なしの非ストリーミング（32,768で1セグメント終了）"
                      }
                    </td>
                    <td>
                      {"対応 SDK の自動継続または "}
                      <code>{"background=True"}</code>
                      {" を使い、セグメント上限超の "}
                      <code>{"max_output_tokens"}</code>
                      {" を必ず設定"}
                    </td>
                  </tr>
                  <tr>
                    <td>{"出力上限が小さい／タイムアウトが短い"}</td>
                    <td>{"回答が途中で切れる、接続が切れる"}</td>
                    <td>{"32,768以上、15分以上"}</td>
                  </tr>
                  <tr>
                    <td>{"11月の導入価格で予算化"}</td>
                    <td>{"請求が約2倍"}</td>
                    <td>{"$4 / $20 で試算"}</td>
                  </tr>
                  <tr>
                    <td>{"古い順位表を引用"}</td>
                    <td>{"現状と食い違う"}</td>
                    <td>{"測定日と思考レベルを明記し一次ページで確認"}</td>
                  </tr>
                  <tr>
                    <td>{"高い自律度で権限を広く与える"}</td>
                    <td>{"想定外の操作や情報流出"}</td>
                    <td>{"最小権限と人間承認"}</td>
                  </tr>
                  <tr>
                    <td>{"幻覚率を確認せず法務・医療に投入"}</td>
                    <td>{"自信のある誤答"}</td>
                    <td>{"自社データで測定、検証工程を追加"}</td>
                  </tr>
                  <tr>
                    <td>
                      <code>{"/swarm"}</code>
                      {" を本番リポジトリで直接実行"}
                    </td>
                    <td>{"競合する変更"}</td>
                    <td>{"ブランチ隔離とレビュー"}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>
          <section className={styles.section} id="sec-15">
            <h2 id="sec-15-heading">{"15. まとめ"}</h2>
            <ol>
              {" "}
              <li>
                {" "}
                <strong>{"Carbon は「最難関専用」"}</strong>
                {"。日常は Hydrogen、複雑な業務を速く終えたいなら Neon。判断は4章のフローで。"}
              </li>{" "}
              <li>
                {" "}
                <strong>{"Argon は12月15日で Carbon に自動ルーティング"}</strong>
                {"。事前に明示的に移行し、Neon も候補に含めて評価する。"}
              </li>{" "}
              <li>
                {" "}
                <strong>
                  {"thinking_level は "}
                  <code>{"medium"}</code>
                  {" から"}
                </strong>
                {"（Carbon は "}
                <code>{"low"}</code>
                {" / "}
                <code>{"medium"}</code>
                {" / "}
                <code>{"high"}</code>
                {" のみ）。3段階すべてで評価し、基準を満たす最も低いレベルを選ぶ。"}
              </li>{" "}
              <li>
                {" "}
                <strong>
                  {"長い仕事は long decode と十分な "}
                  <code>{"max_output_tokens"}</code>
                </strong>
                {"。"}
                <code>{"max_output_tokens"}</code>
                {
                  " は32,768以上、1セグメント上限（非ストリーミング 32,768 / ストリーミング 65,536）を超える長大な出力はその上限超を明示し、対応 SDK の自動継続または代替の "
                }
                <code>{"background=True"}</code>
                {" を使う（タイムアウトは15分以上）。"}
              </li>{" "}
              <li>
                {" "}
                <strong>{"単価は $4 / $20。全トークンが課金対象"}</strong>
                {"。明示的キャッシュは使えず、暗黙的キャッシュで95%割引を狙う。"}
              </li>{" "}
              <li>
                {" "}
                <strong>{"数値は自社データで検証"}</strong>
                {
                  "。公式数値は上限の目安、独立評価は時期で変わる。誤答が高くつく用途では幻覚率を必ず測る。"
                }
              </li>{" "}
            </ol>
          </section>
          <section className={styles.section} id="sec-16">
            <h2 id="sec-16-heading">{"16. 補足 ベストプラクティスと根拠ソース"}</h2>
            <blockquote>
              {" "}
              <p>
                {"以下は2026年12月6日時点で確認できたソースです。"}
                <strong>{"著名な開発者の発信"}</strong>
                {" を中心に、公式資料と独立評価を併記します。"}
              </p>{" "}
            </blockquote>
            <h3 id="sec-16-16-1-補足のベストプラクティス-ソース付き">
              {"16.1 補足のベストプラクティス（ソース付き）"}
            </h3>
            <div className={styles["table-wrap"]}>
              <table>
                <thead>
                  <tr>
                    <th>{"#"}</th>
                    <th>{"ベストプラクティス"}</th>
                    <th>{"根拠"}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>{"1"}</td>
                    <td>
                      {"まず "}
                      <code>{"medium"}</code>
                      {" で運用し、3段階すべてで評価して最も低い合格レベルを選ぶ"}
                    </td>
                    <td>
                      {"公式 "}
                      <a className={styles.cite} href="#src-S31">
                        {"S31"}
                      </a>
                      {"、Philipp Schmid（Google AI Studio）"}
                      <a className={styles.cite} href="#src-S10">
                        {"S10"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td>{"2"}</td>
                    <td>
                      {
                        "Carbon は計画・監査役、実装は軽量モデルに委譲する（委譲先は Hydrogen / Neon）"
                      }
                    </td>
                    <td>
                      {"公式ガイド "}
                      <a className={styles.cite} href="#src-S3">
                        {"S3"}
                      </a>
                      <a className={styles.cite} href="#src-S4">
                        {"S4"}
                      </a>
                      {"、Schmid "}
                      <a className={styles.cite} href="#src-S10">
                        {"S10"}
                      </a>
                      {"、Antigravity "}
                      <a className={styles.cite} href="#src-S19">
                        {"S19"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td>{"3"}</td>
                    <td>{"Argon の呼び出しは12月15日前に明示的に移行する"}</td>
                    <td>
                      {"公式 "}
                      <a className={styles.cite} href="#src-S31">
                        {"S31"}
                      </a>
                      <a className={styles.cite} href="#src-S32">
                        {"S32"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td>{"4"}</td>
                    <td>
                      {"12月価格（$4 / $20）で予算化する。Willison の実測のとおり "}
                      <code>{"high"}</code>
                      {" は "}
                      <code>{"medium"}</code>
                      {" の約2倍のトークンを使う"}
                    </td>
                    <td>
                      {"Simon Willison "}
                      <a className={styles.cite} href="#src-S11">
                        {"S11"}
                      </a>
                      <a className={styles.cite} href="#src-S35">
                        {"S35"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td>{"5"}</td>
                    <td>{"幻覚率と誠実性は別指標。誤答が高くつく用途は自社データで測定する"}</td>
                    <td>
                      {"Artificial Analysis "}
                      <a className={styles.cite} href="#src-S16">
                        {"S16"}
                      </a>
                      {"、公式 "}
                      <a className={styles.cite} href="#src-S2">
                        {"S2"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td>{"6"}</td>
                    <td>{"長時間タスクの前に意図とエッジケースを質問させる"}</td>
                    <td>
                      {"公式ガイド "}
                      <a className={styles.cite} href="#src-S3">
                        {"S3"}
                      </a>
                      <a className={styles.cite} href="#src-S4">
                        {"S4"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td>{"7"}</td>
                    <td>{"変更を自分でテストできるフィードバックループを用意する"}</td>
                    <td>
                      {"公式ガイド "}
                      <a className={styles.cite} href="#src-S4">
                        {"S4"}
                      </a>
                      {"、公式ブログ "}
                      <a className={styles.cite} href="#src-S2">
                        {"S2"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td>{"8"}</td>
                    <td>
                      {
                        "長い出力はセグメント上限（非ストリーミング 32,768 / ストリーミング 65,536）超の "
                      }
                      <code>{"max_output_tokens"}</code>
                      {" を明示し、対応 SDK の自動継続または "}
                      <code>{"background=True"}</code>
                      {" で対応。出力上限は32,768以上、タイムアウトは15分以上"}
                    </td>
                    <td>
                      {"公式 "}
                      <a className={styles.cite} href="#src-S6">
                        {"S6"}
                      </a>
                      <a className={styles.cite} href="#src-S31">
                        {"S31"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td>{"9"}</td>
                    <td>
                      {"プレビュー機能（"}
                      <code>{"/swarm"}</code>
                      {"）は隔離とレビューを前提に使う"}
                    </td>
                    <td>
                      {"The New Stack "}
                      <a className={styles.cite} href="#src-S18">
                        {"S18"}
                      </a>
                    </td>
                  </tr>
                  <tr>
                    <td>{"10"}</td>
                    <td>{"順位は日付と思考レベル付きで引用し、一次ページで再確認する"}</td>
                    <td>
                      {"Artificial Analysis "}
                      <a className={styles.cite} href="#src-S14">
                        {"S14"}
                      </a>
                      <a className={styles.cite} href="#src-S15">
                        {"S15"}
                      </a>
                      {"、Willison "}
                      <a className={styles.cite} href="#src-S36">
                        {"S36"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td>{"11"}</td>
                    <td>
                      {"不可逆操作には人間の承認を入れ、プロンプトインジェクション対策を残す"}
                    </td>
                    <td>
                      {"公式の留意点 "}
                      <a className={styles.cite} href="#src-S2">
                        {"S2"}
                      </a>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <h3 id="sec-16-16-2-ソース一覧">{"16.2 ソース一覧"}</h3>
            <h4 id="sec-16-h4-0">{"公式"}</h4>
            <div className={styles["table-wrap"]}>
              <table>
                <thead>
                  <tr>
                    <th>{"ID"}</th>
                    <th>{"タイトル"}</th>
                    <th>{"URL"}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td id="src-S1">{"S1"}</td>
                    <td>
                      {"Gemini 4 Carbon: our next frontier model（Koray Kavukcuoglu、10月28日）"}
                    </td>
                    <td>
                      {" "}
                      <a
                        href="https://blog.google/innovation-and-ai/models-and-research/gemini-models/introducing-gemini-4-carbon/"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {
                          "https://blog.google/innovation-and-ai/models-and-research/gemini-models/introducing-gemini-4-carbon/"
                        }
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td id="src-S2">{"S2"}</td>
                    <td>{"Gemini 4 Carbon is now available（Koray Kavukcuoglu、11月10日）"}</td>
                    <td>
                      {" "}
                      <a
                        href="https://blog.google/innovation-and-ai/models-and-research/gemini-models/gemini-4-carbon-now-available/"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {
                          "https://blog.google/innovation-and-ai/models-and-research/gemini-models/gemini-4-carbon-now-available/"
                        }
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td id="src-S3">{"S3"}</td>
                    <td>{"Gemini 4 Carbon: Developer Guide（Google AI Studio）"}</td>
                    <td>
                      {" "}
                      <a
                        href="https://aistudio.google.com/learn/gemini-4-carbon-developer-guide"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {"https://aistudio.google.com/learn/gemini-4-carbon-developer-guide"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td id="src-S4">{"S4"}</td>
                    <td>{"Google for Developers の同ガイド投稿"}</td>
                    <td>
                      {" "}
                      <a
                        href="https://x.com/googledevs/status/2120261599500161276"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {"https://x.com/googledevs/status/2120261599500161276"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td id="src-S5">{"S5"}</td>
                    <td>{"Gemini 4 Carbon（Agent Platform モデルページ）"}</td>
                    <td>
                      {" "}
                      <a
                        href="https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/gemini/4-carbon"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {
                          "https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/gemini/4-carbon"
                        }
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td id="src-S6">{"S6"}</td>
                    <td>{"Developer's guide to Gemini 4 Carbon（Agent Platform）"}</td>
                    <td>
                      {" "}
                      <a
                        href="https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/guides/gemini-4-carbon"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {
                          "https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/guides/gemini-4-carbon"
                        }
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td id="src-S7">{"S7"}</td>
                    <td>{"Get started with Gemini 4（Agent Platform）"}</td>
                    <td>
                      {" "}
                      <a
                        href="https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/start/get-started-with-gemini-4"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {
                          "https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/start/get-started-with-gemini-4"
                        }
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td id="src-S8">{"S8"}</td>
                    <td>{"Migrate to the latest Gemini models（Agent Platform）"}</td>
                    <td>
                      {" "}
                      <a
                        href="https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/migrate"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {
                          "https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/migrate"
                        }
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td id="src-S9">{"S9"}</td>
                    <td>{"Gemini 4 Carbon（Gemini API モデルページ）"}</td>
                    <td>
                      {" "}
                      <a
                        href="https://aistudio.google.com/docs/models/gemini-4-carbon"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {"https://aistudio.google.com/docs/models/gemini-4-carbon"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td id="src-S19">{"S19"}</td>
                    <td>{"Gemini 4 Hydrogen and Orchestrator（Antigravity ブログ）"}</td>
                    <td>
                      {" "}
                      <a
                        href="https://antigravity.google/blog/gemini-4-hydrogen-in-google-antigravity/"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {"https://antigravity.google/blog/gemini-4-hydrogen-in-google-antigravity/"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td id="src-S21">{"S21"}</td>
                    <td>{"Developer guide to Gemini 4 Argon Long Decode（Google Cloud Tech）"}</td>
                    <td>
                      {" "}
                      <a
                        href="https://x.com/GoogleCloudTech/status/2110089253120041232"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {"https://x.com/GoogleCloudTech/status/2110089253120041232"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td id="src-S23">{"S23"}</td>
                    <td>{"Fairwind Program"}</td>
                    <td>
                      {" "}
                      <a
                        href="https://deepmind.google/fairwind-program/"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {"https://deepmind.google/fairwind-program/"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td id="src-S24">{"S24"}</td>
                    <td>{"Gemini 4 Carbon Safety and Security report（PDF）"}</td>
                    <td>
                      {" "}
                      <a
                        href="https://storage.googleapis.com/deepmind-media/gemini/gemini_4_carbon_safety_report.pdf"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {
                          "https://storage.googleapis.com/deepmind-media/gemini/gemini_4_carbon_safety_report.pdf"
                        }
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td id="src-S25">{"S25"}</td>
                    <td>{"Gemini 4 Carbon Model Card（PDF）"}</td>
                    <td>
                      {" "}
                      <a
                        href="https://storage.googleapis.com/deepmind-media/Model-Cards/Gemini-4-Carbon-Model-Card.pdf"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {
                          "https://storage.googleapis.com/deepmind-media/Model-Cards/Gemini-4-Carbon-Model-Card.pdf"
                        }
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td id="src-S31">{"S31"}</td>
                    <td>
                      {
                        "What's new in Gemini 4 Carbon（Gemini API。料金、long decode、移行チェックリスト）"
                      }
                    </td>
                    <td>
                      {" "}
                      <a
                        href="https://aistudio.google.com/docs/whats-new-gemini-4-carbon"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {"https://aistudio.google.com/docs/whats-new-gemini-4-carbon"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td id="src-S32">{"S32"}</td>
                    <td>{"Gemini deprecations（Argon の非推奨と12月15日のルーティング）"}</td>
                    <td>
                      {" "}
                      <a
                        href="https://aistudio.google.com/docs/deprecations"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {"https://aistudio.google.com/docs/deprecations"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td id="src-S33">{"S33"}</td>
                    <td>{"What's new in Gemini 4 Neon（Gemini API）"}</td>
                    <td>
                      {" "}
                      <a
                        href="https://aistudio.google.com/docs/whats-new-gemini-4-neon"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {"https://aistudio.google.com/docs/whats-new-gemini-4-neon"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td id="src-S34">{"S34"}</td>
                    <td>{"Introducing Gemini 4 Neon（Google ブログ）"}</td>
                    <td>
                      {" "}
                      <a
                        href="https://blog.google/innovation-and-ai/models-and-research/gemini-models/introducing-gemini-4-neon/"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {
                          "https://blog.google/innovation-and-ai/models-and-research/gemini-models/introducing-gemini-4-neon/"
                        }
                      </a>{" "}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <h4 id="sec-16-h4-1">{"開発者発信（著名な国際的開発者）"}</h4>
            <div className={styles["table-wrap"]}>
              <table>
                <thead>
                  <tr>
                    <th>{"ID"}</th>
                    <th>{"発信者"}</th>
                    <th>{"内容"}</th>
                    <th>{"URL"}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td id="src-S10">{"S10"}</td>
                    <td>{"Philipp Schmid（Google AI Studio）"}</td>
                    <td>
                      {"開発者ガイドの紹介。Argon からはID変更のみ、ほぼ "}
                      <code>{"medium"}</code>
                      {"、"}
                      <code>{"/swarm"}</code>
                      {" で Carbon を設計・レビューに配置"}
                    </td>
                    <td>
                      {" "}
                      <a
                        href="https://x.com/_philschmid/status/2120209233019019723"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {"https://x.com/_philschmid/status/2120209233019019723"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td id="src-S11">{"S11"}</td>
                    <td>{"Simon Willison"}</td>
                    <td>
                      {" "}
                      <code>{"llm-gemini"}</code>
                      {" 0.36。3段階の thinking の実測（トークン数、時間、費用）"}
                    </td>
                    <td>
                      {" "}
                      <a
                        href="https://simonwillison.net/2026/Nov/10/llm-gemini/"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {"https://simonwillison.net/2026/Nov/10/llm-gemini/"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td id="src-S35">{"S35"}</td>
                    <td>{"Simon Willison"}</td>
                    <td>
                      <code>{"llm-gemini"}</code>
                      {" 0.38。Neon 公開時の価格・品質・速度の比較表"}
                    </td>
                    <td>
                      {" "}
                      <a
                        href="https://simonwillison.net/2026/Nov/18/llm-gemini/"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {"https://simonwillison.net/2026/Nov/18/llm-gemini/"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td id="src-S36">{"S36"}</td>
                    <td>{"Simon Willison"}</td>
                    <td>
                      {"Carbon は "}
                      <code>{"xhigh"}</code>
                      {" 非対応（Neon / Hydrogen は対応）という指摘と修正"}
                    </td>
                    <td>
                      {" "}
                      <a
                        href="https://simonwillison.net/2026/Nov/20/llm-gemini/"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {"https://simonwillison.net/2026/Nov/20/llm-gemini/"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td id="src-S13">{"S13"}</td>
                    <td>{"Simon Willison"}</td>
                    <td>{"Carbon の SVG 生成と Three.js 検証の投稿"}</td>
                    <td>
                      {" "}
                      <a
                        href="https://x.com/simonw/status/2120258951594037732"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {"https://x.com/simonw/status/2120258951594037732"}
                      </a>{" "}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <h4 id="sec-16-h4-2">{"独立評価・解説・コミュニティ"}</h4>
            <div className={styles["table-wrap"]}>
              <table>
                <thead>
                  <tr>
                    <th>{"ID"}</th>
                    <th>{"内容"}</th>
                    <th>{"URL"}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td id="src-S14">{"S14"}</td>
                    <td>
                      {
                        "Artificial Analysis: Carbon が Intelligence Index v5 で首位（10月28日時点）"
                      }
                    </td>
                    <td>
                      {" "}
                      <a
                        href="https://artificialanalysis.ai/articles/gemini-4-carbon-new-number-1"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {"https://artificialanalysis.ai/articles/gemini-4-carbon-new-number-1"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td id="src-S15">{"S15"}</td>
                    <td>{"Artificial Analysis: Carbon のモデルページ（速度、コスト、冗長性）"}</td>
                    <td>
                      {" "}
                      <a
                        href="https://artificialanalysis.ai/models/releases/gemini-4-carbon"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {"https://artificialanalysis.ai/models/releases/gemini-4-carbon"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td id="src-S16">{"S16"}</td>
                    <td>{"Artificial Analysis: AA-Omniscience（幻覚率）"}</td>
                    <td>
                      {" "}
                      <a
                        href="https://artificialanalysis.ai/evaluations/omniscience"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {"https://artificialanalysis.ai/evaluations/omniscience"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td id="src-S17">{"S17"}</td>
                    <td>
                      {
                        "DEV Community: 公式主張、独立結果、初期ユーザーの声を分けて整理したレビュー"
                      }
                    </td>
                    <td>
                      {" "}
                      <a
                        href="https://dev.to/hamzaahmadaslam/gemini-4-carbon-review-googles-claims-independent-results-and-what-testers-found-45lb"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {
                          "https://dev.to/hamzaahmadaslam/gemini-4-carbon-review-googles-claims-independent-results-and-what-testers-found-45lb"
                        }
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td id="src-S18">{"S18"}</td>
                    <td>
                      {"The New Stack: Carbon と "}
                      <code>{"/swarm"}</code>
                      {"、未説明の点"}
                    </td>
                    <td>
                      {" "}
                      <a
                        href="https://thenewstack.io/gemini-4-carbon-swarm/"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {"https://thenewstack.io/gemini-4-carbon-swarm/"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td id="src-S26">{"S26"}</td>
                    <td>{"Trending Topics: Artificial Analysis の結果の要約"}</td>
                    <td>
                      {" "}
                      <a
                        href="https://www.trendingtopics.eu/gemini-4-carbon-dethrones-claude-opus-5-5/"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {"https://www.trendingtopics.eu/gemini-4-carbon-dethrones-claude-opus-5-5/"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td id="src-S28">{"S28"}</td>
                    <td>{"Hacker News の発表スレッド（S17 経由で確認）"}</td>
                    <td>
                      {" "}
                      <a
                        href="https://news.ycombinator.com/item?id=50442303"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {"https://news.ycombinator.com/item?id=50442303"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td id="src-S37">{"S37"}</td>
                    <td>{"tecadmin: 12月1日の価格倍増と Batch / Flex / Priority（二次情報）"}</td>
                    <td>
                      {" "}
                      <a
                        href="https://tecadmin.net/tips/gemini-4-carbon-price-doubles-december-2026/"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {"https://tecadmin.net/tips/gemini-4-carbon-price-doubles-december-2026/"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td id="src-S38">{"S38"}</td>
                    <td>{"Model Periodic Table: Gemini 4 全モデルの比較と日付（二次情報）"}</td>
                    <td>
                      {" "}
                      <a
                        href="https://modelperiodictable.com/"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {"https://modelperiodictable.com/"}
                      </a>{" "}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <h3 id="sec-16-16-3-情報の限界">{"16.3 情報の限界"}</h3>
            <ul>
              {" "}
              <li>
                {
                  "発表から約4週間で、長期運用の知見、レート制限、リージョンの詳細は今後も変わる可能性があります。"
                }
              </li>{" "}
              <li>
                {
                  "Artificial Analysis の指数は 58〜60 と報告に幅があり、速度・レイテンシも計測により大きく変動します。"
                }
              </li>{" "}
              <li>
                {"Agent Platform と Gemini API のドキュメントで記述が異なる箇所（"}
                <code>{"thinking_budget"}</code>
                {
                  " の扱い、非対応機能）があります。使用する提供面の最新ドキュメントを確認してください。"
                }
              </li>{" "}
              <li>
                {
                  "二次情報（S17、S37、S38 と、そこで引用される掲示板やベンダー検証）は、一次ページで再確認できるまで仮説として扱ってください。"
                }
              </li>{" "}
              <li>
                {
                  "Argon の12月15日以降の挙動は、公式ドキュメントの記載に基づく予定です。実際の切替後に再確認してください。"
                }
              </li>{" "}
            </ul>
            <p>
              {" "}
              <em>
                {"作成日: 2026年12月6日 / 次回更新の目安: 12月15日の Argon ルーティング後、および "}
                <code>{"/swarm"}</code>
                {" の一般提供時"}
              </em>{" "}
            </p>
          </section>
          <footer className={styles.footer}>
            {
              "Gemini 4 Carbon 完全ガイド / 調査基準日 2026年12月6日 / 数値は更新される可能性があります。一次ソースで再確認してください。"
            }
          </footer>
        </div>
      </div>
    </div>
  );
}
