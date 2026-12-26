// @vitest-environment jsdom
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import styles from "./page.module.css";
import TocObserver from "./TocObserver";

let rect: ReturnType<typeof vi.spyOn>;
let position = 0;

function Harness() {
  return (
    <div id="hydrogen-guide" className={styles.root}>
      <div className={styles.layout}>
        <nav id="hydrogen-sidebar" className={styles.side} aria-label="目次">
          <h2>Gemini 4 Hydrogen</h2>
          {[0, 1, 2].map((i) => (
            <a key={i} href={`#s${i}`}>
              {`Section ${i}`}
            </a>
          ))}
        </nav>
        <main>
          {[0, 1, 2].map((i) => (
            <section key={i} id={`s${i}`} />
          ))}
        </main>
      </div>
      <TocObserver />
    </div>
  );
}

const sidebar = () => document.getElementById("hydrogen-sidebar") as HTMLElement;
const links = () => Array.from(sidebar().querySelectorAll("a"));
const active = () =>
  links()
    .filter((e) => e.getAttribute("aria-current") === "location")
    .map((e) => e.hash);
const highlighted = () =>
  links()
    .filter((e) => e.classList.contains(styles.on))
    .map((e) => e.hash);

beforeEach(() => {
  position = 0;
  Object.defineProperty(document.documentElement, "scrollHeight", {
    value: 10000,
    configurable: true,
  });
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
    cb(0);
    return 1;
  });
  rect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement
  ) {
    const i = ["s0", "s1", "s2"].indexOf(this.id);
    return { top: i < 0 ? 100 : i * 1000 - position, bottom: 200, height: 600 } as DOMRect;
  });
});

afterEach(() => {
  cleanup();
  rect.mockRestore();
  vi.restoreAllMocks();
  Object.defineProperty(window, "scrollY", { value: 0, configurable: true });
  Object.defineProperty(document.documentElement, "scrollHeight", { value: 0, configurable: true });
});

it("初期表示で先頭セクションをアクティブにしaria-currentとonクラスを同期する", () => {
  render(<Harness />);
  expect(active()).toEqual(["#s0"]);
  expect(highlighted()).toEqual(["#s0"]);
});

it("スクロールとresizeでアクティブセクションを遷移させる", () => {
  render(<Harness />);
  position = 1000;
  fireEvent.scroll(window);
  expect(active()).toEqual(["#s1"]);
  expect(highlighted()).toEqual(["#s1"]);

  position = 2000;
  fireEvent.resize(window);
  expect(active()).toEqual(["#s2"]);
  expect(highlighted()).toEqual(["#s2"]);
});

it("scrollMarginTopが25%閾値より大きくても見出し到達で選択する", () => {
  vi.spyOn(window, "getComputedStyle").mockReturnValue({
    scrollMarginTop: "400px",
  } as CSSStyleDeclaration);
  render(<Harness />);
  position = 600;
  fireEvent.scroll(window);
  expect(active()).toEqual(["#s1"]);
});

it("ページ最下部到達時は末尾セクションを選択する", () => {
  render(<Harness />);
  Object.defineProperty(window, "scrollY", { value: 10000, configurable: true });
  fireEvent.scroll(window);
  expect(active()).toEqual(["#s2"]);
});

it("連続スクロールをrequestAnimationFrameで1回に統合しunmountでキャンセルする", () => {
  const callbacks: FrameRequestCallback[] = [];
  const cancelSpy = vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => undefined);
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
    callbacks.push(cb);
    return 42;
  });
  const { unmount } = render(<Harness />);
  position = 1000;
  fireEvent.scroll(window);
  fireEvent.scroll(window);
  expect(callbacks).toHaveLength(1);
  callbacks[0](16);
  expect(active()).toEqual(["#s1"]);

  position = 2000;
  fireEvent.scroll(window);
  expect(callbacks).toHaveLength(2);
  unmount();
  expect(cancelSpy).toHaveBeenCalledWith(42);
});

it("scroll後にresizeしてからunmountしても予約済みrAFをキャンセルし切り離されたリンクを更新しない", () => {
  let nextId = 1;
  const pending = new Map<number, FrameRequestCallback>();
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
    const id = nextId++;
    pending.set(id, cb);
    return id;
  });
  const cancelSpy = vi.spyOn(window, "cancelAnimationFrame").mockImplementation((id) => {
    pending.delete(id);
  });

  const { unmount } = render(<Harness />);
  const detachedLinks = links();

  position = 1000;
  fireEvent.scroll(window);
  expect(pending.size).toBe(1);
  const scheduledId = Array.from(pending.keys())[0];

  fireEvent.resize(window);
  expect(active()).toEqual(["#s1"]);

  position = 2000;
  unmount();
  expect(cancelSpy).toHaveBeenCalledWith(scheduledId);
  expect(pending.size).toBe(0);

  for (const cb of Array.from(pending.values())) {
    cb(16);
  }
  expect(
    detachedLinks.filter((e) => e.getAttribute("aria-current") === "location").map((e) => e.hash)
  ).toEqual(["#s1"]);
  expect(detachedLinks.filter((e) => e.classList.contains(styles.on)).map((e) => e.hash)).toEqual([
    "#s1",
  ]);
});

it("サイドバーがスクロール可能かつ選択リンクが可視範囲外なら目次内をスクロールする", () => {
  render(<Harness />);
  const sb = sidebar();
  Object.defineProperty(sb, "scrollHeight", { value: 1200, configurable: true });
  Object.defineProperty(sb, "clientHeight", { value: 400, configurable: true });
  const link = links()[0];
  Object.defineProperty(link, "getBoundingClientRect", {
    value: () => ({ top: 900, bottom: 950, height: 50 }) as DOMRect,
    configurable: true,
  });
  const initial = sb.scrollTop;
  fireEvent.scroll(window);
  expect(sb.scrollTop).toBeGreaterThan(initial);
});

it("存在しないセクションIDを指すリンクがあってもクラッシュせず動作する", () => {
  render(
    <div id="hydrogen-guide" className={styles.root}>
      <nav id="hydrogen-sidebar" className={styles.side}>
        <a href="#missing">Missing</a>
        <a href="#real">Real</a>
      </nav>
      <main>
        <section id="real" />
      </main>
      <TocObserver />
    </div>
  );
  fireEvent.scroll(window);
  expect(sidebar().querySelectorAll("a")).toHaveLength(2);
});

it("unmountでscroll・resizeリスナーをすべて解除する", () => {
  const removeSpy = vi.spyOn(window, "removeEventListener");
  const { unmount } = render(<Harness />);
  unmount();
  expect(removeSpy.mock.calls.map((c) => c[0])).toEqual(
    expect.arrayContaining(["scroll", "resize"])
  );
});

it("マークアップが無い場合もmount・イベント・cleanupが安全に動作する", () => {
  const { unmount } = render(<TocObserver />);
  fireEvent.scroll(window);
  fireEvent.resize(window);
  unmount();
});
