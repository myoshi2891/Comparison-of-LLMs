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
const css = () => fs.readFileSync("app/google/hydrogen-guide/page.module.css", "utf8");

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

for (const selector of ["h1", "h2", "h3", "p", "li", "ul", "ol", "pre code"] as const) {
  it(`全文・順序・重複を保持: ${selector}`, () => {
    const { container } = render(<Page />);
    expect(
      Array.from(container.querySelectorAll(selector)).map((e) =>
        selector === "pre code" ? e.textContent : text(e)
      )
    ).toEqual(expected[selector]);
  });
}

for (const cls of ["hero", "note", "warn", "tag"] as const) {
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

it("全21見出しのレベルと原文、11セクションの境界、main内見出し階層の連続性を保持", () => {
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
  const main = container.querySelector("main");
  expect(main).not.toBeNull();
  const mainHeadings = Array.from((main as Element).querySelectorAll("h1,h2,h3,h4"));
  expect(mainHeadings.map((e) => [e.localName, text(e)])).toEqual(expected.mainHeadings);
  let level = 0;
  for (const h of mainHeadings) {
    const next = Number(h.tagName[1]);
    expect(next - level).toBeLessThanOrEqual(1);
    level = next;
  }
});

it("12表81行の全セル型・結合・全文と不正空白ノード不在を保持", () => {
  const { container } = render(<Page />);
  expect(
    Array.from(container.querySelectorAll("table")).map((t) =>
      Array.from(t.querySelectorAll("tr")).map((r) =>
        Array.from(r.children).map((c) => [
          c.localName,
          c.getAttribute("colspan"),
          c.getAttribute("rowspan"),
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

it("全6リスト（ul×5・ol×1）の型・開始番号・直属全31項目・入れ子を完全一致", () => {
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

it("目次11リンクの文言・順序・到達先・初期選択と全ID一意性・全内部リンク解決を保持", () => {
  const { container, getByTestId } = render(<Page />);
  const sidebarNav = getByTestId("sidebar-nav");
  expect(sidebarNav.getAttribute("aria-label")).toBe("目次");
  const links = Array.from(sidebarNav.querySelectorAll('[data-testid="sidebar-nav-link"]'));
  expect(links.map((a) => [a.getAttribute("href"), text(a)])).toEqual(expected.toc);
  for (const [index, [href]] of expected.toc.entries()) {
    expect(container.querySelector(href)?.querySelector("h2")?.textContent?.trim()).toBe(
      expected.sectionH2[index]
    );
  }
  const headingIds = Array.from(container.querySelectorAll("h2,h3")).map((h) => h.id);
  expect(headingIds.every(Boolean)).toBe(true);
  expect(new Set(headingIds).size).toBe(headingIds.length);
  const allIds = Array.from(container.querySelectorAll("[id]")).map((e) => e.id);
  expect(allIds).toEqual([...new Set(allIds)]);
  const idSet = new Set(allIds);
  const unresolved = Array.from(container.querySelectorAll('a[href^="#"]'))
    .map((a) => decodeURIComponent((a.getAttribute("href") ?? "").slice(1)))
    .filter((id) => !id || !idSet.has(id));
  expect(unresolved).toEqual([]);
  expect(links.filter((a) => a.getAttribute("aria-current") === "location")).toEqual([links[0]]);
  expect(links[0].classList.contains(styles.on)).toBe(true);
});

it("外部25リンクのURL・本文・順序・安全属性と内部htmlリンク不在を保持", () => {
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

it("callout（note×1・warn×2）のvariant属性と原文を保持", () => {
  const { container } = render(<Page />);
  const goodCallouts = Array.from(
    container.querySelectorAll('[data-testid="callout"][data-variant="good"]')
  );
  const warnCallouts = Array.from(
    container.querySelectorAll('[data-testid="callout"][data-variant="warn"]')
  );
  expect(goodCallouts.map(text)).toEqual(expected[".note"]);
  expect(warnCallouts.map(text)).toEqual(expected[".warn"]);
});

it("6図の全文・順序・ラッパー・テーマ・themeVariables・左端配置・tabIndexを保持", () => {
  const { container } = render(<Page />);
  const diagrams = Array.from(container.querySelectorAll('[data-testid="mermaid"]'));
  expect(diagrams.map((e) => e.textContent)).toEqual(expected.diagrams);
  const wrappers = Array.from(container.querySelectorAll(`.${styles.dg}`));
  expect(wrappers.map((w) => w.getAttribute("data-id"))).toEqual(expected.diagramIds);
  expect(wrappers.every((w) => w.getAttribute("tabindex") === "0")).toBe(true);
  expect(Array.from(container.querySelectorAll(`.${styles.dg} [data-testid="mermaid"]`))).toEqual(
    diagrams
  );
  for (const e of diagrams) {
    expect(e.getAttribute("data-theme")).toBe("dark");
    expect(JSON.parse(e.getAttribute("data-vars") ?? "{}")).toEqual(expected.theme);
    expect(e.textContent).toMatch(MERMAID_DIAGRAM_DECLARATION);
    expect(e.textContent).not.toMatch(/^\s|block-beta/);
  }
});

it("3コード例の改行・先頭インデント空白・行構造とhighlight.js 11.9.0全133トークンを保持", () => {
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

it("metadataと全幅のlayout-rootを保持", () => {
  expect(metadata.title).toBe("Gemini 4 Hydrogen 完全ガイド(中級〜上級者向け)");
  expect(typeof metadata.description).toBe("string");
  expect((metadata.description as string).length).toBeGreaterThan(20);
  // Next.js は alternates と openGraph を丸ごと置き換えるため、サイト共通の値も含めて固定する。
  expect(metadata.alternates).toEqual({
    canonical: "/google/hydrogen-guide",
    types: { "application/rss+xml": "/rss.xml" },
  });
  expect(metadata.openGraph).toEqual({
    type: "website",
    siteName: "AI Cost Simulator",
    locale: "ja_JP",
    alternateLocale: ["en_US"],
    title: metadata.title,
    description: metadata.description,
    url: "/google/hydrogen-guide",
  });
  const { getByTestId } = render(<Page />);
  const layoutRoot = getByTestId("layout-root");
  expect(layoutRoot.classList.contains(styles.layout)).toBe(true);
  expect(layoutRoot.parentElement?.classList.contains(styles.root)).toBe(true);
});

it("pageRegistry登録とヒーロー内の確認日・公開日表示を保持", () => {
  const entry = pageRegistry.find((p) => p.slug === "/google/hydrogen-guide");
  expect(entry).toEqual({
    slug: "/google/hydrogen-guide",
    title: "Gemini 4 Hydrogen 完全ガイド",
    group: "Providers",
    category: "Google",
    provider: "google",
    topics: ["google", "gemini", "hydrogen", "agent", "api", "cost", "security"],
    summary:
      "Gemini 4 Hydrogen の概要・モデル選定・4段階 thinking_level・3.8 Flash からの移行・Long Decode・Neon/Carbon との分業・コスト最適化・安全性を学ぶ中級〜上級ガイド。",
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
      s = s.replace(/(\.hljs-[a-z0-9_-]+)/g, ":global($1)");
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

it("原本42 CSS規則の全宣言・media条件を保持（図の配置は共有MermaidDiagramへ委譲）", () => {
  const ast = postcss.parse(css());
  for (const source of expected.css) {
    if (
      [
        ".dg svg",
        ".mermaidTooltip",
        // 原本のhtml規則はページのスクロール領域に効く規則で、globals.cssのhtml規則が担当する
        "html",
      ].includes(source.selector)
    )
      continue;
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
          (d) => source.selector !== ".dg" || !["display", "justify-content"].includes(String(d[0]))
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

it("リストの点・番号・入れ子・ブラウザ既定paddingを保持", () => {
  expect(declarations(".root :global(ul)")["list-style-type"]).toBe("disc");
  expect(declarations(".root :global(ol)")["list-style-type"]).toBe("decimal");
  expect(declarations(".root :global(ul) :global(ul)")["list-style-type"]).toBe("circle");
  expect(declarations(".root :global(ul) :global(ul) :global(ul)")["list-style-type"]).toBe(
    "square"
  );
  expect(declarations(".root :global(ul)")["padding-left"]).toBe("40px");
  expect(declarations(".root :global(ol)")["padding-left"]).toBe("40px");
});

it("表全列左寄せ・アンカー余白・pre codeリセット・codeLine・既定太字・hljs配色を保持", () => {
  expect(css()).toMatch(
    /\.root :global\(th\),\s*\.root :global\(td\)\s*\{[^}]*text-align: left !important/
  );
  expect(css()).toContain("scroll-margin-top: calc(var(--header-height, 60px) + 80px)");
  // 免責バナーの折り返しで高さが変わっても、見出しが固定ヘッダーに隠れない
  expect(declarations(".root")["--header-height"]).toBe(
    normalized("calc(var(--ch-height, 60px) + var(--ch-disclaimer-height, 0px))")
  );
  const preCode = declarations(".root :global(pre code)");
  expect(preCode.background).toBe("none");
  expect(preCode.border).toBe("none");
  expect(preCode.color).toBe("inherit");
  expect(declarations(".codeLine")["white-space"]).toBe("pre");
  expect(declarations(".layout").width).toBe("100%");
  for (const tag of ["h1", "h2", "h3", "b", "strong"]) {
    expect(declarations(`.root :global(${tag})`)["font-weight"]).toBe("700");
  }
  expect(declarations(".root :global(.hljs-keyword)").color).toBe("#ff9ac1");
  expect(declarations(".root :global(.hljs-string)").color).toBe("#9be28f");
  expect(declarations(".root :global(.hljs-comment)").color).toBe("#6f86a8");
});

it("900px通常フロー目次・共有ヘッダー配置・関連ページダークテーマ補正を保持", () => {
  expect(css()).toMatch(
    /@media \(max-width: 900px\)[\s\S]*?\.root \.side\s*\{[^}]*position: static;[^}]*width: auto/
  );
  expect(declarations(".root .side").top).toBe(
    "calc(var(--ch-height, 60px) + var(--ch-disclaimer-height, 0px))"
  );
  expect(declarations("body:has(.root):global(.has-common-header)")["margin-top"]).toBe("0");
  expect(declarations("body:has(.root):global(.has-common-header)")["padding-top"]).toBe(
    "calc(var(--ch-height, 60px) + var(--ch-disclaimer-height, 0px))"
  );
  expect(declarations("body:has(.root) :global(#site-freshness-bar)").display).toBe("none");
  expect(declarations('body:has(.root) :global(nav[aria-label="関連ページ"])')["margin-left"]).toBe(
    "270px !important"
  );
});

it("生HTML注入・実行script・SVG寸法の上書きを禁止", () => {
  const source = fs.readFileSync("app/google/hydrogen-guide/page.tsx", "utf8");
  expect(source).not.toContain(["danger", "ously", "Set", "Inner", "HTML"].join(""));
  expect(source).not.toContain("<script");
  expect(css()).not.toMatch(/:global\(svg\)/);
});

it("原本の全装飾クラスを同じタグへ同じ順序で適用", () => {
  const { container } = render(<Page />);
  const layout = container.querySelector(`.${styles.root} > .${styles.layout}`) as Element;
  for (const [cls, tags] of Object.entries(expected.classElements)) {
    const nodes =
      cls === "layout"
        ? [layout]
        : Array.from(
            layout.querySelectorAll(`.${cls.startsWith("language-") ? cls : styles[cls]}`)
          );
    expect(
      nodes.map((e) => e.localName),
      cls
    ).toEqual(tags);
  }
});

it("共有計算機の表専用スタイルが原本の書体・折返し・ヘッダー位置へ漏れない", () => {
  const expectedDefaults: Record<string, Record<string, string>> = {
    ".root .table-wrap :global(table)": { "font-size": "inherit" },
    ".root .table-wrap :global(th)": {
      "font-family": "inherit",
      "font-size": "1rem",
      "text-transform": "none",
      "letter-spacing": "normal",
      "white-space": "normal",
      "min-width": "0",
    },
    ".root .table-wrap :global(td)": { "font-family": "inherit" },
    ".root .table-wrap :global(tbody tr)": { "border-bottom": "none" },
    ".root .table-wrap :global(tbody tr:hover)": { background: "transparent" },
  };
  for (const [selector, props] of Object.entries(expectedDefaults)) {
    const actual = declarations(selector);
    for (const [prop, value] of Object.entries(props)) {
      expect(actual[prop], `${selector} ${prop}`).toBe(value);
    }
  }
});

it("全要素ツリー（layout配下）のタグ・属性・本文・入れ子・図位置を原本と完全一致で照合", () => {
  const { getByTestId } = render(<Page />);
  const layout = getByTestId("layout-root").cloneNode(true) as Element;
  layout.querySelector('[data-testid="hero-dates"]')?.remove();

  function shape(n: Node): unknown {
    if (n.nodeType === 3) return n.textContent?.replace(/\s+/g, " ").trim() || null;
    if (!(n instanceof Element)) return null;
    const attrs: Record<string, string> = {};
    for (const k of ["href", "colspan", "rowspan", "start", "type", "tabindex"]) {
      const v = n.getAttribute(k);
      if (v !== null) attrs[k] = v;
    }
    if (n.localName === "code" && n.parentElement?.localName === "pre") {
      return ["code", {}, n.textContent];
    }
    if (n.hasAttribute("data-id") && n.classList.contains(styles.dg)) {
      return ["diagram", n.getAttribute("data-id"), attrs];
    }
    return [
      n.localName,
      attrs,
      Array.from(n.childNodes)
        .map(shape)
        .filter((x) => x !== null),
    ];
  }

  expect(shape(layout)).toEqual(expectedTree);
});
