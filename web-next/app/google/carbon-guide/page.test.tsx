// @vitest-environment jsdom
import fs from "node:fs";
import { cleanup, render } from "@testing-library/react";
import postcss from "postcss";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MERMAID_DIAGRAM_DECLARATION } from "@/lib/mermaid-diagram-types";
import { pageRegistry } from "@/lib/page-registry";
import Page, { metadata } from "./page";
import styles from "./page.module.css";
import expected from "./source-contract.json";
import expectedTree from "./structure-contract.json";

vi.mock("@/components/docs/MermaidDiagram", () => ({
  default: ({
    chart,
    theme,
    themeVariables,
  }: {
    chart: string;
    theme: string;
    themeVariables: Record<string, string>;
  }) => (
    <div data-testid="mermaid" data-theme={theme} data-vars={JSON.stringify(themeVariables)}>
      {chart}
    </div>
  ),
}));

const text = (e: Element) => (e.textContent ?? "").replace(/\s+/g, " ").trim();
const css = () => fs.readFileSync("app/google/carbon-guide/page.module.css", "utf8");

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement
  ) {
    const index = expected.toc.findIndex(([href]) => href === `#${this.id}`);
    return { top: index < 0 ? 100 : index * 1000, bottom: 200, height: 600 } as DOMRect;
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

for (const selector of [
  "h1",
  "h2",
  "h3",
  "h4",
  "p",
  "li",
  "ul",
  "ol",
  "blockquote",
  "pre code",
] as const) {
  it(`全文・順序・重複を保持: ${selector}`, () => {
    const { container } = render(<Page />);
    expect(
      Array.from(container.querySelectorAll(selector)).map((e) =>
        selector === "pre code" ? e.textContent : text(e)
      )
    ).toEqual(expected[selector]);
  });
}

for (const cls of ["hero", "footer", "brand"] as const) {
  it(`複合要素の原文を保持: ${cls}`, () => {
    const { container } = render(<Page />);
    expect(
      Array.from(container.querySelectorAll(`.${styles[cls]}`)).map((e) => {
        const clone = e.cloneNode(true) as Element;
        clone.querySelector('[data-testid="hero-dates"]')?.remove();
        return text(clone);
      })
    ).toEqual(expected[`.${cls}`]);
  });
}

it("全68見出しのレベルと原文、17セクションの境界、見出し階層の連続性を保持", () => {
  const { container } = render(<Page />);
  expect(
    Array.from(container.querySelectorAll("h1,h2,h3,h4")).map((e) => [e.localName, text(e)])
  ).toEqual(expected.headings.map(([tag, _id, txt]) => [tag, txt]));
  expect(
    Array.from(container.querySelectorAll("section")).map((e) => [
      e.id,
      Array.from(e.querySelectorAll("h1,h2,h3,h4")).map((h) => [h.localName, text(h)]),
    ])
  ).toEqual(expected.sections);
  let level = 0;
  for (const h of container.querySelectorAll("h1,h2,h3,h4")) {
    const next = Number(h.tagName[1]);
    expect(next - level).toBeLessThanOrEqual(1);
    level = next;
  }
});

it("25表192行の全セル型・結合・ID・全文と不正空白ノード不在を保持", () => {
  const { container } = render(<Page />);
  expect(
    Array.from(container.querySelectorAll("table")).map((t) =>
      Array.from(t.querySelectorAll("tr")).map((r) =>
        Array.from(r.children).map((c) => [
          c.localName,
          c.getAttribute("colspan"),
          c.getAttribute("rowspan"),
          c.id || null,
          text(c),
        ])
      )
    )
  ).toEqual(expected.tables);
  expect(
    Array.from(container.querySelectorAll("table,thead,tbody,tr")).flatMap((e) =>
      Array.from(e.childNodes).filter((n) => n.nodeType === 3)
    )
  ).toEqual([]);
});

it("全10リスト（ul×7・ol×3）の型・開始番号・直属全37項目・入れ子を完全一致", () => {
  const { container } = render(<Page />);
  expect(
    Array.from(container.querySelectorAll("ul,ol")).map((l) => [
      l.localName,
      l.getAttribute("start"),
      Array.from(l.children).map((e) => [e.localName, text(e)]),
      Array.from(l.querySelectorAll("ul,ol")).map((e) => e.localName),
    ])
  ).toEqual(expected.lists);
});

it("目次17リンクの文言・順序・到達先・初期選択と全ID一意性・全209内部リンク解決を保持", () => {
  const { container, getByTestId } = render(<Page />);
  const sidebarNav = getByTestId("sidebar-nav");
  expect(sidebarNav.getAttribute("aria-label")).toBe("目次");
  const links = Array.from(sidebarNav.querySelectorAll('[data-testid="sidebar-nav-link"]'));
  expect(links.map((a) => [a.getAttribute("href"), text(a)])).toEqual(expected.toc);
  for (const [index, [href]] of expected.toc.entries()) {
    expect(container.querySelector(href)?.querySelector("h2")?.textContent?.trim()).toBe(
      expected.h2[index]
    );
  }
  const headingIds = Array.from(container.querySelectorAll("h2,h3,h4")).map((h) => h.id);
  expect(headingIds.every(Boolean)).toBe(true);
  expect(new Set(headingIds).size).toBe(headingIds.length);
  const allIds = Array.from(container.querySelectorAll("[id]")).map((e) => e.id);
  expect(allIds).toEqual([...new Set(allIds)]);
  const idSet = new Set(allIds);
  const unresolved = Array.from(container.querySelectorAll('a[href^="#"]'))
    .map((a) => decodeURIComponent((a.getAttribute("href") ?? "").slice(1)))
    .filter((id) => !id || !idSet.has(id));
  expect(unresolved).toEqual([]);
  const cites = Array.from(container.querySelectorAll(`a.${styles.cite}`));
  expect(cites.map((a) => [a.getAttribute("href"), text(a)])).toEqual(expected.cites);
  for (const a of cites) {
    const id = (a.getAttribute("href") ?? "").slice(1);
    const cell = container.querySelector(`#${CSS.escape(id)}`);
    expect(cell, id).not.toBeNull();
    expect(cell?.matches('td[id^="src-"]'), id).toBe(true);
    expect(cell?.closest("tr")?.querySelector('a[href^="http"]')).not.toBeNull();
  }
  expect(links.filter((a) => a.getAttribute("aria-current") === "location")).toEqual([links[0]]);
  expect(links[0].classList.contains(styles.active)).toBe(true);
});

it("外部32リンクのURL・本文・順序・安全属性と内部htmlリンク不在を保持", () => {
  const { container } = render(<Page />);
  const links = Array.from(container.querySelectorAll('a[href^="http"]'));
  expect(links.map((a) => [a.getAttribute("href"), text(a)])).toEqual(expected.external);
  for (const a of links) {
    expect(a.getAttribute("target")).toBe("_blank");
    expect(a.getAttribute("rel")).toBe("noopener noreferrer");
  }
  expect(
    Array.from(container.querySelectorAll("a")).filter(
      (a) =>
        !/^https?:/.test(a.getAttribute("href") ?? "") && a.getAttribute("href")?.includes(".html")
    )
  ).toEqual([]);
});

it("9図の全文・順序・ラッパー・テーマ・themeVariables・左端配置・fallback段落を保持", () => {
  const { container } = render(<Page />);
  const diagrams = Array.from(container.querySelectorAll('[data-testid="mermaid"]'));
  expect(diagrams.map((e) => e.textContent)).toEqual(expected.diagrams);
  expect(
    Array.from(container.querySelectorAll(`.${styles["diagram-wrap"]} [data-testid="mermaid"]`))
  ).toEqual(diagrams);
  expect(
    Array.from(container.querySelectorAll(`.${styles["diagram-canvas"]}`)).map((e) =>
      e.getAttribute("data-diagram-id")
    )
  ).toEqual(expected.diagramIds);
  expect(
    Array.from(container.querySelectorAll(`.${styles["diagram-fallback"]}`)).map(text)
  ).toEqual(expected.diagramFallbacks);
  for (const e of diagrams) {
    expect(e.getAttribute("data-theme")).toBe("base");
    expect(JSON.parse(e.getAttribute("data-vars") ?? "{}")).toEqual(expected.theme);
    expect(e.textContent).toMatch(MERMAID_DIAGRAM_DECLARATION);
    expect(e.textContent).not.toMatch(/^\s|block-beta/);
  }
});

it("7コード例の改行・先頭インデント空白・行構造とhighlight.js 11.9.0全149トークンを保持", () => {
  const { container } = render(<Page />);
  const codeBlocks = Array.from(container.querySelectorAll('[data-testid="code-block"]'));
  expect(codeBlocks).toHaveLength(expected["pre code"].length);
  const codes = codeBlocks.map((b) => {
    const code = b.querySelector("code");
    expect(code).not.toBeNull();
    return code as Element;
  });
  expect(codes.map((e) => e.textContent)).toEqual(expected["pre code"]);
  expect(
    codes.map((e) =>
      Array.from(e.querySelectorAll(`.${styles.codeLine}`))
        .map((line) => line.textContent)
        .join("\n")
    )
  ).toEqual(expected["pre code"]);
  expect(
    codes.map((e) =>
      Array.from(e.querySelectorAll("span[class]"))
        .filter((s) => !s.classList.contains(styles.codeLine))
        .map((s) => [s.className, s.textContent])
    )
  ).toEqual(expected.tokens);
});

it("原本の外部stylesheet全2件（URL・SRI・crossorigin）を完全一致で保持", () => {
  const { container } = render(<Page />);
  expect(
    Array.from(container.querySelectorAll('link[rel="stylesheet"]')).map((e) => [
      e.getAttribute("href"),
      e.getAttribute("integrity"),
      e.getAttribute("crossorigin"),
    ])
  ).toEqual(expected.stylesheets);
});

it("事前接続はstylesheetの配信元だけで、フォントファイルの配信元へは行わない", () => {
  render(<Page />);
  // React が link を head へ巻き上げるため document 全体から探す
  expect(
    Array.from(document.querySelectorAll('link[rel="preconnect"]')).map((e) =>
      e.getAttribute("href")
    )
  ).toEqual(["https://fonts.googleapis.com"]);
});

it("metadataと全幅のlayout-rootを保持", () => {
  expect(metadata.title).toBe(expected.h1[0]);
  expect(typeof metadata.description).toBe("string");
  expect((metadata.description as string).length).toBeGreaterThan(20);
  // Next.js は alternates と openGraph を丸ごと置き換えるため、サイト共通の値も含めて固定する。
  expect(metadata.alternates).toEqual({
    canonical: "/google/carbon-guide",
    types: { "application/rss+xml": "/rss.xml" },
  });
  expect(metadata.openGraph).toEqual({
    type: "website",
    siteName: "AI Cost Simulator",
    locale: "ja_JP",
    alternateLocale: ["en_US"],
    title: metadata.title,
    description: metadata.description,
    url: "/google/carbon-guide",
  });
  const { getByTestId } = render(<Page />);
  const layoutRoot = getByTestId("layout-root");
  expect(layoutRoot.classList.contains(styles.layout)).toBe(true);
  expect(layoutRoot.parentElement?.classList.contains(styles.root)).toBe(true);
});

it("pageRegistry登録とヒーロー内の確認日・公開日表示を保持", () => {
  const entry = pageRegistry.find((p) => p.slug === "/google/carbon-guide");
  expect(entry).toEqual({
    slug: "/google/carbon-guide",
    title: "Gemini 4 Carbon 完全ガイド",
    group: "Providers",
    category: "Google",
    provider: "google",
    topics: ["google", "gemini", "carbon", "agent", "api", "cost", "security"],
    summary:
      "Gemini 4 Carbon の位置づけ・仕様・料金・モデル選定・thinking_level・long decode・Argon/3.xからの移行・マルチエージェント・セキュリティと評価を学ぶ中級〜上級ガイド。",
    addedAt: "2026-12-20",
    lastReviewed: "2026-12-20",
  });
  const { getByTestId } = render(<Page />);
  const dates = getByTestId("hero-dates");
  expect(dates.closest("header")?.classList.contains(styles.hero)).toBe(true);
  expect(
    Array.from(dates.querySelectorAll("time")).map((e) => [e.dateTime, e.textContent])
  ).toEqual([
    [entry?.lastReviewed, entry?.lastReviewed],
    [entry?.addedAt, entry?.addedAt],
  ]);
});

const normalized = (s: string) =>
  s.replace(/\s+/g, " ").trim().replace(/'/g, '"').replace(/\(\s+/g, "(").replace(/\s+\)/g, ")");
const scoped = (selector: string) =>
  selector
    .split(",")
    .map((s) => {
      s = s.trim();
      if ([":root", "html", "body"].includes(s)) return ".root";
      s = s.replace(/^body\.nav-open /, ".root.open ");
      s = s.replace(/(^|[ >+~])([a-z][a-z0-9-]*)(?=[\s.#:[>+~]|$)/g, "$1:global($2)");
      return s.startsWith(".root") ? s : `.root ${s}`;
    })
    .join(", ");

it("同一CSS規則内で同じプロパティを二重宣言しない（SonarQube css:S4656）", () => {
  const duplicates: string[] = [];
  postcss.parse(css()).walkRules((r) => {
    const props = r.nodes
      .filter((n): n is postcss.Declaration => n.type === "decl")
      .map((d) => d.prop);
    for (const prop of new Set(props.filter((p, i) => props.indexOf(p) !== i)))
      duplicates.push(`${r.selector} ${prop}`);
  });
  expect(duplicates).toEqual([]);
});

const SCROLL_OFFSET_SELECTORS = [
  ".root .section",
  ".root :global(h1)",
  ".root :global(h2)",
  ".root :global(h3)",
  ".root :global(h4)",
  '.root :global(td[id^="src-"])',
] as const;

const DESKTOP_SCROLL_MARGIN_TOP = "calc(var(--header-height, 60px) + 80px)";
const MOBILE_SCROLL_MARGIN_TOP =
  "max(calc(var(--header-height, 60px) + 80px), calc(var(--ch-height, 60px) + var(--ch-disclaimer-height, 0px) + var(--mobile-bar-height, 0px) + 16px))";

const scrollMarginsByMedia = (ast: postcss.Root, media: string | null) => {
  const result: Record<string, string> = {};
  ast.walkRules((rule) => {
    const ruleMedia =
      rule.parent?.type === "atrule" ? (rule.parent as postcss.AtRule).params : null;
    if (ruleMedia !== media) return;
    rule.walkDecls("scroll-margin-top", (declaration) => {
      for (const selector of rule.selector.split(",").map((s) => normalized(s))) {
        result[selector] = normalized(declaration.value);
      }
    });
  });
  return result;
};

it("原本60 CSS規則の全宣言・media条件を保持（図の配置は共有MermaidDiagramへ委譲）", () => {
  const ast = postcss.parse(css());
  const globalAst = postcss.parse(fs.readFileSync("app/globals.css", "utf8"));
  for (const source of expected.css) {
    if ([".diagram-canvas svg", ".mermaidTooltip"].includes(source.selector)) continue;
    if (source.selector === "html") {
      // globals.css は html { scroll-behavior: smooth } のみを持ち scroll-padding-top を持たないため、
      // 原本 html 規則の各宣言を globals.css（scroll-behavior）とページ側 scroll-margin-top（見出し＋出典セル）で個別に照合する。
      for (const [prop, val, important] of source.declarations) {
        if (prop === "scroll-behavior") {
          const globalHtmlDecls: [string, string, boolean][] = [];
          globalAst.walkRules((r) => {
            if (r.parent?.type === "atrule") return;
            if (
              r.selector
                .split(",")
                .map((s) => s.trim())
                .includes("html")
            ) {
              r.walkDecls((d) => {
                globalHtmlDecls.push([d.prop, normalized(d.value), !!d.important]);
              });
            }
          });
          expect(globalHtmlDecls).toContainEqual([prop, normalized(String(val)), !!important]);
        } else if (prop === "scroll-padding-top") {
          const expectedValue =
            source.media === "(max-width: 900px)"
              ? MOBILE_SCROLL_MARGIN_TOP
              : DESKTOP_SCROLL_MARGIN_TOP;
          expect(
            scrollMarginsByMedia(ast, source.media),
            `html ${source.media ?? "desktop"}`
          ).toEqual(
            Object.fromEntries(SCROLL_OFFSET_SELECTORS.map((selector) => [selector, expectedValue]))
          );
        } else {
          expect.unreachable(`未検証の原本 html 宣言: ${String(prop)}`);
        }
      }
      continue;
    }
    const rules: postcss.Rule[] = [];
    ast.walkRules((r) => {
      if (
        normalized(r.selector) === normalized(scoped(source.selector)) &&
        (r.parent?.type === "atrule" ? (r.parent as postcss.AtRule).params : null) === source.media
      )
        rules.push(r);
    });
    expect(
      rules.map((r) =>
        r.nodes
          .filter((n) => n.type === "decl")
          .map((n) => {
            const d = n as postcss.Declaration;
            return [d.prop, normalized(d.value), !!d.important];
          })
      ),
      source.selector
    ).toContainEqual(
      source.declarations
        .filter(
          (d, i, all) => !all.some((later, j) => j > i && later[0] === d[0] && (later[2] || !d[2]))
        )
        .filter(
          (d) =>
            ![".diagram-wrap", ".diagram-canvas"].includes(source.selector) ||
            !["display", "justify-content", "width"].includes(String(d[0]))
        )
        .map((d) => d.map((v) => (typeof v === "string" ? normalized(v) : v)))
    );
  }
});

const declarations = (selector: string) => {
  const result: Record<string, string> = {};
  postcss.parse(css()).walkRules((r) => {
    if (r.parent?.type === "atrule") return;
    if (
      !r.selector
        .split(",")
        .map((s) => s.trim())
        .includes(selector)
    )
      return;
    r.walkDecls((d) => {
      result[d.prop] = d.important ? `${normalized(d.value)} !important` : normalized(d.value);
    });
  });
  return result;
};

it("リストの点・番号・入れ子・padding-leftを保持", () => {
  expect(declarations(".root :global(ul)")["list-style-type"]).toBe("disc");
  expect(declarations(".root :global(ol)")["list-style-type"]).toBe("decimal");
  expect(declarations(".root :global(ul) :global(ul)")["list-style-type"]).toBe("circle");
  expect(declarations(".root :global(ul) :global(ul) :global(ul)")["list-style-type"]).toBe(
    "square"
  );
  expect(declarations(".root :global(ul)")["padding-left"]).toBe("1.5em");
  expect(declarations(".root :global(ol)")["padding-left"]).toBe("1.5em");
});

it("表全列左寄せ・アンカー余白（見出し＋出典セル）・pre codeリセット・codeLine・既定太字・fallback非表示を保持", () => {
  expect(css()).toMatch(
    /\.root :global\(th\),\s*\.root :global\(td\)\s*\{[^}]*text-align: left !important/
  );
  expect(scrollMarginsByMedia(postcss.parse(css()), null)).toEqual(
    Object.fromEntries(
      SCROLL_OFFSET_SELECTORS.map((selector) => [selector, DESKTOP_SCROLL_MARGIN_TOP])
    )
  );
  const preCode = declarations(".root :global(pre code)");
  expect(preCode.background).toBe("none");
  expect(preCode.border).toBe("none");
  expect(preCode.color).toBe("inherit");
  expect(declarations(".codeLine")["white-space"]).toBe("pre");
  expect(declarations(".layout").width).toBe("100%");
  for (const h of ["h1", "h2", "h3", "h4"]) {
    expect(declarations(`.root :global(${h})`)["font-weight"]).toBe("700");
  }
  expect(
    declarations(".root .diagram-canvas:has(:global(.mermaid:not(:empty))) .diagram-fallback")
      .display
  ).toBe("none");
});

it("900pxモバイル開閉・操作不能・共有ヘッダー＆実測モバイルバー配置・関連ページ補正を保持", () => {
  expect(css()).toMatch(
    /@media \(max-width: 900px\)[\s\S]*?\.root \.sidebar\s*\{[^}]*visibility: hidden;[^}]*pointer-events: none/
  );
  expect(css()).toMatch(
    /\.root\.open \.sidebar\s*\{[^}]*visibility: visible;[^}]*pointer-events: auto/
  );
  expect(declarations(".root .sidebar").top).toBe(
    "calc(var(--ch-height, 60px) + var(--ch-disclaimer-height, 0px) + var(--mobile-bar-height, 0px))"
  );
  expect(declarations(".root .mobile-bar").top).toBe(
    "calc(var(--ch-height, 60px) + var(--ch-disclaimer-height, 0px))"
  );
  expect(declarations("body:has(.root):global(.has-common-header)")["margin-top"]).toBe("0");
  expect(declarations("body:has(.root):global(.has-common-header)")["padding-top"]).toBe(
    "calc(var(--ch-height, 60px) + var(--ch-disclaimer-height, 0px))"
  );
  expect(declarations("body:has(.root) :global(#site-freshness-bar)").display).toBe("none");
  expect(declarations('body:has(.root) :global(nav[aria-label="関連ページ"])')["margin-left"]).toBe(
    "290px !important"
  );
  expect(scrollMarginsByMedia(postcss.parse(css()), "(max-width: 900px)")).toEqual(
    Object.fromEntries(
      SCROLL_OFFSET_SELECTORS.map((selector) => [selector, MOBILE_SCROLL_MARGIN_TOP])
    )
  );
});

it("生HTML注入・実行script・SVG寸法の上書きを禁止", () => {
  const source = fs.readFileSync("app/google/carbon-guide/page.tsx", "utf8");
  expect(source).not.toContain(["danger", "ously", "Set", "Inner", "HTML"].join(""));
  expect(source).not.toContain("<script");
  expect(css()).not.toMatch(/:global\(svg\)/);
});

it("原本の全装飾クラスを同じタグへ同じ順序で適用（overlayはa11yボタンとして配置）", () => {
  const { container } = render(<Page />);
  const layout = container.querySelector(`.${styles.root} > .${styles.layout}`) as Element;
  for (const [cls, tags] of Object.entries(expected.classElements)) {
    const nodes =
      cls === "layout"
        ? [layout]
        : Array.from(
            layout.querySelectorAll(`.${cls.startsWith("language-") ? cls : styles[cls]}`)
          );
    const expectedTags = cls === "overlay" ? ["button"] : tags;
    expect(
      nodes.map((e) => e.localName),
      cls
    ).toEqual(expectedTags);
  }
});

it("共有計算機の表専用スタイルとフッターが原本の書体・折返し・配置へ漏れない", () => {
  const expectedDefaults: Record<string, Record<string, string>> = {
    ".root .table-wrap :global(table)": { "font-size": "inherit" },
    ".root .table-wrap :global(thead)": { position: "static" },
    ".root .table-wrap :global(th)": {
      "font-family": "inherit",
      "font-size": "1rem",
      "text-transform": "none",
      "letter-spacing": "normal",
      "min-width": "0",
    },
    ".root .table-wrap :global(td)": { "font-family": "inherit" },
    ".root .table-wrap :global(tbody tr)": { "border-bottom": "none" },
    ".root .footer": {
      "border-top": "none",
      display: "block",
      "font-size": "inherit",
      "font-family": "inherit",
      "max-width": "none",
      margin: "0",
    },
  };
  for (const [selector, props] of Object.entries(expectedDefaults)) {
    const actual = declarations(selector);
    for (const [prop, value] of Object.entries(props)) {
      expect(actual[prop], `${selector} ${prop}`).toBe(value);
    }
  }
});

it("全要素ツリー（sidebar + main）のタグ・属性・本文・入れ子・図位置を原本と完全一致で照合", () => {
  const { getByTestId } = render(<Page />);
  const layout = getByTestId("layout-root").cloneNode(true) as Element;
  layout.querySelector('[data-testid="hero-dates"]')?.remove();
  layout.querySelector("#carbon-close")?.remove();

  function shape(n: Node): unknown {
    if (n.nodeType === 3) return n.textContent?.replace(/\s+/g, " ").trim() || null;
    if (!(n instanceof Element)) return null;
    const attrs: Record<string, string> = {};
    for (const k of ["href", "colspan", "rowspan", "start", "type"]) {
      const v = n.getAttribute(k);
      if (v !== null) attrs[k] = v;
    }
    if (n.localName === "code" && n.parentElement?.localName === "pre") {
      return ["code", {}, n.textContent];
    }
    if (n.hasAttribute("data-diagram-id")) {
      const fb = n.querySelector(`.${styles["diagram-fallback"]}`);
      return ["diagram", n.getAttribute("data-diagram-id"), fb ? text(fb) : ""];
    }
    return [
      n.localName,
      attrs,
      Array.from(n.childNodes)
        .map(shape)
        .filter((x) => x !== null),
    ];
  }

  const sidebarEl = layout.querySelector("aside");
  const mainEl = layout.querySelector("[data-guide-content]");
  expect(sidebarEl).not.toBeNull();
  expect(mainEl).not.toBeNull();
  expect({
    sidebar: shape(sidebarEl as Element),
    main: shape(mainEl as Element),
  }).toEqual(expectedTree);
});
