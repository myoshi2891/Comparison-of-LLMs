/**
 * グローバルナビ（SiteHeader）の CSS 契約。
 *
 * 背景: registry の増加で Providers ▸ Google が 21 件・Claude が 15 件になり、
 * 2 段目のフライアウト（.ch-subsubmenu）が縦 1 列・高さ上限なしで画面下へはみ出した。
 * モバイルの .ch-links も position: fixed で overflow が無く、展開するとスクロールできなかった。
 *
 * vitest は css: false で computed style を使えないため、既存のページ契約と同じく
 * postcss で globals.css を解析し、メディア条件ごとの宣言を完全一致で固定する。
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import postcss from "postcss";
import { describe, expect, it } from "vitest";

const root = postcss.parse(readFileSync(join(__dirname, "../app/globals.css"), "utf8"));

/** ヘッダーのデスクトップ表示。トップ行 10 グループ + GitHub が収まる幅（1,200px 超）から。 */
const DESKTOP = "(width > 1200px)";
/** ヘッダーのハンバーガー表示（1,200px 以下）。DESKTOP と厳密に補完し、端数幅の空白を作らない。 */
const MOBILE = "(width <= 1200px)";

type Decls = Record<string, string>;

/**
 * Collapses whitespace, including just inside parentheses, so multi-line CSS compares deterministically.
 *
 * @param value - The raw selector or declaration value
 * @returns The value with whitespace runs collapsed to single spaces
 */
function norm(value: string): string {
  return value
    .replace(/\s+/g, " ")
    .replace(/\( | \)/g, (paren) => paren.trim())
    .trim();
}

/**
 * Identifies the at-rule context that a rule belongs to.
 *
 * @param rule - The rule to inspect
 * @returns The normalized media params, another at-rule signature, or `""` for top-level rules
 */
function contextOf(rule: postcss.Rule): string {
  const parent = rule.parent;
  if (parent?.type !== "atrule") return "";
  const atRule = parent as postcss.AtRule;
  return atRule.name === "media" ? norm(atRule.params) : `@${atRule.name} ${norm(atRule.params)}`;
}

/**
 * Collects rules whose selector list matches exactly, in order, within one context.
 *
 * @param context - The at-rule context returned by `contextOf`
 * @param selectors - The expected selector list
 * @returns Every matching rule in source order
 */
function rulesFor(context: string, selectors: readonly string[]): postcss.Rule[] {
  const want = selectors.map(norm);
  const found: postcss.Rule[] = [];
  root.walkRules((rule) => {
    if (contextOf(rule) !== context) return;
    const got = rule.selectors.map(norm);
    if (got.length === want.length && got.every((s, i) => s === want[i])) found.push(rule);
  });
  return found;
}

/**
 * Converts a rule's declarations into a property map.
 *
 * @param rule - The rule to read
 * @returns Declarations keyed by property, with `!important` appended when present
 */
function declsOf(rule: postcss.Rule): Decls {
  const decls: Decls = {};
  rule.each((node) => {
    if (node.type !== "decl") return;
    decls[node.prop] = node.important ? `${norm(node.value)} !important` : norm(node.value);
  });
  return decls;
}

/**
 * Reads the declarations of the single rule that matches a selector list in one context.
 *
 * @param context - The at-rule context returned by `contextOf`
 * @param selectors - The expected selector list
 * @returns The declarations of the only matching rule
 */
function singleRule(context: string, selectors: readonly string[]): Decls {
  const rules = rulesFor(context, selectors);
  expect(rules, `${context || "(top level)"} ${selectors.join(", ")}`).toHaveLength(1);
  return declsOf(rules[0]);
}

