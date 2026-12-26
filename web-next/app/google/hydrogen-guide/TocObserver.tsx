"use client";
import { useEffect } from "react";
import styles from "./page.module.css";

/** スクロール連動の目次アクティブ状態とサイドバー内自動スクロールを同期する。 */
export default function TocObserver() {
  useEffect(() => {
    const sidebar = document.getElementById("hydrogen-sidebar");
    const links = Array.from(sidebar?.querySelectorAll<HTMLAnchorElement>("a") ?? []);
    const sections = links.map((link) =>
      document.getElementById((link.getAttribute("href") ?? "").slice(1))
    );
    let rafId: number | null = null;

    const update = () => {
      if (links.length === 0) return;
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
        link.classList.toggle(styles.on, index === current);
        if (index === current) link.setAttribute("aria-current", "location");
        else link.removeAttribute("aria-current");
      });
      const active = links[current];
      if (active && sidebar && sidebar.scrollHeight > sidebar.clientHeight) {
        const r = active.getBoundingClientRect();
        const sr = sidebar.getBoundingClientRect();
        if (r.top < sr.top + 40 || r.bottom > sr.bottom - 40) {
          sidebar.scrollTop += r.top - sr.top - sr.height / 2;
        }
      }
    };

    const onScroll = () => {
      if (rafId === null) {
        rafId = window.requestAnimationFrame(() => {
          rafId = null;
          update();
        });
      }
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", update);
    update();

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", update);
    };
  }, []);
  return null;
}
