// Phase A [Red] contract test. Expected to FAIL until Green phase
// implements components/site/SiteHeaderClient.tsx with hamburger/dropdown
// toggle, Escape and outside-click close handlers.

/**
 * Phase A 契約テスト (SiteHeaderClient / インタラクション)。
 *
 * 役割分担:
 * - SiteHeader (RSC) が DOM 構造と navLinks 展開を担当。
 * - SiteHeaderClient が hamburger / dropdown の開閉・キーボード・
 *   外側クリック処理だけを引き受ける Client Component。
 *
 * 固定する契約:
 * - `"use client"` ディレクティブが先頭行に存在する。
 * - hamburger ボタン click で .ch-links に ch-open クラスが付与/除去される。
 * - dropdown toggle click で aria-expanded が false ↔ true に切替。
 * - Escape キー入力で dropdown が閉じる (aria-expanded=false に戻る)。
 * - 外側クリック (document.body) で menu と dropdown の両方が閉じる。
 * - hamburger の aria-expanded が menu 開閉と同期する。
 * - hamburger 内に .ch-bar が 3 本描画される。
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fireEvent, render } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SiteHeader as RawSiteHeader } from "@/components/site/SiteHeader";
import { SiteHeaderClient as RawClient } from "@/components/site/SiteHeaderClient";

const SiteHeaderClient = RawClient as unknown as (props: { children: ReactNode }) => ReactElement;

/**
 * 最小のテスト用 children:
 * SiteHeaderClient は RSC 側で組み立てた DOM を children で受け取って
 * インタラクションだけを付与するラッパーを想定する。テスト独立性のため
 * ここで期待する DOM の最小集合を注入する。
 */
const minimalNavDom = (
  <nav id="common-header" className="ch-nav" aria-label="Main Navigation">
    <button
      type="button"
      className="ch-hamburger"
      aria-controls="ch-menu"
      aria-expanded="false"
      aria-label="Toggle menu"
    >
      <span className="ch-bar" />
      <span className="ch-bar" />
      <span className="ch-bar" />
    </button>
    <ul id="ch-menu" className="ch-links">
      <li className="ch-dropdown">
        <button
          type="button"
          className="ch-dropdown-toggle"
          aria-expanded="false"
          aria-haspopup="true"
        >
          <span>Claude</span>
        </button>
        <ul className="ch-submenu">
          <li>
            <a href="/claude/skill">Skill</a>
          </li>
        </ul>
      </li>
    </ul>
  </nav>
);

/**
 * F-4'（plans/008）: Providers のみ 2 段ネストする。サブトグルは
 * `.ch-subdropdown-toggle` / `li.ch-subdropdown` / `ul.ch-subsubmenu` を使い、
 * トップレベルの `.ch-dropdown-*` とはクラスを分ける。
 */
const nestedNavDom = (
  <nav id="common-header" className="ch-nav" aria-label="Main Navigation">
    <button
      type="button"
      className="ch-hamburger"
      aria-controls="ch-menu"
      aria-expanded="false"
      aria-label="Toggle menu"
    >
      <span className="ch-bar" />
      <span className="ch-bar" />
      <span className="ch-bar" />
    </button>
    <ul id="ch-menu" className="ch-links">
      <li className="ch-dropdown">
        <button
          type="button"
          className="ch-dropdown-toggle"
          aria-expanded="false"
          aria-haspopup="true"
        >
          <span>Providers</span>
        </button>
        <ul className="ch-submenu">
          <li className="ch-subdropdown">
            <button
              type="button"
              className="ch-subdropdown-toggle"
              aria-expanded="false"
              aria-haspopup="true"
            >
              <span>Claude</span>
            </button>
            <ul className="ch-subsubmenu">
              <li>
                <a href="/claude/skill">Skill</a>
              </li>
            </ul>
          </li>
          <li className="ch-subdropdown">
            <button
              type="button"
              className="ch-subdropdown-toggle"
              aria-expanded="false"
              aria-haspopup="true"
            >
              <span>Google</span>
            </button>
            <ul className="ch-subsubmenu">
              <li>
                <a href="/google/skill">Skill</a>
              </li>
            </ul>
          </li>
        </ul>
      </li>
    </ul>
  </nav>
);