describe("site header tokens and base panels", () => {
  it("defines a near-opaque panel background next to the header tokens", () => {
    const headerRoots: Decls[] = [];
    root.walkRules((rule) => {
      if (contextOf(rule) === "" && norm(rule.selector) === ":root") {
        const decls = declsOf(rule);
        if ("--ch-height" in decls) headerRoots.push(decls);
      }
    });
    expect(headerRoots).toEqual([
      {
        "--ch-bg": "rgba(13, 17, 23, 0.85)",
        "--ch-panel-bg": "rgba(13, 17, 23, 0.98)",
        "--ch-border": "#30363d",
        "--ch-text": "#eaf0f5",
        "--ch-text-hover": "#58a6ff",
        "--ch-height": "60px",
      },
    ]);
  });

  it("tightens the top-level gap on narrower desktops", () => {
    expect(singleRule("", [".ch-links"])).toEqual({
      display: "flex",
      "list-style": "none",
      margin: "0",
      padding: "0",
      gap: "clamp(1rem, 1.25vw, 1.5rem)",
      "align-items": "center",
    });
  });

  // 入れ子の backdrop-filter は .ch-nav（backdrop root）の内側では本文をぼかせず、
  // 0.85 透過の背後に表の数値が透けていた。パネルは不透明寄りの背景だけで描く。
  it("draws the first-level submenu flush to the header with an opaque panel", () => {
    expect(singleRule("", [".ch-submenu"])).toEqual({
      display: "none",
      position: "absolute",
      top: "100%",
      left: "50%",
      transform: "translateX(-50%)",
      "background-color": "var(--ch-panel-bg)",
      border: "1px solid var(--ch-border)",
      "border-radius": "8px",
      "list-style": "none",
      margin: "0",
      padding: "0.5rem 0",
      "min-width": "120px",
      "box-shadow": "0 8px 24px rgba(0, 0, 0, 0.4)",
      "z-index": "100000",
    });
  });

  it("draws the second-level submenu with the same opaque panel", () => {
    expect(singleRule("", [".ch-subsubmenu"])).toEqual({
      display: "none",
      position: "absolute",
      top: "0",
      left: "100%",
      "background-color": "var(--ch-panel-bg)",
      border: "1px solid var(--ch-border)",
      "border-radius": "8px",
      "list-style": "none",
      margin: "0",
      padding: "0.5rem 0",
      "min-width": "200px",
      "box-shadow": "0 8px 24px rgba(0, 0, 0, 0.4)",
      "z-index": "100001",
    });
  });
});

describe("site header breakpoints", () => {
  it("moves every header rule (except the disclaimer) to complementary 1200px width ranges", () => {
    const contexts = new Set<string>();
    root.walkRules((rule) => {
      const headerSelectors = rule.selectors
        .map(norm)
        .filter((s) => s.startsWith(".ch-") && !s.startsWith(".ch-disclaimer"));
      if (headerSelectors.length > 0) contexts.add(contextOf(rule));
    });
    expect([...contexts].sort()).toEqual(["", MOBILE, DESKTOP].sort());
    // 1200.5px などズーム・拡大縮小時の端数幅でも必ずモバイルかデスクトップのいずれかに一致する。
    expect(MOBILE).toBe("(width <= 1200px)");
    expect(DESKTOP).toBe("(width > 1200px)");
  });

  it("shows the hamburger toggle below the desktop breakpoint", () => {
    expect(singleRule(MOBILE, [".ch-hamburger"])).toEqual({ display: "flex" });
  });
});

describe("site header desktop dropdowns", () => {
  // ホバー領域をヘッダー全高へ広げ、トグルとパネルの隙間で :hover が途切れないようにする。
  it("stretches top-level items to the full header height", () => {
    expect(singleRule(DESKTOP, [".ch-links"])).toEqual({
      "align-self": "stretch",
      "align-items": "stretch",
    });
    expect(singleRule(DESKTOP, [".ch-links > li"])).toEqual({
      display: "flex",
      "align-items": "center",
    });
  });

  it("opens first-level submenus on hover or click", () => {
    expect(
      singleRule(DESKTOP, [".ch-dropdown:hover .ch-submenu", ".ch-dropdown-open .ch-submenu"])
    ).toEqual({ display: "block" });
  });

  // 基準の li はトグル幅（約 60px）しかなく、折り返しを許すと shrink-to-fit が min-content へ
  // 縮んで min-width: 120px に張り付く。max-content を明示し、26rem を超える題名だけを折り返す。
  it("caps flat dropdowns to the viewport and scrolls them vertically", () => {
    expect(singleRule(DESKTOP, [".ch-submenu:not(.ch-megamenu)"])).toEqual({
      width: "max-content",
      "max-width": "min(26rem, calc(100vw - 2rem))",
      "max-height": "calc(100dvh - var(--ch-height) - 1rem)",
      "overflow-y": "auto",
      "overscroll-behavior": "contain",
    });
    expect(singleRule(DESKTOP, [".ch-submenu:not(.ch-megamenu) a"])).toEqual({
      "white-space": "normal",
    });
  });

  // .ch-megamenu 内のカテゴリパネルは絶対配置。親に overflow を付けると切り取られる。
  it("never sets overflow on the mega menu or the bare submenu", () => {
    const offending: string[] = [];
    root.walkRules((rule) => {
      const selectors = rule.selectors.map(norm);
      if (!selectors.some((s) => s === ".ch-megamenu" || s === ".ch-submenu")) return;
      rule.each((node) => {
        if (node.type === "decl" && node.prop.startsWith("overflow")) {
          offending.push(`${contextOf(rule)} ${norm(rule.selector)} ${node.prop}`);
        }
      });
    });
    expect(offending).toEqual([]);
  });
});

