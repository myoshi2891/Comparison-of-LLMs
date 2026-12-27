// @vitest-environment jsdom
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import styles from "./page.module.css";
import TocObserver from "./TocObserver";

let width: number;
let rect: ReturnType<typeof vi.spyOn>;
let position = 0;

function Harness() {
  return (
    <div id="carbon-guide" className={styles.root}>
      <div className={styles.layout}>
        <div id="carbon-drawer">
          <aside id="carbon-sidebar" className={styles.sidebar}>
            <nav aria-label="目次">
              {[0, 1, 2].map((i) => (
                <a key={i} href={`#s${i}`}>
                  {i}
                </a>
              ))}
            </nav>
            <button id="carbon-close" type="button" hidden>
              目次を閉じる
            </button>
          </aside>
        </div>
        <button id="carbon-backdrop" type="button" aria-label="目次を閉じる" tabIndex={-1} />
        <div className={styles.main} data-guide-content="">
          <div id="carbon-mobile-bar" className={styles["mobile-bar"]}>
            <button
              id="carbon-menu"
              type="button"
              aria-expanded="false"
              aria-label="目次を開く"
              aria-controls="carbon-sidebar"
            >
              目次
            </button>
          </div>
          {[0, 1, 2].map((i) => (
            <section key={i} id={`s${i}`} />
          ))}
        </div>
      </div>
      <TocObserver />
    </div>
  );
}

const root = () => document.getElementById("carbon-guide") as HTMLElement;
const drawer = () => document.getElementById("carbon-drawer") as HTMLElement;
const sidebar = () => document.getElementById("carbon-sidebar") as HTMLElement;
const menu = () => document.getElementById("carbon-menu") as HTMLElement;
const closeBtn = () => document.getElementById("carbon-close") as HTMLElement;
const backdrop = () => document.getElementById("carbon-backdrop") as HTMLElement;
const sections = () =>
  Array.from(document.querySelectorAll<HTMLElement>("[data-guide-content] > section"));
/** 本文のうち、モバイルバー以外がすべて inert かどうか。混在していれば失敗させる。 */
const contentInert = () => {
  const values = new Set(sections().map((section) => section.inert === true));
  expect(values.size).toBe(1);
  return values.has(true);
};
const links = () => Array.from(sidebar().querySelectorAll("a"));
const active = () =>
  links()
    .filter((e) => e.getAttribute("aria-current") === "location")
    .map((e) => e.hash);

const state = (open: boolean) => {
  expect(menu().getAttribute("aria-expanded")).toBe(String(open));
  expect(menu().getAttribute("aria-label")).toBe(open ? "目次を閉じる" : "目次を開く");
  expect(root().classList.contains(styles.open)).toBe(open);
  expect(sidebar().inert).toBe(window.innerWidth <= 900 && !open);
  const modal = window.innerWidth <= 900 && open;
  expect(drawer().getAttribute("role")).toBe(modal ? "dialog" : null);
  expect(drawer().getAttribute("aria-modal")).toBe(modal ? "true" : null);
  expect(drawer().getAttribute("aria-label")).toBe(modal ? "ページ内目次" : null);
  expect(closeBtn().hidden).toBe(window.innerWidth > 900);
};

beforeEach(() => {
  width = window.innerWidth;
  Object.defineProperty(window, "innerWidth", { value: 800, configurable: true });
  position = 0;
  Object.defineProperty(document.documentElement, "scrollHeight", {
    value: 10000,
    configurable: true,
  });
  rect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement
  ) {
    if (this.id === "carbon-mobile-bar") {
      return { top: 0, bottom: 48, height: 48 } as DOMRect;
    }
    const i = ["s0", "s1", "s2"].indexOf(this.id);
    return { top: i < 0 ? 100 : i * 1000 - position, bottom: 200, height: 600 } as DOMRect;
  });
});

afterEach(() => {
  cleanup();
  rect.mockRestore();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Object.defineProperty(window, "innerWidth", { value: width, configurable: true });
  Object.defineProperty(window, "scrollY", { value: 0, configurable: true });
  Object.defineProperty(document.documentElement, "scrollHeight", { value: 0, configurable: true });
});

