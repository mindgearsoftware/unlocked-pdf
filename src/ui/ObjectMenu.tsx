/**
 * Long-press menus (right click with a mouse): the menu of an added object, and the page menu that adds something
 * where the finger is.
 */
import { useEffect, type ReactNode } from "react";
import type { Pt } from "../engine/types";
import { t } from "../i18n";
import { duplicateOverlay, removeOverlay, reorderOverlay, set, toggleLock, useStore } from "../store";
import { placeTable, startNote, startText } from "./create";
import { Icon } from "./icons";

function useEscape(open: boolean) {
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && set({ menu: null, pageMenu: null });
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open]);
}

function Menu({ x, y, items, children }: { x: number; y: number; items: number; children: ReactNode }) {
  // stay on screen: about 230 px wide, 46 px per item
  const h = items * 46 + 14;
  const left = Math.max(8, Math.min(window.innerWidth - 238, x - 20));
  const top = y + 12 + h > window.innerHeight - 8 ? Math.max(8, y - h - 12) : y + 12;
  return (
    <div className="menu-back" onPointerDown={(e) => e.target === e.currentTarget && set({ menu: null, pageMenu: null })}>
      <div className="object-menu" role="menu" style={{ left, top }}>{children}</div>
    </div>
  );
}

const item = (icon: ReactNode, label: string, run: () => void, danger = false) => (
  <button key={label} role="menuitem" className={`menu-item${danger ? " danger" : ""}`} onClick={run}>{icon}<span>{label}</span></button>
);

export function ObjectMenu() {
  const menu = useStore((s) => s.menu);
  const o = useStore((s) => s.overlays.find((x) => x.id === s.menu?.id));
  useEscape(Boolean(menu));
  if (!menu || !o) return null;
  const edit = !o.locked && (o.kind === "text" || o.kind === "note")
    ? item(o.kind === "note" ? Icon.note : Icon.text, t(o.kind === "note" ? "note.open" : "menu.edit"), () => set({ editing: o.id, selected: o.id, menu: null }))
    : !o.locked && o.kind === "table"
      ? item(Icon.table, t("table.editCells"), () => set({ cell: { id: o.id, r: 0, c: 0 }, selected: o.id, menu: null }))
      : null;
  const items = [
    edit,
    item(Icon.copy, t("menu.duplicate"), () => duplicateOverlay(o.id)),
    item(Icon.front, t("menu.front"), () => reorderOverlay(o.id, 1)),
    item(Icon.back, t("menu.back"), () => reorderOverlay(o.id, -1)),
    item(Icon.lock, o.locked ? t("menu.unlock") : t("menu.lock"), () => toggleLock(o.id)),
    item(Icon.trash, t("props.delete"), () => { removeOverlay(o.id); set({ menu: null }); }, true),
  ].filter(Boolean);
  return <Menu x={menu.x} y={menu.y} items={items.length}>{items}</Menu>;
}

/** What a long press on the page itself offers: put something right there. */
export function PageMenu({ onImage, onCamera, onSignature, camera }: {
  onImage: (page: number, at: Pt) => void; onCamera: (page: number, at: Pt) => void; onSignature: (page: number, at: Pt) => void; camera: boolean;
}) {
  const m = useStore((s) => s.pageMenu);
  useEscape(Boolean(m));
  if (!m) return null;
  const run = (fn: (page: number, at: Pt) => void) => () => { set({ pageMenu: null }); fn(m.page, m.at); };
  const items = [
    item(Icon.text, t("pageMenu.text"), run(startText)),
    item(Icon.note, t("pageMenu.note"), run(startNote)),
    item(Icon.table, t("pageMenu.table"), run((p, at) => placeTable(p, at))),
    item(Icon.image, t("pageMenu.image"), run(onImage)),
    ...(camera ? [item(Icon.camera, t("pageMenu.photo"), run(onCamera))] : []),
    item(Icon.signature, t("pageMenu.signature"), run(onSignature)),
  ];
  return <Menu x={m.x} y={m.y} items={items.length}>{items}</Menu>;
}