describe("site header Providers mega menu", () => {
  it("anchors the mega panel to the header instead of the Providers item", () => {
    expect(singleRule(DESKTOP, [".ch-dropdown-mega"])).toEqual({ position: "static" });
    expect(singleRule(DESKTOP, [".ch-megamenu"])).toEqual({
      width: "min(64rem, calc(100vw - 2rem))",
      height: "min(32rem, calc(100dvh - var(--ch-height) - 1.5rem))",
      padding: "0.5rem",
    });
  });

  // レールはパネルの高さで打ち切り、単独で縦スクロールする。position を付けると絶対配置の
  // カテゴリパネルの基準がレールに移り、パネルがレールの中で切り取られる。
  // 幅を取るスクロールバーは、レールとパネルの間に入ると :hover が途切れるため、direction で左端に置く。
  it("lays categories out as a fixed-width rail that scrolls on its own", () => {
    expect(singleRule("", [".ch-megamenu-rail"])).toEqual({
      "list-style": "none",
      margin: "0",
      padding: "0",
    });
    expect(singleRule(DESKTOP, [".ch-megamenu-rail"])).toEqual({
      width: "12rem",
      height: "100%",
      "overflow-y": "auto",
      "overscroll-behavior": "contain",
      direction: "rtl",
    });
    expect(singleRule(DESKTOP, [".ch-megamenu-rail > .ch-subdropdown"])).toEqual({
      position: "static",
      direction: "ltr",
    });
  });

  it("fills the right side with a scrollable multi-column grid", () => {
    expect(singleRule(DESKTOP, [".ch-megamenu .ch-subsubmenu"])).toEqual({
      inset: "0.5rem 0.5rem 0.5rem 12.5rem",
      "min-width": "0",
      padding: "0.25rem 0.5rem 0.25rem 1rem",
      border: "none",
      "border-left": "1px solid var(--ch-border)",
      "border-radius": "0",
      "background-color": "transparent",
      "box-shadow": "none",
      "grid-template-columns": "repeat(auto-fill, minmax(15rem, 1fr))",
      "align-content": "start",
      gap: "2px 0.5rem",
      "overflow-y": "auto",
      "overscroll-behavior": "contain",
    });
    expect(singleRule(DESKTOP, [".ch-megamenu .ch-subsubmenu a"])).toEqual({
      padding: "0.5rem 0.75rem",
      "border-radius": "6px",
      "line-height": "1.45",
      "white-space": "normal",
    });
  });

  // レールとパネルの間に隙間があると、右へ移動する途中で :hover が外れ、表示が既定
  // カテゴリへ戻ってしまう。パネルの左端はレールの右端（padding + 幅）に一致させる。
  it("abuts the category panel to the rail so hover never falls into a gap", () => {
    const rem = (value: string) => {
      const match = /^(\d+(?:\.\d+)?)rem$/.exec(value);
      if (!match) throw new Error(`rem 値ではない: ${value}`);
      return Number(match[1]);
    };
    const panelPadding = rem(singleRule(DESKTOP, [".ch-megamenu"]).padding);
    const railWidth = rem(singleRule(DESKTOP, [".ch-megamenu-rail"]).width);
    const insetLeft = singleRule(DESKTOP, [".ch-megamenu .ch-subsubmenu"]).inset.split(" ")[3];
    expect(rem(insetLeft)).toBe(panelPadding + railWidth);
  });

  // 表示の優先順位: 開いたもの（クリック／キーボード操作） > パネル内にキーボードフォーカスがあるもの
  // > ホバー中 > 既定（現在地または先頭）。フォーカス中のリンクは、別カテゴリへのホバーで隠さない。
  const shownBy = (part: string) => [
    `.ch-megamenu-rail > .ch-subdropdown-open > ${part}`,
    `.ch-megamenu-rail:not(:has(> .ch-subdropdown-open)) > .ch-subdropdown:has(> .ch-subsubmenu :focus-visible) > ${part}`,
    `.ch-megamenu-rail:not(:has(> .ch-subdropdown-open, > .ch-subdropdown > .ch-subsubmenu :focus-visible)) > .ch-subdropdown:hover > ${part}`,
    `.ch-megamenu-rail:not(:has(> .ch-subdropdown-open, > .ch-subdropdown > .ch-subsubmenu :focus-visible, > .ch-subdropdown:hover)) > .ch-subdropdown-default > ${part}`,
  ];

  it("shows a category by open, then panel focus, then hover, then default", () => {
    expect(singleRule(DESKTOP, [".ch-megamenu-rail > .ch-subdropdown > .ch-subsubmenu"])).toEqual({
      display: "none",
    });
    expect(singleRule(DESKTOP, shownBy(".ch-subsubmenu"))).toEqual({ display: "grid" });
  });

  it("highlights the rail item of the shown category with the same precedence", () => {
    expect(singleRule(DESKTOP, shownBy(".ch-subdropdown-toggle"))).toEqual({
      "background-color": "rgba(88, 166, 255, 0.1)",
      color: "var(--ch-text-hover)",
      "box-shadow": "inset 2px 0 0 var(--ch-text-hover)",
    });
  });

  /**
   * Builds the smallest rail that the display rules can match, one panel link per category.
   *
   * @param stateOf - The state classes for the category at an index and for the link in its panel
   * @returns The detached rail element
   */
  function buildRail(stateOf: (index: number) => { item: string[]; link: string[] }): HTMLElement {
    const el = (tag: string, classes: string[], ...children: HTMLElement[]) => {
      const node = document.createElement(tag);
      node.classList.add(...classes);
      node.append(...children);
      return node;
    };
    const items = [0, 1, 2].map((i) => {
      const { item, link } = stateOf(i);
      return el(
        "li",
        ["ch-subdropdown", ...item],
        el("button", ["ch-subdropdown-toggle"]),
        el("ul", ["ch-subsubmenu"], el("li", [], el("a", link)))
      );
    });
    return el("ul", ["ch-megamenu-rail"], ...items);
  }

  // globals.css のセレクターを実際の DOM で評価し、どの状態の組み合わせでも表示は 1 枚だけで、
  // 優先順位どおりであることを確かめる。:hover と :focus-visible は jsdom で再現できないためクラスに置き換える。
  it("shows exactly one panel for every combination of open, focus and hover", () => {
    const display = new Map<string, string>();
    root.walkRules((rule) => {
      if (contextOf(rule) !== DESKTOP) return;
      const value = declsOf(rule).display;
      if (!value) return;
      for (const selector of rule.selectors.map(norm)) {
        if (!selector.startsWith(".ch-megamenu-rail") || !selector.endsWith(".ch-subsubmenu"))
          continue;
        display.set(
          selector.replaceAll(":focus-visible", ".is-focused").replaceAll(":hover", ".is-hovered"),
          value
        );
      }
    });
    const showing = [...display].filter(([, value]) => value === "grid").map(([s]) => s);
    expect(showing).toHaveLength(4);

    const states = [undefined, 0, 1, 2];
    for (const open of states) {
      for (const focused of states) {
        for (const hovered of states) {
          document.body.replaceChildren(
            buildRail((i) => ({
              item: [
                ...(i === 1 ? ["ch-subdropdown-default"] : []),
                ...(i === open ? ["ch-subdropdown-open"] : []),
                ...(i === hovered ? ["is-hovered"] : []),
              ],
              link: i === focused ? ["is-focused"] : [],
            }))
          );
          const shown = Array.from(document.querySelectorAll(".ch-subsubmenu")).flatMap(
            (panel, i) => (showing.some((selector) => panel.matches(selector)) ? [i] : [])
          );
          expect(shown, `open=${open} focused=${focused} hovered=${hovered}`).toEqual([
            open ?? focused ?? hovered ?? 1,
          ]);
        }
      }
    }
    document.body.replaceChildren();
  });
});

