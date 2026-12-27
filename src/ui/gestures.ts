/**
 * Touch gestures on the document area: two fingers pinch-zoom and pan (never draw), one finger pans when the
 * Select tool is on and the touch starts on the page itself. Listeners run in the capture phase so the second
 * finger never reaches the page tools.
 */
import { useEffect, type RefObject } from "react";
import { get, set } from "../store";

const clamp = (z: number) => Math.max(0.25, Math.min(4, z));

/** True when the touch landed on the page or the empty area, not on an added object, a handle or a control. */
const onBackground = (t: EventTarget | null) => {
  const el = t as Element | null;
  if (!el || !el.closest) return false;
  if (el.closest("g, button, input, textarea, select")) return false;
  return Boolean(el.closest(".page-svg, .page, .canvas-area"));
};

export function useTouchGestures(area: RefObject<HTMLDivElement | null>, active: boolean) {
  useEffect(() => {
    const el = area.current;
    if (!el || !active) return;
    const pts = new Map<number, { x: number; y: number }>();
    let pinch: { d0: number; z0: number; cx: number; cy: number; sx: number; sy: number } | null = null;
    let pan: { id: number; x: number; y: number; sx: number; sy: number } | null = null;
    let frame = 0;

    const mid = () => {
      const [a, b] = [...pts.values()];
      return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) };
    };

    const down = (e: PointerEvent) => {
      if (e.pointerType !== "touch") return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 2) {
        const m = mid();
        const r = el.getBoundingClientRect();
        pinch = { d0: m.d, z0: get().zoom, cx: m.x - r.left, cy: m.y - r.top, sx: el.scrollLeft, sy: el.scrollTop };
        pan = null;
        set({ gesture: true, menu: null });
        e.stopPropagation();
      } else if (pts.size === 1 && get().tool === "select" && onBackground(e.target)) {
        pan = { id: e.pointerId, x: e.clientX, y: e.clientY, sx: el.scrollLeft, sy: el.scrollTop };
      }
    };

    const move = (e: PointerEvent) => {
      if (!pts.has(e.pointerId)) return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && pts.size >= 2) {
        e.stopPropagation();
        const p = pinch;
        const m = mid();
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => {
          const z = clamp(Math.round(p.z0 * (m.d / p.d0) * 100) / 100);
          const k = z / p.z0;
          set({ zoom: z });
          // after React has laid out the new size: keep the point under the fingers under the fingers
          requestAnimationFrame(() => {
            const r = el.getBoundingClientRect();
            el.scrollLeft = (p.sx + p.cx) * k - (m.x - r.left);
            el.scrollTop = (p.sy + p.cy) * k - (m.y - r.top);
          });
        });
      } else if (pan && e.pointerId === pan.id) {
        el.scrollLeft = pan.sx - (e.clientX - pan.x);
        el.scrollTop = pan.sy - (e.clientY - pan.y);
      }
    };

    const up = (e: PointerEvent) => {
      if (!pts.delete(e.pointerId)) return;
      if (pinch) e.stopPropagation();
      if (pts.size < 2) pinch = null;
      if (pan?.id === e.pointerId) pan = null;
      if (pts.size === 0 && get().gesture) set({ gesture: false });
    };

    el.addEventListener("pointerdown", down, true);
    el.addEventListener("pointermove", move, true);
    el.addEventListener("pointerup", up, true);
    el.addEventListener("pointercancel", up, true);
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener("pointerdown", down, true);
      el.removeEventListener("pointermove", move, true);
      el.removeEventListener("pointerup", up, true);
      el.removeEventListener("pointercancel", up, true);
    };
  }, [area, active]);
}
