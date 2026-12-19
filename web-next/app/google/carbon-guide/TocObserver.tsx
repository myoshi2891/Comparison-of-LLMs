"use client";
import { useEffect } from "react";
import styles from "./page.module.css";

/** 目次追従、モバイルバー高さ実測とモバイルドロワーの操作制御を同期する。 */
export default function TocObserver() {
  useEffect(() => {
    const root = document.getElementById("carbon-guide");
    const drawer = document.getElementById("carbon-drawer");
    const sidebar = document.getElementById("carbon-sidebar");
    const menu = document.getElementById("carbon-menu");
    const closeButton = document.getElementById("carbon-close");
    const backdrop = document.getElementById("carbon-backdrop");
    const mobileBar = document.getElementById("carbon-mobile-bar");
    const links = Array.from(sidebar?.querySelectorAll<HTMLAnchorElement>("a") ?? []);
    const main = root?.querySelector<HTMLElement>("[data-guide-content]") ?? null;
    const siteHeader = document.getElementById("common-header");
    const siteHeaderControls = Array.from(
      siteHeader?.querySelectorAll<HTMLElement>(
        ".ch-hamburger, .ch-dropdown-toggle, .ch-subdropdown-toggle"
      ) ?? []
    );
    const sections = links.map((link) =>
      document.getElementById((link.getAttribute("href") ?? "").slice(1))
    );
    let wasOpen = false;
    const background = new Map<HTMLElement, boolean>();
    const keep = [drawer, backdrop].filter((el): el is HTMLElement => el !== null);

    const inertBackground = () => {
      if (background.size > 0) return;
      const ancestors = new Set<Element>();
      for (const el of keep) {
        for (
          let node: Element | null = el;
          node && node !== document.body;
          node = node.parentElement
        ) {
          ancestors.add(node);
        }
      }
      for (const node of ancestors) {
        for (const sibling of Array.from(node.parentElement?.children ?? [])) {
          if (!(sibling instanceof HTMLElement) || ancestors.has(sibling)) continue;
          if (background.has(sibling)) continue;
          background.set(sibling, sibling.inert === true);
          sibling.inert = true;
        }
      }
    };

    const restoreBackground = () => {
      for (const [el, prior] of background) el.inert = prior;
      background.clear();
    };

    const isMobile = () => window.innerWidth <= 900;

    const sync = (open: boolean, restoreFocus = true) => {
      root?.classList.toggle(styles.open, open);
      menu?.setAttribute("aria-expanded", String(open));
      menu?.setAttribute("aria-label", open ? "目次を閉じる" : "目次を開く");
      const mobile = isMobile();
      const modal = mobile && open;
      if (drawer) {
        if (modal) {
          drawer.setAttribute("role", "dialog");
          drawer.setAttribute("aria-modal", "true");
          drawer.setAttribute("aria-label", "ページ内目次");
        } else {
          drawer.removeAttribute("role");
          drawer.removeAttribute("aria-modal");
          drawer.removeAttribute("aria-label");
        }
      }
      if (!mobile && document.activeElement === closeButton) {
        (links.find((a) => a.getAttribute("aria-current") === "location") ?? links[0])?.focus();
      }
      if (closeButton) closeButton.hidden = !mobile;
      if (!modal) restoreBackground();
      if (sidebar) {
        const hidden = mobile && !open;
        if (restoreFocus && hidden && (wasOpen || sidebar.contains(document.activeElement))) {
          menu?.focus();
        }
        sidebar.inert = hidden;
      }
      if (modal) inertBackground();
      if (main) main.inert = modal;
      if (modal && !wasOpen) (links[0] ?? closeButton)?.focus();
      wasOpen = open;
    };

    const close = () => sync(false);
    const closeForSiteHeader = (event: Event) => {
      if (!wasOpen) return;
      sync(false, false);
      (event.currentTarget as HTMLElement | null)?.focus();
    };
    const toggle = () => sync(!root?.classList.contains(styles.open));

    const containFocus = (event: KeyboardEvent) => {
      if (!closeButton || !wasOpen || !isMobile()) return;
      const stops = [...links, closeButton];
      const first = stops[0];
      const last = stops[stops.length - 1];
      const edge = event.shiftKey ? first : last;
      const active = document.activeElement;
      if (active !== edge && stops.some((stop) => stop === active)) return;
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
    };

    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
      if (event.key === "Tab") containFocus(event);
    };

    const measure = () => {
      if (mobileBar) {
        root?.style.setProperty(
          "--mobile-bar-height",
          `${mobileBar.getBoundingClientRect().height}px`
        );
      }
    };
    const observer =
      typeof ResizeObserver !== "undefined" && mobileBar ? new ResizeObserver(measure) : null;
    if (mobileBar) observer?.observe(mobileBar);

    const update = () => {
      const h = document.documentElement;
      let current = 0;
      sections.forEach((section, index) => {
        if (!section) return;
        const margin = Number.parseFloat(window.getComputedStyle(section).scrollMarginTop);
        const threshold = Math.max(
          window.innerHeight * 0.25,
          (Number.isFinite(margin) ? margin : 0) + 1
        );
        if (section.getBoundingClientRect().top <= threshold) current = index;
      });
      if (
        h.scrollHeight > window.innerHeight &&
        window.innerHeight + window.scrollY >= h.scrollHeight - 4
      ) {
        current = links.length - 1;
      }
      links.forEach((link, index) => {
        link.classList.toggle(styles.active, index === current);
        if (index === current) link.setAttribute("aria-current", "location");
        else link.removeAttribute("aria-current");
      });
      const active = links[current];
      if (active && sidebar) {
        const r = active.getBoundingClientRect();
        const sr = sidebar.getBoundingClientRect();
        if (r.top < sr.top + 60 || r.bottom > sr.bottom - 20) {
          sidebar.scrollTop += r.top - sr.top - sr.height / 3;
        }
      }
    };

    const resize = () => {
      const menuHadFocus = document.activeElement === menu;
      measure();
      sync(isMobile() && Boolean(root?.classList.contains(styles.open)));
      update();
      if (!isMobile() && menuHadFocus) {
        (links.find((a) => a.getAttribute("aria-current") === "location") ?? links[0])?.focus();
      }
    };

    menu?.addEventListener("click", toggle);
    siteHeaderControls.forEach((control) => {
      control.addEventListener("click", closeForSiteHeader);
    });
    closeButton?.addEventListener("click", close);
    backdrop?.addEventListener("click", close);
    document.addEventListener("keydown", key);
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", resize);
    links.forEach((link) => {
      link.addEventListener("click", close);
    });
    measure();
    sync(false);
    update();

    return () => {
      observer?.disconnect();
      menu?.removeEventListener("click", toggle);
      siteHeaderControls.forEach((control) => {
        control.removeEventListener("click", closeForSiteHeader);
      });
      closeButton?.removeEventListener("click", close);
      backdrop?.removeEventListener("click", close);
      document.removeEventListener("keydown", key);
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", resize);
      links.forEach((link) => {
        link.removeEventListener("click", close);
      });
      root?.classList.remove(styles.open);
      root?.style.removeProperty("--mobile-bar-height");
      menu?.setAttribute("aria-expanded", "false");
      menu?.setAttribute("aria-label", "目次を開く");
      drawer?.removeAttribute("role");
      drawer?.removeAttribute("aria-modal");
      drawer?.removeAttribute("aria-label");
      if (closeButton) closeButton.hidden = true;
      if (sidebar) sidebar.inert = false;
      restoreBackground();
      if (main) main.inert = false;
    };
  }, []);
  return null;
}
