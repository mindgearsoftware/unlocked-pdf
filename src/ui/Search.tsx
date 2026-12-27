/** The search bar: finds text in the PDF, highlights every hit, steps through them and keeps the current one in view. */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { search, searchStep } from "../actions";
import { t } from "../i18n";
import { set, useStore } from "../store";
import { Icon } from "./icons";

export function SearchBar({ area }: { area: React.RefObject<HTMLDivElement | null> }) {
  const s = useStore((x) => x.search);
  const zoom = useStore((x) => x.zoom);
  const [q, setQ] = useState(s?.query ?? "");
  const input = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => { input.current?.focus(); }, []);

  // typing searches after a short pause
  useEffect(() => {
    const id = window.setTimeout(() => { set((x) => ({ search: { query: q, hits: x.search?.hits ?? [], at: 0 } })); search(q); }, 220);
    return () => window.clearTimeout(id);
  }, [q]);

  // the current hit is scrolled to the upper third of the view
  const hit = s?.hits[s.at];
  useEffect(() => {
    const el = area.current;
    if (!hit || !el) return;
    const page = el.querySelector<HTMLElement>(`[data-page="${hit.page}"]`);
    if (!page) return;
    const b = hit.boxes[0];
    const top = page.offsetTop + b.y * zoom - el.clientHeight / 3;
    const left = page.offsetLeft + b.x * zoom - el.clientWidth / 2;
    el.scrollTo({ top, left: Math.max(0, left), behavior: "smooth" });
  }, [hit, zoom, area]);

  const n = s?.hits.length ?? 0;
  const close = () => set({ search: null });
  return (
    <div className="search-bar" role="search">
      <span className="search-icon">{Icon.search}</span>
      <input ref={input} value={q} placeholder={t("search.placeholder")} aria-label={t("search.label")} enterKeyHint="search"
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter") searchStep(e.shiftKey ? -1 : 1);
          if (e.key === "Escape") close();
        }} />
      <span className="search-count" aria-live="polite">{q.trim() ? (n ? t("search.count", { i: (s?.at ?? 0) + 1, n }) : t("search.none")) : ""}</span>
      <button className="ghost" disabled={!n} onClick={() => searchStep(-1)} title={t("search.prev")} aria-label={t("search.prev")}>{Icon.up}</button>
      <button className="ghost" disabled={!n} onClick={() => searchStep(1)} title={t("search.next")} aria-label={t("search.next")}>{Icon.down}</button>
      <button className="ghost" onClick={close} title={t("close")} aria-label={t("close")}>{Icon.close}</button>
    </div>
  );
}