it("初期選択とモバイル閉状態・inert・モバイルバー高さ測定を同期する", () => {
  render(<Harness />);
  expect(active()).toEqual(["#s0"]);
  expect(root().style.getPropertyValue("--mobile-bar-height")).toBe("48px");
  state(false);
});

it("ドロワーを開いている間も「目次を閉じる」ボタンを操作できる", () => {
  render(<Harness />);
  fireEvent.click(menu());
  state(true);
  // fireEvent は inert な要素にも届くため、祖先に inert が無いことを直接確かめる。
  const inertAncestors: string[] = [];
  for (let node: HTMLElement | null = menu(); node; node = node.parentElement) {
    if (node.inert) inertAncestors.push(node.id || node.className || node.tagName);
  }
  expect(inertAncestors).toEqual([]);
  expect(contentInert()).toBe(true);
  menu().focus();
  fireEvent.click(menu());
  state(false);
  expect(contentInert()).toBe(false);
  expect(document.activeElement).toBe(menu());
});

it("トグル往復でaria・クラス・dialog属性・inertを同期する", () => {
  render(<Harness />);
  fireEvent.click(menu());
  state(true);
  fireEvent.click(menu());
  state(false);
});

it("背景クリックと閉じるボタンで閉じフォーカスをメニューボタンへ戻す", () => {
  render(<Harness />);
  fireEvent.click(menu());
  backdrop().focus();
  fireEvent.click(backdrop());
  state(false);
  expect(contentInert()).toBe(false);
  expect(document.activeElement).toBe(menu());

  fireEvent.click(menu());
  closeBtn().focus();
  fireEvent.click(closeBtn());
  state(false);
  expect(contentInert()).toBe(false);
  expect(document.activeElement).toBe(menu());
});

it("Escapeのみで閉じフォーカスを戻し、閉状態では本文のフォーカスを奪わない", () => {
  render(<Harness />);
  fireEvent.click(menu());
  links()[0].focus();
  fireEvent.keyDown(document, { key: "Enter" });
  state(true);
  fireEvent.keyDown(document, { key: "Escape" });
  state(false);
  expect(document.activeElement).toBe(menu());

  const contentBtn = document.createElement("button");
  sections()[0].appendChild(contentBtn);
  contentBtn.focus();
  fireEvent.keyDown(document, { key: "Escape" });
  expect(document.activeElement).toBe(contentBtn);
});

it("目次リンククリックで閉じる", () => {
  render(<Harness />);
  fireEvent.click(menu());
  fireEvent.click(links()[1]);
  state(false);
  expect(document.activeElement).toBe(menu());
});

it("900pxを跨いでdesktopのinert解除・閉じるボタン非表示とフォーカス退避を行う", () => {
  render(<Harness />);
  fireEvent.click(menu());
  closeBtn().focus();
  Object.defineProperty(window, "innerWidth", { value: 901, configurable: true });
  fireEvent.resize(window);
  state(false);
  expect(sidebar().inert).toBe(false);
  expect(contentInert()).toBe(false);
  expect(document.activeElement).toBe(links()[0]);

  Object.defineProperty(window, "innerWidth", { value: 900, configurable: true });
  fireEvent.resize(window);
  state(false);
});

it("メニューにフォーカスがある状態でdesktop化すると現在の目次リンクへ移す", () => {
  render(<Harness />);
  position = 1000;
  fireEvent.scroll(window);
  expect(active()).toEqual(["#s1"]);
  menu().focus();
  Object.defineProperty(window, "innerWidth", { value: 901, configurable: true });
  fireEvent.resize(window);
  expect(document.activeElement).toBe(links()[1]);
});

it("スクロール・resize・scrollMarginTop閾値・最下部到達でセクションを選択する", () => {
  render(<Harness />);
  position = 1000;
  fireEvent.scroll(window);
  expect(active()).toEqual(["#s1"]);
  position = 2000;
  fireEvent.resize(window);
  expect(active()).toEqual(["#s2"]);

  position = 0;
  fireEvent.scroll(window);
  vi.spyOn(window, "getComputedStyle").mockReturnValue({
    scrollMarginTop: "400px",
  } as CSSStyleDeclaration);
  position = 600;
  fireEvent.scroll(window);
  expect(active()).toEqual(["#s1"]);

  Object.defineProperty(window, "scrollY", { value: 10000, configurable: true });
  fireEvent.scroll(window);
  expect(active()).toEqual(["#s2"]);
});

