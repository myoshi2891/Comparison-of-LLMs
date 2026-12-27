import type { Metadata } from "next";
import MermaidDiagram from "@/components/docs/MermaidDiagram";
import { metadata as siteMetadata } from "@/lib/metadata";
import { findBySlug } from "@/lib/page-registry";
import styles from "./page.module.css";
import TocObserver from "./TocObserver";

const TITLE = "Gemini 4 Hydrogen 完全ガイド(中級〜上級者向け)";
const DESCRIPTION =
  "Gemini 4 Hydrogen の概要・モデル選定・4段階 thinking_level・3.8 Flash からの移行・Long Decode・Neon/Carbon との分業・コスト最適化・安全性を学ぶ中級〜上級ガイド。情報基準日2026-12-03。";
const PATH = "/google/hydrogen-guide";

// Next.js は alternates と openGraph を丸ごと置き換えるため、サイト共通の値を引き継ぐ。
// ルートの言語別 URL はホームを指すため引き継がない。
export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: PATH, types: siteMetadata.alternates?.types },
  openGraph: { ...siteMetadata.openGraph, title: TITLE, description: DESCRIPTION, url: PATH },
};

const DIAGRAM_0 =
  'flowchart TB\n    accTitle: Gemini 4 ファミリーにおける Hydrogen の役割分担\n    A["Gemini 4 ファミリー"] --> B["Carbon: 最難関の推論"]\n    A --> N["Neon: 深い推論を低コストで"]\n    A --> D["Hydrogen: 高速実行 日常のコーディングとエージェント"]\n    B --> E["計画 難所の解決"]\n    N --> E\n    E --> F["実装 テスト実行 検証 並列サブエージェント"]\n    D --> F';
const DIAGRAM_1 =
  'flowchart TD\n    accTitle: Gemini 4 ファミリーのモデル選定フロー\n    accDescr: 画像生成・音声生成・Live API・明示的キャッシュが必須なら別モデルを選び、不要なら深い推論が主目的かで分岐する。最難関の長期案件は Carbon、それ以外の深い推論は Neon、日常の実行系は Hydrogen を選び、Hydrogen の high で品質不足なら xhigh を試してなお不足なら Neon か Carbon に計画を任せる。\n    S["タスク開始"] --> Q4{"画像生成 音声生成 Live API 明示的キャッシュが必須か"}\n    Q4 -- "はい" --> OT["必要な機能を持つ別モデル"]\n    Q4 -- "いいえ" --> Q1{"設計判断や難解なバグなど 深い推論が主目的か"}\n    Q1 -- "はい" --> Q2{"最難関の長期案件か"}\n    Q2 -- "はい" --> CA["Carbon"]\n    Q2 -- "いいえ" --> NE["Neon"]\n    Q1 -- "いいえ" --> HY["Hydrogen"]\n    HY --> Q5{"high で品質が足りないか"}\n    Q5 -- "はい" --> XH["xhigh を試す 不足なら Neon か Carbon に計画を任せる"]\n    Q5 -- "いいえ" --> OK["medium か high で運用"]';
const DIAGRAM_2 =
  'flowchart TD\n    accTitle: thinking_level の評価と選定手順\n    accDescr: 実トラフィックから評価セットを用意し max_output_tokens を十分大きくして low・medium・high・xhigh の4条件で品質・時間・出力トークン・再試行率を記録する。low から順に基準を満たす最小レベルを採用し、xhigh でも満たさない場合は Neon か Carbon に計画を委譲する。\n    A["実トラフィックから評価セットを用意"] --> B["max_output_tokens を十分大きく"]\n    B --> C["low medium high xhigh の4条件で実行"]\n    C --> D["品質 時間 出力トークン 再試行率を記録"]\n    D --> E{"low が基準を満たすか"}\n    E -- "はい" --> L["low を採用"]\n    E -- "いいえ" --> F{"medium が満たすか"}\n    F -- "はい" --> M["medium を採用"]\n    F -- "いいえ" --> G{"high が満たすか"}\n    G -- "はい" --> H["high を採用"]\n    G -- "いいえ" --> X{"xhigh が満たすか"}\n    X -- "はい" --> XH["xhigh を採用"]\n    X -- "いいえ" --> P["Neon か Carbon に計画を委譲"]';
const DIAGRAM_3 =
  'flowchart TD\n    accTitle: Gemini 3.8 Flash から Hydrogen への移行フロー\n    accDescr: SDK更新、モデルID変更、非対応パラメータ削除、thinking_level 置換、max_output_tokens 引き上げ、prefillと生テキストJSONツール呼び出しの排除、thought signature の保持を順に行い、評価セットで 3.8 Flash と比較する。品質と総コストが基準を満たせば段階的にトラフィックを切替え、満たさなければ level や指示文を調整して再評価する。\n    A["移行開始"] --> B["SDKを最新版へ更新"]\n    B --> C["model を gemini-4-hydrogen に変更"]\n    C --> D["サンプリング ペナルティ candidate_count を削除"]\n    D --> E["thinking_budget を thinking_level に置換 MINIMAL は LOW へ"]\n    E --> F["max_output_tokens を引き上げ"]\n    F --> G["prefilled modelターンと生テキストJSONツール呼び出しを排除"]\n    G --> H["thought signature を含む履歴を保持"]\n    H --> I["評価セットで 3.8 Flash と比較"]\n    I --> J{"品質と総コストが基準を満たすか"}\n    J -- "はい" --> K["段階的にトラフィックを切替"]\n    J -- "いいえ" --> L["level や指示文を調整"]\n    L --> I';
const DIAGRAM_4 =
  'flowchart TD\n    accTitle: 出力トークン上限と Long Decode 継続方式の判断フロー\n    accDescr: 思考と回答の合計が 65,536 トークン以内なら通常リクエストとし、超える場合は数分の待ち時間を許容できなければタスクを分割する。許容できる場合は Interactions のバックグラウンド・フォアグラウンドまたは GenerateContent の継続方式を選び、completed なら出力を採用、有効な continuation_token と残り出力枠がある requires_continuation や incomplete は部分出力を保持して継続、それ以外の incomplete や失敗は部分出力を保持し未完了として報告する。\n    A["思考と回答の合計トークンを見積る"] --> B{"65,536 以内か"}\n    B -- "はい" --> C["通常リクエスト"]\n    B -- "いいえ" --> D{"数分の待ち時間を許容できるか"}\n    D -- "いいえ" --> E["タスクを分割"]\n    D -- "はい" --> M{"継続方式"}\n    M -- "Interactions バックグラウンド" --> F["background True と store True"]\n    M -- "Interactions フォアグラウンド" --> G["SDK自動継続 または continuation_token の自前ループ"]\n    M -- "GenerateContent" --> H["SDK自動継続 または RESTの継続ループ"]\n    F --> I{"status と継続可否を確認"}\n    G --> I\n    H --> I\n    I -- "completed" --> OK["出力を採用"]\n    I -- "requires_continuation かつ<br/>有効な continuation_token と残り出力枠あり" --> CONT["部分出力を保持して継続"]\n    I -- "incomplete で有効な continuation_token と<br/>残り出力枠あり" --> CONT\n    I -- "上記以外の incomplete や失敗<br/>トークンなし・残り出力枠なし 等" --> INC["部分出力を保持し未完了として報告"]';
const DIAGRAM_5 =
  'flowchart TD\n    accTitle: Neon・Carbon 計画役と Hydrogen 実行・検証役の協調フロー\n    accDescr: ユーザーの依頼を計画役の Neon または Carbon が仕様・対象ファイル・検証コマンド・期待結果・再計画条件に分解し、複数の Hydrogen ワーカーが並列に実装する。検証役の Hydrogen がテストと差分を確認し、再計画条件に該当すれば計画役へ戻し、該当しなければ統合後検証へ進む。合格すれば完了し、不合格なら Hydrogen で修正して統合後検証を繰り返す。\n    U["ユーザーの依頼"] --> P["計画役 Neon または Carbon"]\n    P --> SPEC["仕様 対象ファイル 検証コマンド 期待結果 再計画条件"]\n    SPEC --> W1["ワーカー Hydrogen 実装A"]\n    SPEC --> W2["ワーカー Hydrogen 実装B"]\n    W1 --> V["検証役 Hydrogen テストと差分確認"]\n    W2 --> V\n    V --> R{"再計画条件に該当するか"}\n    R -- "はい" --> P\n    R -- "いいえ" --> INT["統合して統合後検証"]\n    INT --> OK{"合格か"}\n    OK -- "はい" --> DONE["完了"]\n    OK -- "いいえ" --> FIX["Hydrogen で修正"]\n    FIX --> INT';

const THEME_VARS = { fontSize: "16px" } as const;

