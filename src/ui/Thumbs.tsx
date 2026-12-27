/** Miniaturile paginilor: clic = du-te la pagină, trage = mută, butoane pentru rotire și ștergere. */
import { useEffect, useRef, useState } from "react";
import { deletePage, extractPages, insertBlank, movePage, rotatePage } from "../actions";
import { t } from "../i18n";
import { pdf } from "../pdf";
import { set, useStore } from "../store";
import { Icon } from "./icons";

const W = 116;

function Thumb({ index, onGo }: { index: number; onGo: (i: number) => void }) {
  const info = useStore((s) => s.pages[index]);
  const version = useStore((s) => s.version);
  const count = useStore((s) => s.pages.length);
  const picked = useStore((s) => s.picked.includes(index));
  const anyPicked = useStore((s) => s.picked.length > 0);
  const ref = useRef<HTMLCanvasElement>(null);
  const [visible, setVisible] = useState(false);
  const [over, setOver] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { rootMargin: "400px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!visible || !info) return;
    let gone = false;
    const scale = (W / info.width) * Math.min(window.devicePixelRatio || 1, 2);
    pdf.render(index, scale).then((r) => {
      const c = ref.current;
      if (gone || !c) return;
      c.width = r.width;
      c.height = r.height;
      c.getContext("2d")!.putImageData(new ImageData(r.pixels as Uint8ClampedArray<ArrayBuffer>, r.width, r.height), 0, 0);
    }).catch(() => {});
    return () => { gone = true; };
  }, [visible, version, index, info]);

  /** Touch has no HTML drag and drop: the grip moves the page with pointer events instead. */
  const startDrag = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    let target = index;
    const mark = (i: number | null) => {
      document.querySelectorAll(".thumb.drop-at").forEach((x) => x.classList.remove("drop-at"));
      if (i !== null) document.querySelector(`[data-thumb="${i}"]`)?.classList.add("drop-at");
    };
    const mv = (ev: PointerEvent) => {
      const hit = document.elementFromPoint(ev.clientX, ev.clientY)?.closest("[data-thumb]");
      if (hit) { target = Number(hit.getAttribute("data-thumb")); mark(target); }
      // near the edge of the strip: scroll it so far pages can be reached
      const list = el.closest(".thumbs-list") as HTMLElement | null;
      if (list) {
        const r = list.getBoundingClientRect();
        if (ev.clientX > r.right - 30 || ev.clientY > r.bottom - 30) list.scrollBy(12, 12);
        if (ev.clientX < r.left + 30 || ev.clientY < r.top + 30) list.scrollBy(-12, -12);
      }
    };
    const end = () => {
      el.removeEventListener("pointermove", mv);
      el.removeEventListener("pointerup", end);
      el.removeEventListener("pointercancel", end);
      mark(null);
      if (target !== index) movePage(index, target);
    };
    el.addEventListener("pointermove", mv);
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
  };

  if (!info) return null;
  return (
    <div data-thumb={index} className={`thumb${over ? " over" : ""}${anyPicked ? " picking" : ""}`} draggable
      onDragStart={(e) => e.dataTransfer.setData("text/foaie-page", String(index))}
      onDragOver={(e) => { if (e.dataTransfer.types.includes("text/foaie-page")) { e.preventDefault(); setOver(true); } }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        setOver(false);
        const from = Number(e.dataTransfer.getData("text/foaie-page"));
        if (!Number.isNaN(from)) movePage(from, index);
      }}>
      <div className="thumb-frame">
        <button className={`thumb-img${picked ? " picked" : ""}`} onClick={() => onGo(index)} title={t("thumbs.page", { n: index + 1 })}>
          <canvas ref={ref} style={{ width: W, height: (W * info.height) / info.width }} />
        </button>
        <button className={`pick${picked ? " on" : ""}`} role="checkbox" aria-checked={picked} title={t("thumbs.pick", { n: index + 1 })}
          onClick={() => set((s) => ({ picked: picked ? s.picked.filter((p) => p !== index) : [...s.picked, index] }))}>
          {Icon.check}
        </button>
      </div>
      <div className="thumb-bar">
        <button className="ghost tiny grip" title={t("thumbs.drag", { n: index + 1 })} onPointerDown={startDrag}>{Icon.grip}</button>
        <span>{index + 1}</span>
        <button className="ghost tiny" title={t("thumbs.rotate")} onClick={() => rotatePage(index, 90)}>{Icon.rotate}</button>
        <button className="ghost tiny danger" title={t("thumbs.delete")} disabled={count <= 1}
          onClick={() => { if (confirm(t("thumbs.confirmDelete", { n: index + 1 }))) deletePage(index); }}>{Icon.trash}</button>
      </div>
    </div>
  );
}

export function Thumbs({ onGo, onMerge, onImages, onNumbers }: { onGo: (i: number) => void; onMerge: () => void; onImages: () => void; onNumbers: () => void }) {
  const count = useStore((s) => s.pages.length);
  const picked = useStore((s) => s.picked);
  const busy = useStore((s) => Boolean(s.busy));
  return (
    <aside className="thumbs">
      <div className="thumbs-list">
        {Array.from({ length: count }, (_, i) => <Thumb key={i} index={i} onGo={onGo} />)}
      </div>
      <div className="thumbs-actions">
        {picked.length > 0 && (
          <div className="extract-row">
            <button className="primary" title={t("thumbs.extractHint")} disabled={busy} onClick={() => extractPages(picked)}>
              {Icon.download}<span>{t("thumbs.extract", { n: picked.length })}</span>
            </button>
            <button className="ghost tiny" title={t("thumbs.clear")} aria-label={t("thumbs.clear")} onClick={() => set({ picked: [] })}>{Icon.close}</button>
          </div>
        )}
        <button className="soft" onClick={() => insertBlank(count)}>{Icon.plus}<span>{t("thumbs.blank")}</span></button>
        <button className="soft" onClick={onMerge}>{Icon.merge}<span>{t("thumbs.merge")}</span></button>
        <button className="soft" onClick={onImages}>{Icon.image}<span>{t("thumbs.images")}</span></button>
        <button className="soft" onClick={onNumbers}>{Icon.numbers}<span>{t("numbers.title")}</span></button>
      </div>
    </aside>
  );
}