it("目次の選択リンクが可視範囲外なら目次内をスクロールする", () => {
  render(<Harness />);
  const link = links()[0];
  Object.defineProperty(link, "getBoundingClientRect", {
    value: () => ({ top: 900, bottom: 950, height: 50 }) as DOMRect,
    configurable: true,
  });
  const initial = sidebar().scrollTop;
  fireEvent.scroll(window);
  expect(sidebar().scrollTop).toBeGreaterThan(initial);
});

it("ResizeObserverでモバイルバーの高さを監視し、unmount時にdisconnectと変数削除を行う", () => {
  const observe = vi.fn();
  const disconnect = vi.fn();
  const callbacks: Array<() => void> = [];
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(cb: () => void) {
        callbacks.push(cb);
      }
      observe = observe;
      disconnect = disconnect;
    }
  );
  const { unmount } = render(<Harness />);
  const bar = document.getElementById("carbon-mobile-bar") as HTMLElement;
  expect(observe).toHaveBeenCalledWith(bar);
  expect(root().style.getPropertyValue("--mobile-bar-height")).toBe("48px");
  rect.mockImplementation(function (this: HTMLElement) {
    if (this.id === "carbon-mobile-bar") return { top: 0, bottom: 64, height: 64 } as DOMRect;
    return { top: 100, bottom: 200, height: 600 } as DOMRect;
  });
  callbacks[0]?.();
  expect(root().style.getPropertyValue("--mobile-bar-height")).toBe("64px");
  const r = root();
  unmount();
  expect(disconnect).toHaveBeenCalledTimes(1);
  expect(r.style.getPropertyValue("--mobile-bar-height")).toBe("");
});

it.each([
  ["Escape", () => fireEvent.keyDown(document, { key: "Escape" })],
  ["閉じるボタン", () => fireEvent.click(closeBtn())],
  ["背景", () => fireEvent.click(backdrop())],
])("サイトヘッダーは%sでドロワーを閉じるまで操作できない", (_name, dismiss) => {
  render(
    <>
      <header id="common-header">
        <button className="ch-hamburger" type="button">
          メニュー
        </button>
      </header>
      <Harness />
    </>
  );
  const header = document.getElementById("common-header") as HTMLElement;
  fireEvent.click(menu());
  state(true);
  expect(header.inert).toBe(true);
  dismiss();
  state(false);
  expect(header.inert).toBe(false);
  expect(document.activeElement).toBe(menu());
});

it("モバイル開時に背景要素をinert化し、閉じた際に元のinert状態へ厳密復元する", () => {
  render(
    <>
      <div id="external-active" />
      <div id="external-already-inert" />
      <Harness />
    </>
  );
  const extActive = document.getElementById("external-active") as HTMLElement;
  const extInert = document.getElementById("external-already-inert") as HTMLElement;
  extInert.inert = true;

  fireEvent.click(menu());
  expect(extActive.inert).toBe(true);
  expect(extInert.inert).toBe(true);
  expect(contentInert()).toBe(true);
  expect(document.activeElement).toBe(links()[0]);

  fireEvent.keyDown(document, { key: "Escape" });
  expect(extActive.inert).toBe(false);
  expect(extInert.inert).toBe(true);
  expect(contentInert()).toBe(false);
});

it("ドロワーを開くと現在の目次リンクへフォーカスし、現在地が無ければ先頭リンクへ移す", () => {
  render(<Harness />);
  position = 1000;
  fireEvent.scroll(window);
  expect(active()).toEqual(["#s1"]);
  fireEvent.click(menu());
  state(true);
  expect(document.activeElement).toBe(links()[1]);

  fireEvent.keyDown(document, { key: "Escape" });
  position = 2000;
  fireEvent.scroll(window);
  expect(active()).toEqual(["#s2"]);
  fireEvent.click(menu());
  expect(document.activeElement).toBe(links()[2]);

  fireEvent.keyDown(document, { key: "Escape" });
  links()[2].removeAttribute("aria-current");
  fireEvent.click(menu());
  expect(document.activeElement).toBe(links()[0]);
});