/** 原本のGemini 4 Hydrogenガイド全文と図解、目次、公開・確認日を描画する。 */
export default function Gemini4HydrogenGuidePage() {
  const entry = findBySlug("/google/hydrogen-guide");
  return (
    <div id="hydrogen-guide" className={styles.root}>
      <TocObserver />
      <div className={styles.layout} data-testid="layout-root">
        <nav
          className={styles.side}
          id="hydrogen-sidebar"
          aria-label="目次"
          data-testid="sidebar-nav"
        >
          <h2 id="hydrogen-toc-heading">{"Gemini 4 Hydrogen"}</h2>
          <a
            className={styles.on}
            href="#s0"
            aria-current="location"
            data-testid="sidebar-nav-link"
          >
            {"更新サマリー(12/3)"}
          </a>
          <a href="#s1" data-testid="sidebar-nav-link">
            {"1. 概要とスペック"}
          </a>
          <a href="#s2" data-testid="sidebar-nav-link">
            {"2. モデル選定"}
          </a>
          <a href="#s3" data-testid="sidebar-nav-link">
            {"3. Thinking level"}
          </a>
          <a href="#s4" data-testid="sidebar-nav-link">
            {"4. 3.8 Flash から移行"}
          </a>
          <a href="#s5" data-testid="sidebar-nav-link">
            {"5. Long Decode"}
          </a>
          <a href="#s6" data-testid="sidebar-nav-link">
            {"6. エージェントと分業"}
          </a>
          <a href="#s7" data-testid="sidebar-nav-link">
            {"7. コスト最適化"}
          </a>
          <a href="#s8" data-testid="sidebar-nav-link">
            {"8. 安全性と防御"}
          </a>
          <a href="#s9" data-testid="sidebar-nav-link">
            {"9. 提供面・チェックリスト"}
          </a>
          <a href="#s10" data-testid="sidebar-nav-link">
            {"10. 補足ソース"}
          </a>
        </nav>
        <main>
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
            <h1>{"Gemini 4 Hydrogen 完全ガイド"}</h1>{" "}
            <p>{"中級〜上級者向け・ステップバイステップ版(HTML)"}</p>{" "}
            <p>
              {" "}
              <span className={styles.tag}>{"情報基準日 2026-12-03"}</span>
              <span className={styles.tag}>{"gemini-4-hydrogen"}</span>
              <span className={styles.tag}>{"発表 2026-11-12"}</span>{" "}
            </p>{" "}
            <p>
              {
                "公式情報と第三者情報を区別して記載します(第三者情報は「(第三者)」、筆者の設計判断は「(設計判断)」)。価格・仕様は必ず公式ページで再確認してください。"
              }
            </p>{" "}
          </header>
          <section className={styles.section} id="s0">
            <h2 id="s0-heading">{"更新サマリー(11/13 版からの変更点)"}</h2>
            {/* biome-ignore lint/a11y/useSemanticElements: preserve original container element while exposing scrollable region */}
            <div
              className={styles["table-wrap"]}
              role="region"
              aria-label="横スクロール表 1"
              // biome-ignore lint/a11y/noNoninteractiveTabindex: horizontal scroll region must be keyboard focusable
              tabIndex={0}
            >
              <table>
                <tbody>
                  <tr>
                    <th>{"項目"}</th>
                    <th>{"11/13 時点"}</th>
                    <th>{"12/3 時点の状況"}</th>
                  </tr>
                  <tr>
                    <td>{"ファミリー構成"}</td>
                    <td>{"Carbon / Argon / Hydrogen"}</td>
                    <td>
                      {" "}
                      <b>{"Gemini 4 Neon が 11/18 に追加"}</b>
                      {
                        "(Gemini API は有料ティアで $3 / $15・Google AI サブスクリプション不要。一般向けアプリ等は Google AI Pro / Ultra で提供。AA Index は Neon 61、Carbon 60、Hydrogen 54〔Googleスライド、Simon Willison が転載〕)"
                      }
                    </td>
                  </tr>
                  <tr>
                    <td>{"Carbon / Argon 価格"}</td>
                    <td>{"導入価格 $2 / $10"}</td>
                    <td>
                      <b>{"12/1 から $4 / $20"}</b>
                      {"。Hydrogen との差が拡大(約62.5%安、筆者算出)"}
                    </td>
                  </tr>
                  <tr>
                    <td>{"Argon"}</td>
                    <td>{"提供中"}</td>
                    <td>
                      {" "}
                      <b>{"非推奨"}</b>
                      {
                        "。12/15 以降はモデル選択画面から消え、API 呼び出しは Carbon に転送され Carbon 料金で課金(第三者記事が公式の非推奨ページを引用。要確認)"
                      }
                    </td>
                  </tr>
                  <tr>
                    <td>{"3.8 Flash"}</td>
                    <td>{"期間限定 $0.75 / $3.75"}</td>
                    <td>
                      {
                        "2027-01-01 から $1.50 / $7.50 で Hydrogen と同額(第三者)。DeepMind は「3.8 Flash 利用者は Hydrogen へ」と発言(Latent Space、12/1 公開)"
                      }
                    </td>
                  </tr>
                  <tr>
                    <td>{"xhigh の評価"}</td>
                    <td>{"Simon Willison:「ペリカンは劣る」"}</td>
                    <td>
                      {"Simon Willison が追試。"}
                      <b>{"xhigh で Neon に匹敵する出来"}</b>
                      {"に改善(下記 3 章)"}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div className={styles.note} data-testid="callout" data-variant="good">
              {
                "ステータスは GA(安定版)。知識カットオフは 2026年3月(第三者記事が公式料金ページを引用)。"
              }
            </div>
          </section>
          <section className={styles.section} id="s1">
            <h2 id="s1-heading">{"1. 概要とスペック"}</h2>
            <p>
              {"Hydrogen は Gemini 4 ファミリーの"}
              <b>{"高速・低コスト側"}</b>
              {
                "で、Google は「日常のエージェント実行エンジン」と位置づけています。深い判断は Carbon / Neon、実行は Hydrogen、という分業が前提です。"
              }
            </p>
            {/* biome-ignore lint/a11y/useSemanticElements: preserve original container element while exposing scrollable region */}
            <div
              className={styles.dg}
              data-id="d0"
              role="region"
              aria-label="図解 d0"
              // biome-ignore lint/a11y/noNoninteractiveTabindex: horizontal scroll region must be keyboard focusable
              tabIndex={0}
            >
              <MermaidDiagram chart={DIAGRAM_0} theme="dark" themeVariables={THEME_VARS} />
            </div>
            {/* biome-ignore lint/a11y/useSemanticElements: preserve original container element while exposing scrollable region */}
            <div
              className={styles["table-wrap"]}
              role="region"
              aria-label="横スクロール表 2"
              // biome-ignore lint/a11y/noNoninteractiveTabindex: horizontal scroll region must be keyboard focusable
              tabIndex={0}
            >
              <table>
                <tbody>
                  <tr>
                    <th>{"項目"}</th>
                    <th>{"内容"}</th>
                  </tr>
                  <tr>
                    <td>{"モデルID"}</td>
                    <td>
                      <code>{"gemini-4-hydrogen"}</code>
                    </td>
                  </tr>
                  <tr>
                    <td>{"速度・知能"}</td>
                    <td>
                      {
                        "high で 3.8 Flash 比 2.5倍高速。AA Index は high=51(Argon 50)、xhigh=54。Terminal-Bench 4.1 は 57%(3.8 Flash は 18.2%)"
                      }
                    </td>
                  </tr>
                  <tr>
                    <td>{"信頼性"}</td>
                    <td>{"捏造(fabricated claims)が 3.8 Flash 比 5倍以上減少"}</td>
                  </tr>
                  <tr>
                    <td>{"Thinking level"}</td>
                    <td>
                      {" "}
                      <code>{"low"}</code>
                      {" / "}
                      <code>{"medium"}</code>
                      {" / "}
                      <code>{"high"}</code>
                      {"(既定)/ "}
                      <code>{"xhigh"}</code>
                      {"(Carbon は xhigh 非対応)"}
                    </td>
                  </tr>
                  <tr>
                    <td>{"コンテキスト"}</td>
                    <td>
                      {"入力・思考・出力で共有する 1,048,576 トークン。同期出力の既定は 65,536"}
                    </td>
                  </tr>
                  <tr>
                    <td>{"入力 / 出力"}</td>
                    <td>
                      {
                        "入力はテキスト・画像・動画・音声・PDF。出力はテキストのみ(画像生成・音声生成・Live API は非対応)"
                      }
                    </td>
                  </tr>
                  <tr>
                    <td>{"サンプリング"}</td>
                    <td>
                      {" "}
                      <code>{"temperature"}</code>
                      {" / "}
                      <code>{"top_p"}</code>
                      {" / "}
                      <code>{"top_k"}</code>
                      {" は無視される"}
                    </td>
                  </tr>
                  <tr>
                    <td>{"キャッシュ"}</td>
                    <td>{"暗黙キャッシュのみ(明示的キャッシュは非対応)"}</td>
                  </tr>
                  <tr>
                    <td>{"価格(100万トークン)"}</td>
                    <td>
                      {
                        "Standard $1.50 入力 / $7.50 出力。Batch・Flex は半額、Priority $2.70 / $13.50。無料枠あり(第三者が公式価格表を引用)"
                      }
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>
          <section className={styles.section} id="s2">
            <h2 id="s2-heading">{"2. Step 1: モデル選定"}</h2>
            <p>{"機能制約を先に確認し、判断系は上位モデル、実行系は Hydrogen に振り分けます。"}</p>
            {/* biome-ignore lint/a11y/useSemanticElements: preserve original container element while exposing scrollable region */}
            <div
              className={styles.dg}
              data-id="d1"
              role="region"
              aria-label="図解 d1"
              // biome-ignore lint/a11y/noNoninteractiveTabindex: horizontal scroll region must be keyboard focusable
              tabIndex={0}
            >
              <MermaidDiagram chart={DIAGRAM_1} theme="dark" themeVariables={THEME_VARS} />
            </div>
            {/* biome-ignore lint/a11y/useSemanticElements: preserve original container element while exposing scrollable region */}
            <div
              className={styles["table-wrap"]}
              role="region"
              aria-label="横スクロール表 3"
              // biome-ignore lint/a11y/noNoninteractiveTabindex: horizontal scroll region must be keyboard focusable
              tabIndex={0}
            >
              <table>
                <tbody>
                  <tr>
                    <th>{"モデル"}</th>
                    <th>{"得意領域"}</th>
                    <th>{"価格(入力/出力)"}</th>
                    <th>{"備考"}</th>
                  </tr>
                  <tr>
                    <td>{"Hydrogen"}</td>
                    <td>{"日常のコーディング、ツール実行、並列サブエージェント"}</td>
                    <td>{"$1.50 / $7.50"}</td>
                    <td>{"全ティア(無料含む)"}</td>
                  </tr>
                  <tr>
                    <td>{"Neon"}</td>
                    <td>{"ソフトウェア工学・知識作業・科学の深い推論。Carbon に近い品質"}</td>
                    <td>{"$3 / $15"}</td>
                    <td>
                      {
                        "API は有料ティアで利用可（Google AI Pro / Ultra などのサブスクリプション不要。Pro / Ultra は一般向けアプリ等の提供枠）。Batch・Flex は $1.50 / $7.50"
                      }
                    </td>
                  </tr>
                  <tr>
                    <td>{"Carbon"}</td>
                    <td>{"最難関の長期プロジェクト・深いリサーチ"}</td>
                    <td>{"$4 / $20(12/1〜)"}</td>
                    <td>{"low〜high の3段階"}</td>
                  </tr>
                  <tr>
                    <td>{"Argon"}</td>
                    <td>{"長期タスク"}</td>
                    <td>{"$4 / $20"}</td>
                    <td>{"12/15 以降 Carbon へ転送(第三者)"}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div className={styles.warn} data-testid="callout" data-variant="warn">
              {
                "単価だけで選ばないこと。1タスクを完了するまでの総トークン・再試行・待ち時間で比較します。"
              }
            </div>
          </section>
          <section className={styles.section} id="s3">
            <h2 id="s3-heading">{"3. Step 2: Thinking level の設計と評価"}</h2>
            {/* biome-ignore lint/a11y/useSemanticElements: preserve original container element while exposing scrollable region */}
            <div
              className={styles["table-wrap"]}
              role="region"
              aria-label="横スクロール表 4"
              // biome-ignore lint/a11y/noNoninteractiveTabindex: horizontal scroll region must be keyboard focusable
              tabIndex={0}
            >
              <table>
                <tbody>
                  <tr>
                    <th>{"Level"}</th>
                    <th>{"推奨用途(Google公式ガイダンス)"}</th>
                  </tr>
                  <tr>
                    <td>
                      <code>{"low"}</code>
                    </td>
                    <td>{"低レイテンシ・高スループット・軽いチャット"}</td>
                  </tr>
                  <tr>
                    <td>
                      <code>{"medium"}</code>
                    </td>
                    <td>{"対話的コーディング、ライブUIプロトタイピング"}</td>
                  </tr>
                  <tr>
                    <td>
                      <code>{"high"}</code>
                      {"(既定)"}
                    </td>
                    <td>{"複雑なコーディング、エージェント実行、マルチモーダル知識作業"}</td>
                  </tr>
                  <tr>
                    <td>
                      <code>{"xhigh"}</code>
                    </td>
                    <td>
                      <code>{"high"}</code>
                      {" で足りない難問のみ。単純な課題では考えすぎて遅く高くなる"}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <h3 id="s3-h3-0">
              {"実測の目安(Simon Willison、同一の40トークンプロンプトでの SVG 生成)"}
            </h3>
            {/* biome-ignore lint/a11y/useSemanticElements: preserve original container element while exposing scrollable region */}
            <div
              className={styles["table-wrap"]}
              role="region"
              aria-label="横スクロール表 5"
              // biome-ignore lint/a11y/noNoninteractiveTabindex: horizontal scroll region must be keyboard focusable
              tabIndex={0}
            >
              <table>
                <tbody>
                  <tr>
                    <th>{"Hydrogen の level"}</th>
                    <th>{"出力トークン"}</th>
                    <th>{"費用"}</th>
                    <th>{"所要時間"}</th>
                  </tr>
                  <tr>
                    <td>{"low"}</td>
                    <td>{"2,996"}</td>
                    <td>{"2.25 セント"}</td>
                    <td>{"10 秒"}</td>
                  </tr>
                  <tr>
                    <td>{"medium"}</td>
                    <td>{"3,964"}</td>
                    <td>{"2.98 セント"}</td>
                    <td>{"17 秒"}</td>
                  </tr>
                  <tr>
                    <td>{"high"}</td>
                    <td>{"5,311"}</td>
                    <td>{"3.99 セント"}</td>
                    <td>{"19 秒"}</td>
                  </tr>
                  <tr>
                    <td>{"xhigh"}</td>
                    <td>{"31,477"}</td>
                    <td>{"23.61 セント"}</td>
                    <td>{"2分36秒"}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p>
              {
                "high から xhigh でトークンは約5.9倍、費用も約5.9倍(いずれも筆者算出)になりますが、Simon Willison は「xhigh は結果に大きな差を生み、Neon に匹敵する」と報告しています。"
              }
              <b>{"単発のテスト"}</b>
              {"なので、自社評価セットで確認してください。"}
            </p>
            {/* biome-ignore lint/a11y/useSemanticElements: preserve original container element while exposing scrollable region */}
            <div
              className={styles.dg}
              data-id="d2"
              role="region"
              aria-label="図解 d2"
              // biome-ignore lint/a11y/noNoninteractiveTabindex: horizontal scroll region must be keyboard focusable
              tabIndex={0}
            >
              <MermaidDiagram chart={DIAGRAM_2} theme="dark" themeVariables={THEME_VARS} />
            </div>
            <p>
              {" "}
              <code>{"thinking_budget"}</code>
              {
                " の扱いは提供面で異なります。Agent Platform では HTTP 400、Gemini API の GenerateContent では警告つきでレベルへ対応付けられます。"
              }
              <code>{"MINIMAL"}</code>
              {" は HTTP 400 なので "}
              <code>{"LOW"}</code>
              {" を使います。"}
            </p>
            {/* biome-ignore lint/a11y/useSemanticElements: preserve original container element while exposing scrollable region */}
            <pre
              data-testid="code-block"
              role="region"
              aria-label="コード例 1"
              // biome-ignore lint/a11y/noNoninteractiveTabindex: horizontal scroll region must be keyboard focusable
              tabIndex={0}
            >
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
                  <span className="hljs-comment">
                    {"# 調査対象の代表コード。実運用では対象リポジトリのファイル本文に置き換える。"}
                  </span>
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"repository_code = "}
                  <span className="hljs-string">
                    {
                      "'''\n# app/orders.py\ndef list_orders(db):\n    orders = db.execute(\"SELECT id, customer_id FROM orders\").fetchall()\n    return [(order, db.execute(\"SELECT name FROM customers WHERE id = ?\",\n                              (order[1],)).fetchone()) for order in orders]\n'''"
                    }
                  </span>
                </span>
                {"\n"}
                <span className={styles.codeLine}></span>
                {"\n"}
                <span className={styles.codeLine}>{"resp = client.models.generate_content("}</span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"    model="}
                  <span className="hljs-string">{'"gemini-4-hydrogen"'}</span>
                  {","}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"    contents="}
                  <span className="hljs-string">
                    {'f"このコードのN+1クエリを特定し、最小差分の修正案を出して\\n\\n'}
                    <span className="hljs-subst">{"{repository_code}"}</span>
                    {'"'}
                  </span>
                  {","}
                </span>
                {"\n"}
                <span className={styles.codeLine}>{"    config=types.GenerateContentConfig("}</span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"        thinking_config=types.ThinkingConfig(thinking_level="}
                  <span className="hljs-string">{'"high"'}</span>
                  {"),"}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"        max_output_tokens="}
                  <span className="hljs-number">{"32768"}</span>
                  {",  "}
                  <span className="hljs-comment">{"# 思考で枠を使い切らないよう十分大きく"}</span>
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"        "}
                  <span className="hljs-comment">
                    {"# temperature / top_p / top_k は無視されるため指定しない"}
                  </span>
                </span>
                {"\n"}
                <span className={styles.codeLine}>{"    ),"}</span>
                {"\n"}
                <span className={styles.codeLine}>{")"}</span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"cand = resp.candidates["}
                  <span className="hljs-number">{"0"}</span>
                  {"]"}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  <span className="hljs-keyword">{"if"}</span>
                  {" cand.finish_reason != types.FinishReason.STOP:"}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"    "}
                  <span className="hljs-keyword">{"raise"}</span>
                  {" RuntimeError("}
                  <span className="hljs-string">
                    {'f"正常完了していません: '}
                    <span className="hljs-subst">{"{cand.finish_reason}"}</span>
                    {'"'}
                  </span>
                  {")"}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  <span className="hljs-built_in">{"print"}</span>
                  {"(resp.text)"}
                </span>
                {"\n"}
                <span className={styles.codeLine}></span>
              </code>
            </pre>
          </section>
          <section className={styles.section} id="s4">
            <h2 id="s4-heading">{"4. Step 3: Gemini 3.8 Flash からの移行"}</h2>
            {/* biome-ignore lint/a11y/useSemanticElements: preserve original container element while exposing scrollable region */}
            <div
              className={styles.dg}
              data-id="d3"
              role="region"
              aria-label="図解 d3"
              // biome-ignore lint/a11y/noNoninteractiveTabindex: horizontal scroll region must be keyboard focusable
              tabIndex={0}
            >
              <MermaidDiagram chart={DIAGRAM_3} theme="dark" themeVariables={THEME_VARS} />
            </div>
            {/* biome-ignore lint/a11y/useSemanticElements: preserve original container element while exposing scrollable region */}
            <div
              className={styles["table-wrap"]}
              role="region"
              aria-label="横スクロール表 6"
              // biome-ignore lint/a11y/noNoninteractiveTabindex: horizontal scroll region must be keyboard focusable
              tabIndex={0}
            >
              <table>
                <tbody>
                  <tr>
                    <th>{"領域"}</th>
                    <th>{"Gemini 4(Hydrogen)での扱い"}</th>
                    <th>{"対応"}</th>
                  </tr>
                  <tr>
                    <td>
                      <code>{"thinking_budget"}</code>
                      {" / "}
                      <code>{"MINIMAL"}</code>
                    </td>
                    <td>{"前者は面により 400 または警告、後者は 400"}</td>
                    <td>
                      <code>{"thinking_level"}</code>
                      {" / "}
                      <code>{"LOW"}</code>
                      {" へ"}
                    </td>
                  </tr>
                  <tr>
                    <td>{"サンプリング・ペナルティ"}</td>
                    <td>
                      {" "}
                      <code>{"temperature"}</code>
                      {" 等は無視。"}
                      <code>{"frequency_penalty"}</code>
                      {" / "}
                      <code>{"presence_penalty"}</code>
                      {" は非対応"}
                    </td>
                    <td>{"削除"}</td>
                  </tr>
                  <tr>
                    <td>
                      <code>{"candidate_count > 1"}</code>
                    </td>
                    <td>{"非対応"}</td>
                    <td>{"削除または 1"}</td>
                  </tr>
                  <tr>
                    <td>{"prefilled model ターン"}</td>
                    <td>{"非対応。履歴を model ターンで終えない"}</td>
                    <td>
                      {"削除し、形式は system instruction や "}
                      <code>{"response_schema"}</code>
                      {" で指定"}
                    </td>
                  </tr>
                  <tr>
                    <td>{"生テキストの JSON ツール呼び出し"}</td>
                    <td>
                      <code>{"tools"}</code>
                      {" 未宣言のままだと意図通り動かない恐れ"}
                    </td>
                    <td>{"ネイティブ Function Calling へ"}</td>
                  </tr>
                  <tr>
                    <td>{"課金"}</td>
                    <td>{"思考トークンを含む処理済み全トークン"}</td>
                    <td>{"コスト試算を作り直す"}</td>
                  </tr>
                  <tr>
                    <td>{"thought signature"}</td>
                    <td>{"マルチターン・関数呼び出しで必須"}</td>
                    <td>{"返却 content をそのまま履歴へ"}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p>
              {" "}
              <b>{"履歴を圧縮するとき"}</b>
              {
                ": 古い資料だけ削って後続の署名を残すと prefix が変わり HTTP 400 になり得ます。要約を新しい user ターンとして渡す「新規履歴へのリセット」を使い、古い署名を持ち込まないでください。"
              }
            </p>
          </section>
          <section className={styles.section} id="s5">
            <h2 id="s5-heading">{"5. Step 4: 出力トークンと Long Decode"}</h2>
            <p>
              {"同期リクエストの出力は既定 65,536 トークンです。超える場合は "}
              <code>{"max_output_tokens"}</code>
              {" を 65,536 超にし、継続方式を選びます。"}
            </p>
            {/* biome-ignore lint/a11y/useSemanticElements: preserve original container element while exposing scrollable region */}
            <div
              className={styles.dg}
              data-id="d4"
              role="region"
              aria-label="図解 d4"
              // biome-ignore lint/a11y/noNoninteractiveTabindex: horizontal scroll region must be keyboard focusable
              tabIndex={0}
            >
              <MermaidDiagram chart={DIAGRAM_4} theme="dark" themeVariables={THEME_VARS} />
            </div>
            <ul>
              {" "}
              <li>
                {" "}
                <b>{"Interactions API"}</b>
                {": "}
                <code>{"background=True"}</code>
                {"("}
                <code>{"store=True"}</code>
                {" 必須)でサーバーが継続を連結。フォアグラウンドの自動継続や "}
                <code>{"continuation_token"}</code>
                {" の自前ループも可。自前ループは"}
                <b>{"全 hop の出力を蓄積"}</b>
                {"し、最後の hop の "}
                <code>{"output_text"}</code>
                {" だけを返さない。"}
              </li>{" "}
              <li>
                {" "}
                <b>{"GenerateContent API"}</b>
                {": 対応 SDK が自動継続。REST は "}
                <code>{"CONTINUATION"}</code>
                {" と "}
                <code>{"continuation_token"}</code>
                {" を扱う。"}
              </li>{" "}
              <li>
                {" "}
                <b>{"Agent Platform(Google Cloud)"}</b>
                {": 継続は "}
                <code>{"v1beta1"}</code>
                {" エンドポイント。"}
                <code>{"v1"}</code>
                {" は非対応。"}
              </li>{" "}
              <li>
                {
                  "継続 hop ごとに追加の入力課金が発生します（累積入力トークンは hop 数に応じて増えるため、コストを監視してください）。"
                }
              </li>{" "}
              <li>
                {" "}
                <code>{"max_output_tokens"}</code>
                {
                  " の出力トークン上限は「1,048,576 − 最初の入力トークン数」で計算します（これは出力トークンの天井であり、継続 hop 全体の累積入力課金の上限ではありません）。"
                }
              </li>{" "}
              <li>
                {"保存した interaction は有料階層で既定 55日保持。"}
                <code>{"store=False"}</code>
                {" でもゼロデータ保持は保証されません。"}
              </li>{" "}
            </ul>
            {/* biome-ignore lint/a11y/useSemanticElements: preserve original container element while exposing scrollable region */}
            <pre
              data-testid="code-block"
              role="region"
              aria-label="コード例 2"
              // biome-ignore lint/a11y/noNoninteractiveTabindex: horizontal scroll region must be keyboard focusable
              tabIndex={0}
            >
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
                <span className={styles.codeLine}>
                  {"CONTEXT = "}
                  <span className="hljs-number">{"1_048_576"}</span>
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"prompt = "}
                  <span className="hljs-string">
                    {'"このモジュール群を新APIへ移行する差分をすべて出力して ..."'}
                  </span>
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"used = client.models.count_tokens(model="}
                  <span className="hljs-string">{'"gemini-4-hydrogen"'}</span>
                  {", contents=prompt).total_tokens"}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"ceiling = CONTEXT - used  "}
                  <span className="hljs-comment">{"# 出力に使える残り枠"}</span>
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  <span className="hljs-keyword">{"if"}</span>
                  {" ceiling <= "}
                  <span className="hljs-number">{"0"}</span>
                  {":"}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"    "}
                  <span className="hljs-keyword">{"raise"}</span>
                  {" ValueError("}
                  <span className="hljs-string">
                    {'f"入力トークン数がコンテキスト上限に達しています: used='}
                    <span className="hljs-subst">{"{used}"}</span>
                    {'"'}
                  </span>
                  {")"}
                </span>
                {"\n"}
                <span className={styles.codeLine}></span>
                {"\n"}
                <span className={styles.codeLine}>
                  <span className="hljs-keyword">{"def"}</span>{" "}
                  <span className="hljs-title function_">{"collect_model_text"}</span>
                  {"("}
                  <span className="hljs-params">{"interaction"}</span>
                  {"):"}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"    "}
                  <span className="hljs-keyword">{"return"}</span>{" "}
                  <span className="hljs-string">{'""'}</span>
                  {".join("}
                </span>
                {"\n"}
                <span className={styles.codeLine}>{"        content.text"}</span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"        "}
                  <span className="hljs-keyword">{"for"}</span>
                  {" step "}
                  <span className="hljs-keyword">{"in"}</span>
                  {" (interaction.steps "}
                  <span className="hljs-keyword">{"or"}</span>
                  {" [])"}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"        "}
                  <span className="hljs-keyword">{"if"}</span>
                  {" step."}
                  <span className="hljs-built_in">{"type"}</span>
                  {" == "}
                  <span className="hljs-string">{'"model_output"'}</span>
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"        "}
                  <span className="hljs-keyword">{"for"}</span>
                  {" content "}
                  <span className="hljs-keyword">{"in"}</span>
                  {" (step.content "}
                  <span className="hljs-keyword">{"or"}</span>
                  {" [])"}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"        "}
                  <span className="hljs-keyword">{"if"}</span>
                  {" content."}
                  <span className="hljs-built_in">{"type"}</span>
                  {" == "}
                  <span className="hljs-string">{'"text"'}</span>{" "}
                  <span className="hljs-keyword">{"and"}</span>
                  {" content.text "}
                  <span className="hljs-keyword">{"is"}</span>{" "}
                  <span className="hljs-keyword">{"not"}</span>{" "}
                  <span className="hljs-literal">{"None"}</span>
                </span>
                {"\n"}
                <span className={styles.codeLine}>{"    )"}</span>
                {"\n"}
                <span className={styles.codeLine}></span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"max_output_tokens = "}
                  <span className="hljs-built_in">{"min"}</span>
                  {"("}
                  <span className="hljs-number">{"262144"}</span>
                  {", ceiling)"}
                </span>
                {"\n"}
                <span className={styles.codeLine}>{"it = client.interactions.create("}</span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"    model="}
                  <span className="hljs-string">{'"gemini-4-hydrogen"'}</span>
                  {","}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"    "}
                  <span className="hljs-built_in">{"input"}</span>
                  {"=prompt,"}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"    background="}
                  <span className="hljs-literal">{"True"}</span>
                  {","}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"    store="}
                  <span className="hljs-literal">{"True"}</span>
                  {","}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"    generation_config={"}
                  <span className="hljs-string">{'"max_output_tokens"'}</span>
                  {": max_output_tokens, "}
                  <span className="hljs-string">{'"thinking_level"'}</span>
                  {": "}
                  <span className="hljs-string">{'"high"'}</span>
                  {"},"}
                </span>
                {"\n"}
                <span className={styles.codeLine}>{")"}</span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"parts = []  "}
                  <span className="hljs-comment">
                    {"# 継続前の interaction から得た出力テキストも順に保持する"}
                  </span>
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  <span className="hljs-keyword">{"while"}</span>{" "}
                  <span className="hljs-literal">{"True"}</span>
                  {":"}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"    interaction_id = it."}
                  <span className="hljs-built_in">{"id"}</span>
                  {"  "}
                  <span className="hljs-comment">
                    {"# 復旧用に先に保持・保存。再実行すると別の課金ジョブになる"}
                  </span>
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"    "}
                  <span className="hljs-built_in">{"print"}</span>
                  {"("}
                  <span className="hljs-string">{'"interaction id:"'}</span>
                  {", interaction_id)"}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"    "}
                  <span className="hljs-keyword">{"while"}</span>
                  {" it.status "}
                  <span className="hljs-keyword">{"in"}</span>
                  {" ("}
                  <span className="hljs-string">{'"in_progress"'}</span>
                  {", "}
                  <span className="hljs-string">{'"queued"'}</span>
                  {"):"}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"        time.sleep("}
                  <span className="hljs-number">{"5"}</span>
                  {")"}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"        it = client.interactions.get("}
                  <span className="hljs-built_in">{"id"}</span>
                  {"=interaction_id)"}
                </span>
                {"\n"}
                <span className={styles.codeLine}>{"    part = collect_model_text(it)"}</span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"    "}
                  <span className="hljs-keyword">{"if"}</span>
                  {" part:"}
                </span>
                {"\n"}
                <span className={styles.codeLine}>{"        parts.append(part)"}</span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"    text = "}
                  <span className="hljs-string">{'""'}</span>
                  {".join(parts)"}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"    "}
                  <span className="hljs-keyword">{"if"}</span>
                  {" it.status != "}
                  <span className="hljs-string">{'"completed"'}</span>
                  {":"}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"        "}
                  <span className="hljs-keyword">{"if"}</span>
                  {" text:"}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"            "}
                  <span className="hljs-keyword">{"with"}</span>{" "}
                  <span className="hljs-built_in">{"open"}</span>
                  {"("}
                  <span className="hljs-string">
                    {'f"partial-'}
                    <span className="hljs-subst">{"{interaction_id}"}</span>
                    {'.txt"'}
                  </span>
                  {", "}
                  <span className="hljs-string">{'"w"'}</span>
                  {", encoding="}
                  <span className="hljs-string">{'"utf-8"'}</span>
                  {") "}
                  <span className="hljs-keyword">{"as"}</span>
                  {" f:"}
                </span>
                {"\n"}
                <span className={styles.codeLine}>{"                f.write(text)"}</span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"        "}
                  <span className="hljs-comment">
                    {
                      "# 使用可能な continuation_token と残り出力枠(ceiling)がある場合のみ上限を引き上げて継続する。"
                    }
                  </span>
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"        "}
                  <span className="hljs-comment">
                    {"# それ以外の incomplete や failed 等は部分出力を保持して未完了として報告する"}
                  </span>
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"        token = "}
                  <span className="hljs-built_in">{"getattr"}</span>
                  {"(it, "}
                  <span className="hljs-string">{'"continuation_token"'}</span>
                  {", "}
                  <span className="hljs-literal">{"None"}</span>
                  {")"}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"        "}
                  <span className="hljs-keyword">{"if"}</span>
                  {" ("}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"            it.status "}
                  <span className="hljs-keyword">{"in"}</span>
                  {" ("}
                  <span className="hljs-string">{'"requires_continuation"'}</span>
                  {", "}
                  <span className="hljs-string">{'"incomplete"'}</span>
                  {")"}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"            "}
                  <span className="hljs-keyword">{"and"}</span>{" "}
                  <span className="hljs-built_in">{"isinstance"}</span>
                  {"(token, "}
                  <span className="hljs-built_in">{"str"}</span>
                  {")"}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"            "}
                  <span className="hljs-keyword">{"and"}</span>
                  {" token.strip()"}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"            "}
                  <span className="hljs-keyword">{"and"}</span>
                  {" max_output_tokens < ceiling"}
                </span>
                {"\n"}
                <span className={styles.codeLine}>{"        ):"}</span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"            max_output_tokens = "}
                  <span className="hljs-built_in">{"min"}</span>
                  {"(max_output_tokens * "}
                  <span className="hljs-number">{"2"}</span>
                  {", ceiling)"}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"            it = client.interactions.create("}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"                model="}
                  <span className="hljs-string">{'"gemini-4-hydrogen"'}</span>
                  {","}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"                previous_interaction_id=interaction_id,  "}
                  <span className="hljs-comment">{"# store=True のため元の入力は再送しない"}</span>
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"                continuation_token=token,"}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"                background="}
                  <span className="hljs-literal">{"True"}</span>
                  {","}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"                store="}
                  <span className="hljs-literal">{"True"}</span>
                  {","}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"                generation_config={"}
                  <span className="hljs-string">{'"max_output_tokens"'}</span>
                  {": max_output_tokens, "}
                  <span className="hljs-string">{'"thinking_level"'}</span>
                  {": "}
                  <span className="hljs-string">{'"high"'}</span>
                  {"},"}
                </span>
                {"\n"}
                <span className={styles.codeLine}>{"            )"}</span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"            "}
                  <span className="hljs-keyword">{"continue"}</span>
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"        "}
                  <span className="hljs-keyword">{"raise"}</span>
                  {" RuntimeError("}
                  <span className="hljs-string">
                    {'f"未完了: status='}
                    <span className="hljs-subst">{"{it.status}"}</span>
                    {", id="}
                    <span className="hljs-subst">{"{interaction_id}"}</span>
                    {", partial_chars="}
                    <span className="hljs-subst">
                      {"{"}
                      <span className="hljs-built_in">{"len"}</span>
                      {"(text)}"}
                    </span>
                    {'"'}
                  </span>
                  {")"}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"    "}
                  <span className="hljs-keyword">{"break"}</span>
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  <span className="hljs-built_in">{"print"}</span>
                  {"(text)  "}
                  <span className="hljs-comment">
                    {
                      "# completed 確認後に全 model_output ステップのテキストを出力（必要に応じて保存）"
                    }
                  </span>
                </span>
                {"\n"}
                <span className={styles.codeLine}></span>
              </code>
            </pre>
            <div className={styles.warn} data-testid="callout" data-variant="warn">
              {
                "コード例は Argon 向け公式ガイドの記載パターンを Hydrogen に適用したものです。パラメータ名・SDK版は実機で確認してください。"
              }
            </div>
          </section>
          <section className={styles.section} id="s6">
            <h2 id="s6-heading">{"6. Step 5〜6: エージェント設計と Neon / Carbon との分業"}</h2>
            <h3 id="s6-h3-0">{"ツール呼び出しの要点"}</h3>
            <ul>
              {" "}
              <li>
                {"読み取り系は"}
                <b>{"並列"}</b>
                {"、書き込み系は"}
                <b>{"直列"}</b>
                {"にし、各書き込みの後に検証コマンドを挟む(設計判断)。"}
              </li>{" "}
              <li>
                {"並列関数呼び出しの結果は、"}
                <b>{"呼び出しと同じ順序で1つの user ターン"}</b>
                {
                  "にまとめて返す。GenerateContent では署名は最初の関数呼び出しパートだけに付いた状態を保つ。"
                }
              </li>{" "}
              <li>
                {
                  "プロンプトに「不明点は推測せず不足情報を列挙する」「無関係なファイルは変更しない」を明記する(設計判断)。"
                }
              </li>{" "}
              <li>
                {
                  "動画入力は既定で静的処理。区間の指定だけでは効かず、Interactions API の動画入力で "
                }
                <code>{"processing"}</code>
                {" を "}
                <code>{"agentic"}</code>
                {" にして初めてフレーム検査が働く。"}
              </li>{" "}
            </ul>
            <h3 id="s6-h3-1">{"Neon(計画)+ Hydrogen(実行)"}</h3>
            <p>
              {"Google Cloud の Neon ガイドは、Neon を計画役・検証役にし、"}
              <code>{"previous_interaction_id"}</code>
              {
                " を渡して Hydrogen に各ステップを実行させる構成を紹介しています。Antigravity の Orchestrator も Carbon と Hydrogen を同一セッションで切り替え、Terminal-Bench 4.0 で Carbon に近い成功率のままクォータ消費24%減・完了19%高速と公表されています。"
              }
            </p>
            {/* biome-ignore lint/a11y/useSemanticElements: preserve original container element while exposing scrollable region */}
            <div
              className={styles.dg}
              data-id="d5"
              role="region"
              aria-label="図解 d5"
              // biome-ignore lint/a11y/noNoninteractiveTabindex: horizontal scroll region must be keyboard focusable
              tabIndex={0}
            >
              <MermaidDiagram chart={DIAGRAM_5} theme="dark" themeVariables={THEME_VARS} />
            </div>
            {/* biome-ignore lint/a11y/useSemanticElements: preserve original container element while exposing scrollable region */}
            <pre
              data-testid="code-block"
              role="region"
              aria-label="コード例 3"
              // biome-ignore lint/a11y/noNoninteractiveTabindex: horizontal scroll region must be keyboard focusable
              tabIndex={0}
            >
              <code className="language-python hljs">
                <span className={styles.codeLine}>
                  <span className="hljs-comment">
                    {"# 概念コード: Neon が計画し、Hydrogen が各ステップを実行する"}
                  </span>
                </span>
                {"\n"}
                <span className={styles.codeLine}>{"plan = client.interactions.create("}</span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"    model="}
                  <span className="hljs-string">{'"gemini-4-neon"'}</span>
                  {","}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"    "}
                  <span className="hljs-built_in">{"input"}</span>
                  {"="}
                  <span className="hljs-string">
                    {'"この移行作業を、対象ファイル・検証コマンド・再計画条件つきの手順に分解して"'}
                  </span>
                  {","}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"    store="}
                  <span className="hljs-literal">{"True"}</span>
                  {","}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"    generation_config={"}
                  <span className="hljs-string">{'"thinking_level"'}</span>
                  {": "}
                  <span className="hljs-string">{'"high"'}</span>
                  {"},"}
                </span>
                {"\n"}
                <span className={styles.codeLine}>{")"}</span>
                {"\n"}
                <span className={styles.codeLine}>{"step = client.interactions.create("}</span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"    model="}
                  <span className="hljs-string">{'"gemini-4-hydrogen"'}</span>
                  {","}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"    previous_interaction_id=plan."}
                  <span className="hljs-built_in">{"id"}</span>
                  {","}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"    "}
                  <span className="hljs-built_in">{"input"}</span>
                  {"="}
                  <span className="hljs-string">
                    {'"手順1だけを実行し、変更ファイルと検証結果を報告して"'}
                  </span>
                  {","}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"    store="}
                  <span className="hljs-literal">{"True"}</span>
                  {","}
                </span>
                {"\n"}
                <span className={styles.codeLine}>
                  {"    generation_config={"}
                  <span className="hljs-string">{'"thinking_level"'}</span>
                  {": "}
                  <span className="hljs-string">{'"medium"'}</span>
                  {"},"}
                </span>
                {"\n"}
                <span className={styles.codeLine}>{")"}</span>
                {"\n"}
                <span className={styles.codeLine}></span>
              </code>
            </pre>
            <p>
              {
                "この配分で 40ターンの例示タスクのコストが下がるとの試算(第三者・Nadir)があります。ワークロード依存なので自社計測が必要です。"
              }
            </p>
          </section>
          <section className={styles.section} id="s7">
            <h2 id="s7-heading">{"7. Step 7: コスト最適化"}</h2>
            {/* biome-ignore lint/a11y/useSemanticElements: preserve original container element while exposing scrollable region */}
            <div
              className={styles["table-wrap"]}
              role="region"
              aria-label="横スクロール表 7"
              // biome-ignore lint/a11y/noNoninteractiveTabindex: horizontal scroll region must be keyboard focusable
              tabIndex={0}
            >
              <table>
                <tbody>
                  <tr>
                    <th>{"モデル"}</th>
                    <th>{"入力"}</th>
                    <th>{"出力(思考含む)"}</th>
                    <th>{"備考"}</th>
                  </tr>
                  <tr>
                    <td>{"Hydrogen"}</td>
                    <td>{"$1.50"}</td>
                    <td>{"$7.50"}</td>
                    <td>{"キャッシュ入力 $0.075(暗黙のみ)"}</td>
                  </tr>
                  <tr>
                    <td>{"Neon"}</td>
                    <td>{"$3"}</td>
                    <td>{"$15"}</td>
                    <td>{"Batch・Flex は $1.50 / $7.50"}</td>
                  </tr>
                  <tr>
                    <td>{"Carbon / Argon(12/1〜)"}</td>
                    <td>{"$4"}</td>
                    <td>{"$20"}</td>
                    <td>{"キャッシュ入力 $0.20"}</td>
                  </tr>
                  <tr>
                    <td>{"3.8 Flash"}</td>
                    <td>{"$0.75 → 2027-01-01 から $1.50"}</td>
                    <td>{"$3.75 → $7.50"}</td>
                    <td>{"(第三者)"}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <ul>
              {" "}
              <li>
                {" "}
                <b>{"thinking level を役割別に振り分ける"}</b>
                {"。worker は low〜medium、xhigh は例外運用。"}
              </li>{" "}
              <li>
                {" "}
                <b>{"暗黙キャッシュ前提の構造化"}</b>
                {
                  "(設計判断): システム指示・ツール定義・参照資料を先頭に同じ順序で固定し、可変部を末尾に置く。"
                }
              </li>{" "}
              <li>
                <b>{"Batch / Flex"}</b>
                {"(有料階層)は入出力とも半額。非同期処理に使う。"}
              </li>{" "}
              <li>
                {" "}
                <code>{"max_output_tokens"}</code>
                {
                  " は1レスポンスの上限にすぎません。エージェントループには別途「最大反復回数」と「累積トークン予算」を実装します。"
                }
              </li>{" "}
              <li>
                {
                  "グラウンディングは検索クエリ数で課金され、1リクエストが複数回課金され得ます(第三者。公式料金表で確認)。"
                }
              </li>{" "}
              <li>
                {
                  "Simon Willison は、Hydrogen は Claude Haiku 5.5 や GPT-6 Luna($0.10 / $0.50)の約15倍の単価だと指摘しています。用途によっては最安モデルではありません。"
                }
              </li>{" "}
            </ul>
          </section>
          <section className={styles.section} id="s8">
            <h2 id="s8-heading">{"8. Step 8: 評価・安全性・プロンプトインジェクション対策"}</h2>
            {/* biome-ignore lint/a11y/useSemanticElements: preserve original container element while exposing scrollable region */}
            <div
              className={styles["table-wrap"]}
              role="region"
              aria-label="横スクロール表 8"
              // biome-ignore lint/a11y/noNoninteractiveTabindex: horizontal scroll region must be keyboard focusable
              tabIndex={0}
            >
              <table>
                <tbody>
                  <tr>
                    <th>{"指標(Google公表値)"}</th>
                    <th>{"内容"}</th>
                  </tr>
                  <tr>
                    <td>{"越権 / 過少対応"}</td>
                    <td>{"最大 81% 減 / 最大 79% 減"}</td>
                  </tr>
                  <tr>
                    <td>{"不整合な行動・近道"}</td>
                    <td>{"ツール使用・コーディング評価で 12倍減"}</td>
                  </tr>
                  <tr>
                    <td>{"誠実性"}</td>
                    <td>{"社内エージェント誠実性評価で 94%"}</td>
                  </tr>
                  <tr>
                    <td>{"間接プロンプトインジェクション"}</td>
                    <td>{"Gray Swan IPI で 2.3倍超の耐性"}</td>
                  </tr>
                  <tr>
                    <td>{"誤拒否"}</td>
                    <td>{"HealthBench Pro で 0.4% 未満"}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p>{"自社評価を含む公表値です。自社の攻撃シナリオで再検証してください。"}</p>
            <ol>
              {" "}
              <li>
                {"外部コンテンツ内の指示は"}
                <b>{"命令として扱わない"}</b>
                {"とシステム指示に明記する。"}
              </li>{" "}
              <li>{"ツール権限は最小化し、削除・送信・課金は人間承認を挟む。"}</li>{" "}
              <li>
                {"インジェクションを含む入力を評価セットに入れ、リリースごとに回帰テストする。"}
              </li>{" "}
              <li>
                {
                  "データ共有: 無料階層は製品改善に使われ、有料でも Paid Contributor Tier は利用対象。機密データは適用階層を確認する。"
                }
              </li>{" "}
            </ol>
          </section>
          <section className={styles.section} id="s9">
            <h2 id="s9-heading">{"9. 提供面・アンチパターン・チェックリスト"}</h2>
            {/* biome-ignore lint/a11y/useSemanticElements: preserve original container element while exposing scrollable region */}
            <div
              className={styles["table-wrap"]}
              role="region"
              aria-label="横スクロール表 9"
              // biome-ignore lint/a11y/noNoninteractiveTabindex: horizontal scroll region must be keyboard focusable
              tabIndex={0}
            >
              <table>
                <tbody>
                  <tr>
                    <th>{"提供面"}</th>
                    <th>{"ポイント"}</th>
                  </tr>
                  <tr>
                    <td>{"Gemini API / AI Studio"}</td>
                    <td>
                      {
                        "全ティアで利用可。無料枠あり。AI Studio の Run settings で level を切り替えて確認"
                      }
                    </td>
                  </tr>
                  <tr>
                    <td>{"Antigravity"}</td>
                    <td>
                      {
                        "Hydrogen は Free・Plus・Pro・Ultra で利用可。Orchestrator は別機能でプラン制限あり。Managed Agents の既定モデルは Hydrogen(第三者)"
                      }
                    </td>
                  </tr>
                  <tr>
                    <td>{"Gemini アプリ / Search"}</td>
                    <td>
                      {"Search の AI Mode の既定モデル。複数部分の質問の理解や視覚的回答が改善"}
                    </td>
                  </tr>
                  <tr>
                    <td>{"Gemini for business / Sheets / Android Studio"}</td>
                    <td>{"業務利用・表計算・アプリ開発で利用可"}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <h3 id="s9-h3-0">{"アンチパターン"}</h3>
            {/* biome-ignore lint/a11y/useSemanticElements: preserve original container element while exposing scrollable region */}
            <div
              className={styles["table-wrap"]}
              role="region"
              aria-label="横スクロール表 10"
              // biome-ignore lint/a11y/noNoninteractiveTabindex: horizontal scroll region must be keyboard focusable
              tabIndex={0}
            >
              <table>
                <tbody>
                  <tr>
                    <th>{"NG"}</th>
                    <th>{"対策"}</th>
                  </tr>
                  <tr>
                    <td>{"全リクエストを xhigh に固定"}</td>
                    <td>{"評価に基づき level を振り分け"}</td>
                  </tr>
                  <tr>
                    <td>
                      <code>{"temperature"}</code>
                      {" で再現性を担保しようとする"}
                    </td>
                    <td>{"出力スキーマ・評価・リトライで一貫性を高める"}</td>
                  </tr>
                  <tr>
                    <td>
                      <code>{"max_output_tokens"}</code>
                      {" を小さく据え置く"}
                    </td>
                    <td>{"十分大きく設定して評価"}</td>
                  </tr>
                  <tr>
                    <td>{"thought signature を捨てる・要約に置換"}</td>
                    <td>{"content をそのまま履歴へ"}</td>
                  </tr>
                  <tr>
                    <td>{"明示的キャッシュ・画像生成・Live API を前提にする"}</td>
                    <td>{"非対応。別モデルと併用"}</td>
                  </tr>
                  <tr>
                    <td>{"計画や設計判断まで Hydrogen に丸投げ"}</td>
                    <td>{"Neon / Carbon を計画役に"}</td>
                  </tr>
                  <tr>
                    <td>{"Argon を新規採用・固定指定"}</td>
                    <td>{"非推奨。Neon / Carbon / Hydrogen から選ぶ"}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <h3 id="s9-h3-1">{"導入チェックリスト"}</h3>
            <ul>
              {" "}
              <li>
                {"SDK を最新化し、"}
                <code>{'model="gemini-4-hydrogen"'}</code>
                {" に変更した"}
              </li>{" "}
              <li>
                {"非対応パラメータ("}
                <code>{"temperature"}</code>
                {"・ペナルティ・"}
                <code>{"candidate_count > 1"}</code>
                {"・"}
                <code>{"thinking_budget"}</code>
                {"・"}
                <code>{"MINIMAL"}</code>
                {")を除去した"}
              </li>{" "}
              <li>{"prefilled model ターンと生テキスト JSON のツール呼び出しを排除した"}</li>{" "}
              <li>{"4つの thinking level で評価し、品質基準を満たす最低 level を選んだ"}</li>{" "}
              <li>{"思考と回答の合計が 65,536 を超える箇所に継続方式を設計した"}</li>{" "}
              <li>{"12/1 の価格改定と 1/1 の 3.8 Flash 改定を踏まえ総コストを再試算した"}</li>{" "}
              <li>{"インジェクションの回帰テストと不可逆操作の人間承認を用意した"}</li>{" "}
            </ul>
          </section>
          <section className={styles.section} id="s10">
            <h2 id="s10-heading">{"10. 補足: その他のベストプラクティスと根拠ソース"}</h2>
            <h3 id="s10-h3-0">{"A. 著名な開発者・Google関係者の発信"}</h3>
            {/* biome-ignore lint/a11y/useSemanticElements: preserve original container element while exposing scrollable region */}
            <div
              className={styles["table-wrap"]}
              role="region"
              aria-label="横スクロール表 11"
              // biome-ignore lint/a11y/noNoninteractiveTabindex: horizontal scroll region must be keyboard focusable
              tabIndex={0}
            >
              <table>
                <tbody>
                  <tr>
                    <th>{"発信者"}</th>
                    <th>{"要旨"}</th>
                    <th>{"URL"}</th>
                  </tr>
                  <tr>
                    <td>{"Simon Willison"}</td>
                    <td>
                      {
                        "level 別のトークン・費用・時間の実測。xhigh で品質が大きく向上。Gemini 4 の価格体系の分かりにくさを指摘"
                      }
                    </td>
                    <td>
                      {" "}
                      <a
                        href="https://static.simonwillison.net/static/2026/gemini-4-carbon-neon-hydrogen-with-xhigh.html"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {"比較グリッド"}
                      </a>
                      {" / "}
                      <a
                        href="https://simonwillison.net/2026/Nov/20/llm-gemini/"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {"llm-gemini 0.38.1"}
                      </a>
                      {" / "}
                      <a
                        href="https://simonwillison.net/2026/Nov/18/llm-gemini/"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {"0.38(Neon)"}
                      </a>
                      {" / "}
                      <a
                        href="https://simonwillison.net/2026/Nov/12/llm-gemini/"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {"0.37"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td>{"Melvin Johnson(DeepMind)・Omar Sanseviero(DeepMind)"}</td>
                    <td>
                      {
                        "Latent Space(12/1)。3.8 Flash 利用者は Hydrogen へ移行する想定。エンジニアリング作業向けの後学習と、Carbon / Neon / Hydrogen の使い分け"
                      }
                    </td>
                    <td>
                      {" "}
                      <a
                        href="https://i10x.ai/news/google-deepmind-gemini-3-8-flash-hydrogen-upgrade-decisions-preview"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {"要約(第三者)"}
                      </a>
                      {" / "}
                      <a
                        href="https://digestai.news/story/google-deepmind-engineers-explain-gemini-4-post-training-process"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {"要約(第三者)"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td>{"Logan Kilpatrick(Google DeepMind)"}</td>
                    <td>{"3.8 Flash 比 2.5倍速く、捏造は5分の1"}</td>
                    <td>
                      {" "}
                      <a
                        href="https://x.com/OfficialLoganK/status/2120941998014390392"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {"X"}
                      </a>
                      {" / "}
                      <a
                        href="https://x.com/OfficialLoganK/status/2120940951292268640"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {"発表"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td>{"Koray Kavukcuoglu(Google DeepMind)"}</td>
                    <td>{"公式発表: 位置づけ、4段階 thinking、Orchestrator、安全性指標"}</td>
                    <td>
                      {" "}
                      <a
                        href="https://blog.google/innovation-and-ai/models-and-research/gemini-models/introducing-gemini-4-hydrogen/"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {"公式ブログ"}
                      </a>{" "}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <h3 id="s10-h3-1">{"B. 追加のベストプラクティスと根拠"}</h3>
            {/* biome-ignore lint/a11y/useSemanticElements: preserve original container element while exposing scrollable region */}
            <div
              className={styles["table-wrap"]}
              role="region"
              aria-label="横スクロール表 12"
              // biome-ignore lint/a11y/noNoninteractiveTabindex: horizontal scroll region must be keyboard focusable
              tabIndex={0}
            >
              <table>
                <tbody>
                  <tr>
                    <th>{"#"}</th>
                    <th>{"ベストプラクティス"}</th>
                    <th>{"根拠"}</th>
                  </tr>
                  <tr>
                    <td>{"1"}</td>
                    <td>
                      {"4 level × 十分大きい "}
                      <code>{"max_output_tokens"}</code>
                      {" で評価し最低 level を採用"}
                    </td>
                    <td>
                      {" "}
                      <a
                        href="https://teamorouter.com/blogs/gemini-4-hydrogen-api"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {"TeamoRouter(第三者が公式を引用)"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td>{"2"}</td>
                    <td>
                      <code>{"thinking_level"}</code>
                      {" へ移行。"}
                      <code>{"MINIMAL"}</code>
                      {" は 400"}
                    </td>
                    <td>
                      {" "}
                      <a
                        href="https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/thinking"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {"Google Cloud: Thinking"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td>{"3"}</td>
                    <td>{"Hydrogen の既定は HIGH。XHIGH は Hydrogen と Neon のみ"}</td>
                    <td>
                      {" "}
                      <a
                        href="https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/start/get-started-with-gemini-4"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {"Get started with Gemini 4"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td>{"4"}</td>
                    <td>
                      {"Neon で計画、Hydrogen で実行("}
                      <code>{"previous_interaction_id"}</code>
                      {")"}
                    </td>
                    <td>
                      {" "}
                      <a
                        href="https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/guides/gemini-4-neon.md.txt"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {"Google Cloud: Neon ガイド"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td>{"5"}</td>
                    <td>{"Long Decode は必要なワークロードのみ。継続方式を選ぶ"}</td>
                    <td>
                      {" "}
                      <a
                        href="https://ai.google.dev/gemini-api/docs/long-decode"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {"Long Decode ガイド"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td>{"6"}</td>
                    <td>{"移行は SDK 更新・パラメータ除去・出力上限見直しをチェックリスト化"}</td>
                    <td>
                      {" "}
                      <a
                        href="https://github.com/google-gemini/gemini-skills/blob/main/skills/gemini-api-dev/references/migration.md"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {"gemini-skills 移行リファレンス"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td>{"7"}</td>
                    <td>{"Argon の非推奨と転送、3.8 Flash 改定を踏まえ構成を見直す"}</td>
                    <td>
                      {" "}
                      <a
                        href="https://i10x.ai/news/google-deepmind-gemini-3-8-flash-hydrogen-upgrade-decisions-preview"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {"i10x(第三者が公式を引用)"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td>{"8"}</td>
                    <td>{"12/1 後の価格構成と level 別費用で役割を割り当てる"}</td>
                    <td>
                      {" "}
                      <a
                        href="https://getnadir.com/blog/gemini-4-neon-pricing-vs-carbon-december-flip-thinking-level/"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {"Nadir(第三者)"}
                      </a>
                      {" / "}
                      <a
                        href="https://aibirdview.com/blog/gemini-4-models-explained"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {"AI BirdView(第三者)"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td>{"9"}</td>
                    <td>
                      {"ベンチマークは第三者ランキングで継続確認(Knowledge #9、Coding #14 の報告)"}
                    </td>
                    <td>
                      {" "}
                      <a
                        href="https://benchlm.ai/models/gemini-4-hydrogen"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {"BenchLM(第三者)"}
                      </a>
                      {" / "}
                      <a
                        href="https://venturebeat.com/technology/google-launches-gemini-4-hydrogen-a-faster-smarter-pricier-flash-successor"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {"VentureBeat"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td>{"10"}</td>
                    <td>{"Antigravity の Orchestrator と並列エージェントの使い分け"}</td>
                    <td>
                      {" "}
                      <a
                        href="https://blog.google/innovation-and-ai/technology/developers-tools/build-with-gemini-4-hydrogen/"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {"Google: 開発者向けブログ"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td>{"11"}</td>
                    <td>{"Search・アプリ側の挙動を理解してユーザー体験を設計"}</td>
                    <td>
                      {" "}
                      <a
                        href="https://blog.google/products-and-platforms/products/search/gemini-4-hydrogen-search-upgrade/"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {"Google: Search ブログ"}
                      </a>{" "}
                    </td>
                  </tr>
                  <tr>
                    <td>{"12"}</td>
                    <td>{"安全性・限界はモデルカードで確認"}</td>
                    <td>
                      {" "}
                      <a
                        href="https://storage.googleapis.com/deepmind-media/Model-Cards/Gemini-4-Hydrogen-Model-Card.pdf"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {"モデルカード(PDF)"}
                      </a>{" "}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <h3 id="s10-h3-2">{"C. 情報の信頼性についての注意"}</h3>
            <ul>
              {" "}
              <li>
                {"価格・非対応機能・非推奨日程の一部は、第三者記事が公式ページを引用した内容です。"}
                <b>{"公式のモデルページ・料金表・非推奨ページで再確認"}</b>
                {"してください("}
                <a
                  href="https://ai.google.dev/gemini-api/docs/models/gemini-4-hydrogen"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {"モデルページ"}
                </a>
                {" / "}
                <a
                  href="https://ai.google.dev/gemini-api/docs/whats-new-gemini-4-hydrogen"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {"What's new"}
                </a>
                {")。"}
              </li>{" "}
              <li>
                {
                  "Simon Willison のブログは割引率を「75%」と記載していますが、公表価格($1.50 ÷ $4)から算出すると約62.5%です。本書は算出値を採用しています。"
                }
              </li>{" "}
              <li>
                {
                  "Simon Willison の SVG テストは単発の非公式比較で、コーディング性能の代表値ではありません。Google の公表ベンチマークは自社公表で、第三者の再現を待つものがあります。"
                }
              </li>{" "}
              <li>
                {
                  "本HTMLは、元のmd版の詳細(Long Decode の中断・再開の全手順、各移行ケースの図解など)を要点に絞っています。全文は md 版を参照してください。"
                }
              </li>{" "}
            </ul>
          </section>
        </main>
      </div>
    </div>
  );
}
