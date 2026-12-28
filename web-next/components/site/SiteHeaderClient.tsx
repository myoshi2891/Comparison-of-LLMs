"use client";

import type { ReactNode } from "react";
import { useEffect, useRef } from "react";

/** globals.css のヘッダーのデスクトップ表示と同じ条件。 */
const DESKTOP_QUERY = "(width > 1200px)";

/**
 * Attaches navigation event handlers and renders the provided content.
 *
 * @param children - The content rendered inside the header
 * @returns The provided content rendered without an additional wrapper
 */
export function SiteHeaderClient({ children }: { children: ReactNode }) {
  const syncCategoriesRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const nav = document.getElementById("common-header");
    if (!nav) return;
    const hamburger = nav.querySelector<HTMLElement>(".ch-hamburger");
    const linksList = nav.querySelector<HTMLElement>(".ch-links");
    const toggles = Array.from(nav.querySelectorAll<HTMLElement>(".ch-dropdown-toggle"));
    // F-4': Providers のみ 2 段ネストする。サブトグルはトップレベルとクラスを分ける
    // （同じ .ch-dropdown を共有すると closeAllDropdowns が親ごと閉じてしまう）。
    const subToggles = Array.from(nav.querySelectorAll<HTMLElement>(".ch-subdropdown-toggle"));
    if (!hamburger || !linksList) return;
    const megaMenus = Array.from(nav.querySelectorAll<HTMLElement>(".ch-megamenu"));
    const desktop = window.matchMedia(DESKTOP_QUERY);

    /**
     * メガメニューのカテゴリの aria-expanded を、実際に表示しているカテゴリに合わせる。
     * 優先順位は globals.css の表示規則と同じ（開いたもの > パネル内のフォーカス > ホバー > 既定）。
     * モバイルはアコーディオンなので、開いたものだけを true にする。
     */
    const syncCategories = () => {
      for (const menu of megaMenus) {
        const categories = Array.from(menu.querySelectorAll<HTMLElement>("li.ch-subdropdown"));
        const find = (test: (li: HTMLElement) => boolean) => categories.find(test);
        const opened = find((li) => li.classList.contains("ch-subdropdown-open"));
        const shown = desktop.matches
          ? (opened ??
            find((li) => li.querySelector(":scope > .ch-subsubmenu :focus-visible") !== null) ??
            find((li) => li.matches(":hover")) ??
            find((li) => li.classList.contains("ch-subdropdown-default")))
          : opened;
        for (const li of categories) {
          li.querySelector(":scope > .ch-subdropdown-toggle")?.setAttribute(
            "aria-expanded",
            String(li === shown)
          );
        }
      }
    };
    syncCategoriesRef.current = syncCategories;

    const closeSubDropdowns = (scope: ParentNode = nav) => {
      for (const t of scope.querySelectorAll<HTMLElement>(".ch-subdropdown-toggle")) {
        t.closest<HTMLElement>("li.ch-subdropdown")?.classList.remove("ch-subdropdown-open");
        t.setAttribute("aria-expanded", "false");
      }
      syncCategories();
    };

    const closeAllDropdowns = () => {
      for (const t of toggles) {
        const li = t.closest<HTMLElement>("li.ch-dropdown");
        li?.classList.remove("ch-dropdown-open");
        t.setAttribute("aria-expanded", "false");
      }
      closeSubDropdowns();
    };

    const closeMenu = () => {
      linksList.classList.remove("ch-open");
      hamburger.classList.remove("ch-open");
      hamburger.setAttribute("aria-expanded", "false");
    };

    const openMenu = () => {
      linksList.classList.add("ch-open");
      hamburger.classList.add("ch-open");
      hamburger.setAttribute("aria-expanded", "true");
    };

    const handleHamburger = (e: MouseEvent) => {
      e.stopPropagation();
      if (linksList.classList.contains("ch-open")) {
        closeMenu();
      } else {
        openMenu();
      }
    };

    const makeToggleHandler = (toggle: HTMLElement) => (e: MouseEvent) => {
      e.stopPropagation();
      const li = toggle.closest<HTMLElement>("li.ch-dropdown");
      if (!li) return;
      const wasOpen = li.classList.contains("ch-dropdown-open");
      closeAllDropdowns();
      if (!wasOpen) {
        li.classList.add("ch-dropdown-open");
        toggle.setAttribute("aria-expanded", "true");
      }
    };

    /**
     * サブトグルは closeAllDropdowns() を呼んではならない — 呼ぶと自分が属する
     * 親ドロップダウンまで閉じ、開いた直後にメニューごと消える。閉じるのは
     * 同じサブメニュー内の兄弟だけに限定する。
     */
    const makeSubToggleHandler = (toggle: HTMLElement) => (e: MouseEvent) => {
      e.stopPropagation();
      const li = toggle.closest<HTMLElement>("li.ch-subdropdown");
      const submenu = li?.parentElement;
      if (!li || !submenu) return;
      const wasOpen = li.classList.contains("ch-subdropdown-open");
      closeSubDropdowns(submenu);
      if (!wasOpen) {
        li.classList.add("ch-subdropdown-open");
        toggle.setAttribute("aria-expanded", "true");
        syncCategories();
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        closeAllDropdowns();
        closeMenu();
      }
    };

    const handleOutsideClick = (e: Event) => {
      const target = e.target as Node | null;
      if (target && !nav.contains(target)) {
        closeAllDropdowns();
        closeMenu();
      }
    };

    hamburger.addEventListener("click", handleHamburger);
    const toggleHandlers = toggles.map((t) => {
      const h = makeToggleHandler(t);
      t.addEventListener("click", h);
      return { t, h };
    });
    const subToggleHandlers = subToggles.map((t) => {
      const h = makeSubToggleHandler(t);
      t.addEventListener("click", h);
      return { t, h };
    });
    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("click", handleOutsideClick);
    const syncEvents = ["mouseover", "mouseleave", "focusin", "focusout"] as const;
    for (const menu of megaMenus) {
      for (const type of syncEvents) menu.addEventListener(type, syncCategories);
    }
    desktop.addEventListener("change", syncCategories);

    return () => {
      hamburger.removeEventListener("click", handleHamburger);
      for (const { t, h } of toggleHandlers) t.removeEventListener("click", h);
      for (const { t, h } of subToggleHandlers) t.removeEventListener("click", h);
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("click", handleOutsideClick);
      for (const menu of megaMenus) {
        for (const type of syncEvents) menu.removeEventListener(type, syncCategories);
      }
      desktop.removeEventListener("change", syncCategories);
    };
  }, []);

  // 画面遷移で既定カテゴリが変わったあとも合わせ直すため、描画のたびに実行する。
  useEffect(() => {
    syncCategoriesRef.current?.();
  });

  return <>{children}</>;
}