describe("site header mobile menu", () => {
  // 展開した Providers ▸ Google がビューポートより高くなっても最下部まで届くようにする。
  it("scrolls the expanded menu within the viewport", () => {
    expect(singleRule(MOBILE, [".ch-links"])).toEqual({
      position: "fixed",
      top: "var(--ch-height)",
      left: "0",
      right: "0",
      "max-height": "calc(100dvh - var(--ch-height))",
      "overflow-y": "auto",
      "overscroll-behavior": "contain",
      "background-color": "var(--ch-panel-bg)",
      "border-bottom": "1px solid var(--ch-border)",
      "flex-direction": "column",
      padding: "1rem 0",
      gap: "0",
      "clip-path": "polygon(0 0, 100% 0, 100% 0, 0 0)",
      transition:
        "clip-path 0.3s cubic-bezier(0.4, 0, 0.2, 1), visibility 0.3s cubic-bezier(0.4, 0, 0.2, 1)",
      "box-shadow": "0 10px 15px -3px rgba(0, 0, 0, 0.3)",
      visibility: "hidden",
      "pointer-events": "none",
    });
  });

  it("keeps sub-dropdowns as accordions below the desktop breakpoint", () => {
    expect(singleRule(MOBILE, [".ch-subdropdown-open > .ch-subsubmenu"])).toEqual({
      display: "block",
    });
  });
});