describe("Phase A - SiteHeaderClient directive", () => {
  it("declares 'use client' on the first effective line", () => {
    const source = readFileSync(join(__dirname, "SiteHeaderClient.tsx"), "utf8");
    const firstStmt = source.replace(/^\s*(\/\/[^\n]*\n|\/\*[\s\S]*?\*\/\s*\n?)*/g, "");
    expect(firstStmt).toMatch(/^["']use client["']/);
  });
});

describe("Phase A - SiteHeaderClient hamburger toggle", () => {
  it("renders 3 .ch-bar spans inside the hamburger", () => {
    const { container } = render(<SiteHeaderClient>{minimalNavDom}</SiteHeaderClient>);
    const bars = container.querySelectorAll(".ch-hamburger .ch-bar");
    expect(bars.length).toBe(3);
  });

  it("adds ch-open to .ch-links when hamburger is clicked", () => {
    const { container } = render(<SiteHeaderClient>{minimalNavDom}</SiteHeaderClient>);
    const hamburger = container.querySelector(".ch-hamburger") as HTMLElement;
    const links = container.querySelector(".ch-links") as HTMLElement;
    fireEvent.click(hamburger);
    expect(links.className).toContain("ch-open");
  });

  it("syncs hamburger aria-expanded with menu state", () => {
    const { container } = render(<SiteHeaderClient>{minimalNavDom}</SiteHeaderClient>);
    const hamburger = container.querySelector(".ch-hamburger") as HTMLElement;
    expect(hamburger.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(hamburger);
    expect(hamburger.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(hamburger);
    expect(hamburger.getAttribute("aria-expanded")).toBe("false");
  });
});

describe("Phase A - SiteHeaderClient dropdown toggle", () => {
  it("flips dropdown aria-expanded false -> true on click", () => {
    const { container } = render(<SiteHeaderClient>{minimalNavDom}</SiteHeaderClient>);
    const toggle = container.querySelector(".ch-dropdown-toggle") as HTMLElement;
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
  });

  it("closes dropdown on Escape keydown", () => {
    const { container } = render(<SiteHeaderClient>{minimalNavDom}</SiteHeaderClient>);
    const toggle = container.querySelector(".ch-dropdown-toggle") as HTMLElement;
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
  });
});

describe("F-4' - SiteHeaderClient nested sub-dropdown", () => {
  const openProviders = (container: HTMLElement) => {
    const parent = container.querySelector(".ch-dropdown-toggle") as HTMLElement;
    fireEvent.click(parent);
    return parent;
  };

  it("flips sub-dropdown aria-expanded false -> true on click", () => {
    const { container } = render(<SiteHeaderClient>{nestedNavDom}</SiteHeaderClient>);
    openProviders(container);
    const sub = container.querySelector(".ch-subdropdown-toggle") as HTMLElement;
    expect(sub.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(sub);
    expect(sub.getAttribute("aria-expanded")).toBe("true");
  });

  // リグレッション防止: 親トグルの makeToggleHandler は closeAllDropdowns() を呼ぶため、
  // サブトグルが li.ch-dropdown を共有すると自分の親ごと閉じてしまう。
  // サブトグル専用ハンドラは closeAllDropdowns() を呼んではならない。
  it("does NOT close the parent dropdown when a sub-dropdown is opened", () => {
    const { container } = render(<SiteHeaderClient>{nestedNavDom}</SiteHeaderClient>);
    const parent = openProviders(container);
    expect(parent.getAttribute("aria-expanded")).toBe("true");

    const sub = container.querySelector(".ch-subdropdown-toggle") as HTMLElement;
    fireEvent.click(sub);

    expect(parent.getAttribute("aria-expanded")).toBe("true");
    expect(container.querySelector("li.ch-dropdown")?.className.includes("ch-dropdown-open")).toBe(
      true
    );
  });

  it("closes sibling sub-dropdowns when another sub-dropdown opens", () => {
    const { container } = render(<SiteHeaderClient>{nestedNavDom}</SiteHeaderClient>);
    openProviders(container);
    const [claude, google] = Array.from(
      container.querySelectorAll<HTMLElement>(".ch-subdropdown-toggle")
    );

    fireEvent.click(claude);
    expect(claude.getAttribute("aria-expanded")).toBe("true");

    fireEvent.click(google);
    expect(google.getAttribute("aria-expanded")).toBe("true");
    expect(claude.getAttribute("aria-expanded")).toBe("false");
  });

  it("closes every level on Escape", () => {
    const { container } = render(<SiteHeaderClient>{nestedNavDom}</SiteHeaderClient>);
    const parent = openProviders(container);
    const sub = container.querySelector(".ch-subdropdown-toggle") as HTMLElement;
    fireEvent.click(sub);

    fireEvent.keyDown(document, { key: "Escape" });
    expect(parent.getAttribute("aria-expanded")).toBe("false");
    expect(sub.getAttribute("aria-expanded")).toBe("false");
  });

  it("closes every level on outside click", () => {
    const { container } = render(<SiteHeaderClient>{nestedNavDom}</SiteHeaderClient>);
    const parent = openProviders(container);
    const sub = container.querySelector(".ch-subdropdown-toggle") as HTMLElement;
    fireEvent.click(sub);

    fireEvent.click(document.body);
    expect(parent.getAttribute("aria-expanded")).toBe("false");
    expect(sub.getAttribute("aria-expanded")).toBe("false");
  });
});

// メガメニューは、クリックしなくても既定・ホバー・フォーカスのカテゴリを 1 つ表示する。
// aria-expanded は、クリックの有無ではなく実際に表示しているカテゴリと一致させる。
describe("SiteHeaderClient mega menu aria-expanded", () => {
  const SiteHeader = RawSiteHeader as unknown as (props: { pathname: string }) => ReactElement;
  let desktop = true;
  let changeListeners: Array<() => void> = [];

  beforeEach(() => {
    desktop = true;
    changeListeners = [];
    vi.spyOn(window, "matchMedia").mockImplementation(
      (query: string) =>
        ({
          get matches() {
            return query === "(width > 1200px)" && desktop;
          },
          media: query,
          addEventListener: (_type: string, listener: () => void) => changeListeners.push(listener),
          removeEventListener: (_type: string, listener: () => void) => {
            changeListeners = changeListeners.filter((l) => l !== listener);
          },
        }) as unknown as MediaQueryList
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const setDesktop = (value: boolean) => {
    desktop = value;
    for (const listener of changeListeners) listener();
  };
  const category = (name: string) => {
    const toggle = Array.from(
      document.querySelectorAll<HTMLElement>(".ch-subdropdown-toggle")
    ).find((t) => t.textContent === name) as HTMLElement;
    return { toggle, li: toggle.closest("li.ch-subdropdown") as HTMLElement };
  };
  const expanded = () =>
    Array.from(document.querySelectorAll(".ch-subdropdown-toggle"))
      .filter((t) => t.getAttribute("aria-expanded") === "true")
      .map((t) => t.textContent);

  // jsdom は :hover を再現せず、キーボードで得た :focus-visible もマウスイベントのたびに解除する。
  // ブラウザと同じく、対象のカテゴリだけを :hover に一致させ、フォーカスがある間は :focus-visible を保つ。
  let hovered: HTMLElement | null = null;
  const hover = (name: string | null) => {
    const { matches, querySelector } = Element.prototype;
    const mega = document.querySelector(".ch-megamenu") as HTMLElement;
    for (const li of document.querySelectorAll<HTMLElement>("li.ch-subdropdown")) {
      li.matches = (selector: string) =>
        selector === ":hover" ? li === hovered : matches.call(li, selector);
      li.querySelector = (selector: string) =>
        querySelector.call(li, selector.replace(":focus-visible", ":focus"));
    }
    hovered = name === null ? null : category(name).li;
    if (hovered) fireEvent.mouseOver(hovered);
    else fireEvent.mouseLeave(mega);
  };

  it("reports the default category as expanded on desktop", () => {
    render(<SiteHeader pathname="/google/carbon-guide" />);
    expect(expanded()).toEqual(["Google"]);
  });

  it("follows hover, and returns to the default when the pointer leaves", () => {
    render(<SiteHeader pathname="/" />);
    expect(expanded()).toEqual(["Claude"]);
    hover("Codex");
    expect(expanded()).toEqual(["Codex"]);
    hover(null);
    expect(expanded()).toEqual(["Claude"]);
  });

  it("keeps an opened category expanded while another one is hovered", () => {
    render(<SiteHeader pathname="/" />);
    fireEvent.click(category("Google").toggle);
    hover("Codex");
    expect(expanded()).toEqual(["Google"]);
    fireEvent.click(category("Google").toggle);
    expect(expanded()).toEqual(["Codex"]);
  });

  it("keeps the category that contains keyboard focus expanded while another one is hovered", () => {
    render(<SiteHeader pathname="/" />);
    const link = category("Claude").li.querySelector(".ch-subsubmenu a") as HTMLElement;
    link.focus();
    hover("Google");
    expect(expanded()).toEqual(["Claude"]);
    link.blur();
    expect(expanded()).toEqual(["Google"]);
  });

  it("collapses every category on mobile until one is opened", () => {
    desktop = false;
    render(<SiteHeader pathname="/google/carbon-guide" />);
    expect(expanded()).toEqual([]);
    hover("Codex");
    expect(expanded()).toEqual([]);
    fireEvent.click(category("Codex").toggle);
    expect(expanded()).toEqual(["Codex"]);
    fireEvent.click(category("Codex").toggle);
    expect(expanded()).toEqual([]);
  });

  it("resyncs when the breakpoint is crossed, the route changes, or the menu is dismissed", () => {
    const { rerender, unmount } = render(<SiteHeader pathname="/" />);
    setDesktop(false);
    expect(expanded()).toEqual([]);
    setDesktop(true);
    expect(expanded()).toEqual(["Claude"]);

    rerender(<SiteHeader pathname="/xai/grok-bot-guide" />);
    expect(expanded()).toEqual(["xAI"]);

    fireEvent.click(category("Google").toggle);
    expect(expanded()).toEqual(["Google"]);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(expanded()).toEqual(["xAI"]);

    unmount();
    expect(changeListeners).toEqual([]);
  });
});

describe("Phase A - SiteHeaderClient outside click", () => {
  it("closes menu and dropdown when clicking outside the nav", () => {
    const { container } = render(<SiteHeaderClient>{minimalNavDom}</SiteHeaderClient>);
    const hamburger = container.querySelector(".ch-hamburger") as HTMLElement;
    const toggle = container.querySelector(".ch-dropdown-toggle") as HTMLElement;
    const links = container.querySelector(".ch-links") as HTMLElement;

    fireEvent.click(hamburger);
    fireEvent.click(toggle);
    expect(links.className).toContain("ch-open");
    expect(toggle.getAttribute("aria-expanded")).toBe("true");

    fireEvent.click(document.body);
    expect(links.className).not.toContain("ch-open");
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
  });
});