it("目次リンクが無い場合は閉じるボタンへフォーカスする", () => {
  render(
    <div id="carbon-guide">
      <div id="carbon-drawer">
        <aside id="carbon-sidebar">
          <button id="carbon-close" type="button" hidden>
            目次を閉じる
          </button>
        </aside>
      </div>
      <button id="carbon-menu" type="button">
        目次
      </button>
      <TocObserver />
    </div>
  );
  fireEvent.click(menu());
  expect(document.activeElement).toBe(closeBtn());
});

it("開いたままのresizeではフォーカス位置を奪わず、デスクトップ幅ではinert化しない", () => {
  render(<Harness />);
  fireEvent.click(menu());
  links()[2].focus();
  fireEvent.resize(window);
  expect(document.activeElement).toBe(links()[2]);
  expect(contentInert()).toBe(true);

  Object.defineProperty(window, "innerWidth", { value: 901, configurable: true });
  fireEvent.resize(window);
  expect(document.activeElement).toBe(links()[2]);
  expect(contentInert()).toBe(false);
  fireEvent.click(menu());
  expect(contentInert()).toBe(false);
});

describe("モバイルドロワーのTabフォーカス閉じ込め", () => {
  const renderWithOutside = () =>
    render(
      <>
        <header id="common-header">
          <a id="header-link" href="/">
            Home
          </a>
        </header>
        <Harness />
        <button id="related-page" type="button">
          関連ページ
        </button>
      </>
    );
  const pressTab = (shiftKey = false) => !fireEvent.keyDown(document, { key: "Tab", shiftKey });

  it("末尾の閉じるボタンからTabで先頭の目次リンクへ循環する", () => {
    renderWithOutside();
    fireEvent.click(menu());
    closeBtn().focus();
    expect(pressTab()).toBe(true);
    expect(document.activeElement).toBe(links()[0]);
  });

  it("先頭の目次リンクからShift+Tabで末尾の閉じるボタンへ循環する", () => {
    renderWithOutside();
    fireEvent.click(menu());
    links()[0].focus();
    expect(pressTab(true)).toBe(true);
    expect(document.activeElement).toBe(closeBtn());
  });

  it("途中の目次リンクではブラウザ既定のTab移動を止めない", () => {
    renderWithOutside();
    fireEvent.click(menu());
    links()[1].focus();
    expect(pressTab()).toBe(false);
    expect(pressTab(true)).toBe(false);
  });

  it("ガイド外へ出たフォーカスは先頭リンク（Shift+Tabなら末尾）へ引き戻す", () => {
    renderWithOutside();
    fireEvent.click(menu());
    (document.getElementById("related-page") as HTMLElement).focus();
    expect(pressTab()).toBe(true);
    expect(document.activeElement).toBe(links()[0]);
  });

  it("閉状態やデスクトップ幅ではTab移動に介入しない", () => {
    renderWithOutside();
    menu().focus();
    expect(pressTab()).toBe(false);
    fireEvent.click(menu());
    Object.defineProperty(window, "innerWidth", { value: 901, configurable: true });
    fireEvent.resize(window);
    expect(pressTab()).toBe(false);
  });
});

it("unmountで全リスナー・属性・inert・開状態を解除する", () => {
  const remove = vi.spyOn(window, "removeEventListener");
  const { unmount } = render(<Harness />);
  const r = root();
  const s = sidebar();
  const d = drawer();
  const c = closeBtn();
  const m = menu();
  const content = sections();
  fireEvent.click(m);
  unmount();
  expect(s.inert).toBe(false);
  expect(content.map((section) => section.inert)).toEqual([false, false, false]);
  expect(r.classList.contains(styles.open)).toBe(false);
  expect(d.getAttribute("role")).toBeNull();
  expect(d.getAttribute("aria-modal")).toBeNull();
  expect(m.getAttribute("aria-expanded")).toBe("false");
  expect(c.hidden).toBe(true);
  expect(fireEvent.keyDown(document, { key: "Tab" })).toBe(true);
  expect(remove.mock.calls.map((call) => call[0])).toEqual(
    expect.arrayContaining(["scroll", "resize"])
  );
});

it("マークアップが無い場合もmount・イベント・cleanupが安全に動作する", () => {
  const { unmount } = render(<TocObserver />);
  fireEvent.scroll(window);
  fireEvent.resize(window);
  fireEvent.keyDown(document, { key: "Escape" });
  unmount();
});
