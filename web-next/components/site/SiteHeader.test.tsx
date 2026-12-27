// Phase A [Green] contract test.
//
// Red 初稿では「SiteHeader は RSC 必須」と決めていたが、Next.js 16 App Router +
// output: 'export' の環境では RSC から pathname を参照する手段がなく
// (`usePathname` は Client 専用。`headers()` は SSG と相性が悪い)、
// SiteHeader は Client Component とし `usePathname()` で現在地を読むように
// 契約を反転した。構造・active 判定・GitHub 外部リンクの契約は Red のまま据え置き。

/**
 * Phase A 契約テスト (SiteHeader / 構造 + active 判定)。
 *
 * 役割分担:
 * - SiteHeader (Client Component): usePathname で現在地を取得しつつ、
 *   マークアップ・active 判定・navLinks の展開・GitHub 外部リンクの注入を担当。
 * - SiteHeaderClient (Client Component): hamburger/dropdown の
 *   開閉・Escape・外側クリックなど DOM インタラクションだけを束ねる。
 *
 * 固定する契約:
 * - ルート `<nav id="common-header" aria-label="Main Navigation" class="ch-nav">`。
 * - `<a class="ch-brand" href="/">LLM Studies</a>`。
 * - `<ul class="ch-links">` 配下に navLinks 由来の `<li>` が描画される。
 * - dropdown は `<li class="ch-dropdown">` > toggle + submenu 構造。
 * - pathname="/claude/skill" で該当 `<a>` に ch-active + aria-current="page"。
 * - 親 dropdown トグルにも ch-active が波及 (isParentActive 相当)。
 * - GitHub 外部リンクが末尾に target/rel 付きで描画される。
 * - 静的検査: 生 HTML 注入 API 名をソースに含まない (XSS 不使用証明)。
 * - 静的検査: `"use client"` ディレクティブが先頭にある (usePathname 依存のため必須)。
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { render } from "@testing-library/react";
import type { ReactElement } from "react";
import { describe, expect, it } from "vitest";
import { SiteHeader as RawSiteHeader } from "@/components/site/SiteHeader";

const SiteHeader = RawSiteHeader as unknown as (props: { pathname: string }) => ReactElement;

describe("Phase A - SiteHeader root structure", () => {
  it("renders <nav id=common-header aria-label='Main Navigation'>", () => {
    const { container } = render(<SiteHeader pathname="/" />);
    const nav = container.querySelector("nav#common-header");
    expect(nav).not.toBeNull();
    expect(nav?.getAttribute("aria-label")).toBe("Main Navigation");
    expect(nav?.className).toContain("ch-nav");
  });

  it("renders .ch-brand anchor pointing to /", () => {
    const { container } = render(<SiteHeader pathname="/" />);
    const brand = container.querySelector("a.ch-brand");
    expect(brand?.getAttribute("href")).toBe("/");
    expect(brand?.textContent).toBe("LLM Studies");
  });

  it("renders a .ch-links list", () => {
    const { container } = render(<SiteHeader pathname="/" />);
    expect(container.querySelector("ul.ch-links")).not.toBeNull();
  });
});

// F-4'（plans/008）: ナビは page-registry からの導出になり、トップレベルは
// 7 ドロップダウン（Providers / Agent 開発 / 開発プロセス / 運用・品質 / モデル・データ / 推薦書籍 / 資格試験）
// + Home / What's New / 検索 のフラットリンクへ集約された。Providers のみ 2 段ネストする。
describe("SiteHeader dropdown rendering", () => {
  it("renders 7 dropdowns (Providers / Agent 開発 / 開発プロセス / 運用・品質 / モデル・データ / 推薦書籍 / 資格試験) in order", () => {
    const { container } = render(<SiteHeader pathname="/" />);
    const dropdowns = container.querySelectorAll("li.ch-dropdown");
    expect(
      Array.from(dropdowns).map((li) => li.querySelector(".ch-dropdown-toggle")?.textContent)
    ).toEqual([
      "Providers",
      "Agent 開発",
      "開発プロセス",
      "運用・品質",
      "モデル・データ",
      "推薦書籍",
      "資格試験",
    ]);
  });

  it("each dropdown has a .ch-dropdown-toggle button with aria-haspopup=true", () => {
    const { container } = render(<SiteHeader pathname="/" />);
    const toggles = container.querySelectorAll("li.ch-dropdown > .ch-dropdown-toggle");
    expect(toggles.length).toBe(7);
    toggles.forEach((btn) => {
      expect(btn.getAttribute("aria-haspopup")).toBe("true");
    });
  });

  // メガメニュー（Providers）だけは、レールとカテゴリパネルを重ねる枠として <div> を使う。
  it("each dropdown has a .ch-submenu with at least one child", () => {
    const { container } = render(<SiteHeader pathname="/" />);
    const submenus = container.querySelectorAll("li.ch-dropdown > .ch-submenu");
    expect(Array.from(submenus).map((menu) => menu.tagName)).toEqual([
      "DIV",
      "UL",
      "UL",
      "UL",
      "UL",
      "UL",
      "UL",
    ]);
    submenus.forEach((ul) => {
      expect(ul.querySelectorAll("li").length).toBeGreaterThan(0);
    });
  });
});

describe("SiteHeader nested sub-dropdown rendering (Providers only)", () => {
  it("renders 8 sub-dropdowns (Claude / Google / Codex / Microsoft / Moonshot / DeepSeek / xAI / Zhipu(GLM)) under Providers", () => {
    const { container } = render(<SiteHeader pathname="/" />);
    const subs = container.querySelectorAll("li.ch-subdropdown");
    expect(subs.length).toBe(8);
    expect(Array.from(subs).map((li) => li.querySelector("button")?.textContent)).toEqual([
      "Claude",
      "Google",
      "Codex",
      "Microsoft",
      "Moonshot",
      "DeepSeek",
      "xAI",
      "Zhipu(GLM)",
    ]);
  });

  it("each sub-dropdown has a toggle with aria-haspopup and a .ch-subsubmenu <ul>", () => {
    const { container } = render(<SiteHeader pathname="/" />);
    const toggles = container.querySelectorAll("li.ch-subdropdown > .ch-subdropdown-toggle");
    expect(toggles.length).toBe(8);
    toggles.forEach((btn) => {
      expect(btn.getAttribute("aria-haspopup")).toBe("true");
    });
    const subsubmenus = container.querySelectorAll("li.ch-subdropdown > ul.ch-subsubmenu");
    expect(subsubmenus.length).toBe(8);
    subsubmenus.forEach((ul) => {
      expect(ul.querySelectorAll("li").length).toBeGreaterThan(0);
    });
  });

  it("nests sub-dropdowns inside the Providers submenu (not at top level)", () => {
    const { container } = render(<SiteHeader pathname="/" />);
    const stray = container.querySelectorAll("ul.ch-links > li.ch-subdropdown");
    expect(stray.length).toBe(0);
  });
});

// Providers は Google 21 件・Claude 15 件まで増え、縦 1 列のフライアウトが画面外へ
// はみ出した。サブグループを持つドロップダウンだけをメガメニュー（左: カテゴリ、
// 右: 多列グリッド）として描画するため、修飾クラスで対象を明示する。
describe("SiteHeader Providers mega menu markup", () => {
  it("marks only the nested Providers dropdown as a mega menu", () => {
    const { container } = render(<SiteHeader pathname="/" />);
    const megaToggles = container.querySelectorAll(
      "ul.ch-links > li.ch-dropdown.ch-dropdown-mega > .ch-dropdown-toggle"
    );
    expect(Array.from(megaToggles).map((t) => t.textContent)).toEqual(["Providers"]);

    const megaMenus = container.querySelectorAll(".ch-submenu.ch-megamenu");
    expect(megaMenus).toHaveLength(1);
    expect(megaMenus[0].parentElement?.classList.contains("ch-dropdown-mega")).toBe(true);
  });

  // 高さの低い画面でもすべてのカテゴリへ届くよう、レールだけを独立したスクロール領域にする。
  it("wraps the categories in a rail of their own", () => {
    const { container } = render(<SiteHeader pathname="/" />);
    const mega = container.querySelector(".ch-megamenu") as HTMLElement;
    expect(Array.from(mega.children).map((el) => `${el.tagName}.${el.className}`)).toEqual([
      "UL.ch-megamenu-rail",
    ]);
    expect(
      Array.from(mega.children[0].children).map((li) =>
        li.matches("li.ch-subdropdown") ? li.querySelector("button")?.textContent : li.tagName
      )
    ).toEqual([
      "Claude",
      "Google",
      "Codex",
      "Microsoft",
      "Moonshot",
      "DeepSeek",
      "xAI",
      "Zhipu(GLM)",
    ]);
  });

  // パネルを開いた直後に右側が空にならないよう、既定カテゴリを 1 つだけ示す。
  // 現在地を含むカテゴリを優先し、無ければ先頭カテゴリを既定にする。
  it.each([
    ["/", "Claude"],
    ["/agent/loop-engineering", "Claude"],
    ["/claude/skill", "Claude"],
    ["/google/carbon-guide", "Google"],
    ["/xai/grok-bot-guide", "xAI"],
  ])("pathname %s marks %s as the single default category", (pathname, expected) => {
    const { container } = render(<SiteHeader pathname={pathname} />);
    const defaults = container.querySelectorAll("li.ch-subdropdown.ch-subdropdown-default");
    expect(
      Array.from(defaults).map(
        (li) => li.querySelector(":scope > .ch-subdropdown-toggle")?.textContent
      )
    ).toEqual([expected]);
  });
});

describe("Phase A - SiteHeader active-path handling", () => {
  it("marks the matching leaf link with ch-active and aria-current=page", () => {
    const { container } = render(<SiteHeader pathname="/claude/skill" />);
    const active = container.querySelector("a.ch-active");
    expect(active).not.toBeNull();
    expect(active?.getAttribute("href")).toBe("/claude/skill");
    expect(active?.getAttribute("aria-current")).toBe("page");
  });

  // F-4': /claude/skill は Providers ▸ Claude ▸ Skill の 3 階層下にある。
  // 祖先の Providers トグルまで active が波及しないと、現在地が畳まれたメニューの
  // 中に埋もれて見えなくなる（isParentActive の再帰化がこれを担保する）。
  it("propagates ch-active to the top-level dropdown toggle when a nested leaf is active", () => {
    const { container } = render(<SiteHeader pathname="/claude/skill" />);
    const toggles = container.querySelectorAll("li.ch-dropdown > .ch-dropdown-toggle");
    const activeToggles = Array.from(toggles).filter((t) => t.className.includes("ch-active"));
    expect(activeToggles.length).toBe(1);
    expect(activeToggles[0].textContent).toContain("Providers");
  });

  it("propagates ch-active to the sub-dropdown toggle when a nested leaf is active", () => {
    const { container } = render(<SiteHeader pathname="/claude/skill" />);
    const subToggles = container.querySelectorAll("li.ch-subdropdown > .ch-subdropdown-toggle");
    const active = Array.from(subToggles).filter((t) => t.className.includes("ch-active"));
    expect(active.length).toBe(1);
    expect(active[0].textContent).toContain("Claude");
  });

  // 非ネストのグループ（Agent 開発）は 1 段のまま。サブトグルは active にならない。
  it("propagates ch-active to a flat group's toggle without touching sub-dropdowns", () => {
    const { container } = render(<SiteHeader pathname="/agent/loop-engineering" />);
    const toggles = container.querySelectorAll("li.ch-dropdown > .ch-dropdown-toggle");
    const activeToggles = Array.from(toggles).filter((t) => t.className.includes("ch-active"));
    expect(activeToggles.length).toBe(1);
    expect(activeToggles[0].textContent).toContain("Agent 開発");

    const subToggles = container.querySelectorAll("li.ch-subdropdown > .ch-subdropdown-toggle");
    const activeSubs = Array.from(subToggles).filter((t) => t.className.includes("ch-active"));
    expect(activeSubs.length).toBe(0);
  });

  it("does not add ch-active to any link when pathname is unrecognized", () => {
    const { container } = render(<SiteHeader pathname="/not-a-real-page" />);
    expect(container.querySelector("a.ch-active")).toBeNull();
  });
});

describe("Phase A - SiteHeader GitHub external link", () => {
  it("renders a trailing GitHub anchor with target=_blank and rel=noopener noreferrer", () => {
    const { container } = render(<SiteHeader pathname="/" />);
    const items = container.querySelectorAll("ul.ch-links > li");
    const lastItem = items[items.length - 1];
    const anchor = lastItem?.querySelector("a");
    expect(anchor?.getAttribute("href")).toMatch(/github\.com/);
    expect(anchor?.getAttribute("target")).toBe("_blank");
    expect(anchor?.getAttribute("rel")).toBe("noopener noreferrer");
  });
});

describe("Phase A - SiteHeader static source safety", () => {
  it("source file does not use React unsafe HTML injection API", () => {
    const source = readFileSync(join(__dirname, "SiteHeader.tsx"), "utf8");
    // API 名をリテラルで書かずに組み立てて検索 (Phase 5 XSS 監査パターン)。
    const unsafeApiName = ["danger", "ously", "Set", "Inner", "HTML"].join("");
    expect(source).not.toContain(unsafeApiName);
  });

  it("declares 'use client' on the first effective line (usePathname requires Client)", () => {
    const source = readFileSync(join(__dirname, "SiteHeader.tsx"), "utf8");
    const firstStmt = source.replace(/^\s*(\/\/[^\n]*\n|\/\*[\s\S]*?\*\/\s*\n?)*/g, "");
    expect(firstStmt).toMatch(/^["']use client["']/);
  });
});
