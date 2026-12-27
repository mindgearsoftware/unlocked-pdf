/** Bara de unelte și setările uneltei alese (culoare, grosime, mărimea textului, ce șterge radiera, tabelul). */
import { useEffect, useState, type ReactNode } from "react";
import { IS_APP } from "../config";
import { resizeTable } from "../engine/content";
import type { Overlay } from "../engine/types";
import { t, type Key } from "../i18n";
import { get, removeOverlay, set, updateOverlay, useStore, type Tool } from "../store";
import { Icon } from "./icons";

type ToolDef = { id: Tool; icon: ReactNode; key?: string; hint: Key };
/** A document action offered next to the tools (search, page numbers, scan…). */
export type ToolAction = { id: string; icon: ReactNode; label: string; run: () => void };

/** The camera tool makes sense where there is a camera: the app and touch devices. */
export const hasCamera = IS_APP || (typeof matchMedia !== "undefined" && matchMedia("(pointer: coarse)").matches);

// labels are "tool.<id>"; hints are given explicitly because several tools share one
const GROUPS: ToolDef[][] = [
  [
    { id: "select", icon: Icon.select, key: "V", hint: "tool.select.hint" },
    { id: "text", icon: Icon.text, key: "T", hint: "tool.text.hint" },
    { id: "edittext", icon: Icon.edittext, key: "R", hint: "tool.edittext.hint" },
    { id: "note", icon: Icon.note, key: "N", hint: "tool.note.hint" },
    { id: "table", icon: Icon.table, key: "B", hint: "tool.table.hint" },
  ],
  [
    { id: "pen", icon: Icon.pen, key: "P", hint: "tool.pen.hint" },
    { id: "marker", icon: Icon.marker, key: "M", hint: "tool.marker.hint" },
    { id: "rect", icon: Icon.rect, hint: "tool.drag.hint" },
    { id: "ellipse", icon: Icon.ellipse, hint: "tool.drag.hint" },
    { id: "arrow", icon: Icon.arrow, hint: "tool.arrow.hint" },
    { id: "line", icon: Icon.line, hint: "tool.drag.hint" },
  ],
  [
    { id: "image", icon: Icon.image, key: "I", hint: "tool.image.hint" },
    ...(hasCamera ? [{ id: "camera" as Tool, icon: Icon.camera, hint: "tool.camera.hint" as Key }] : []),
    { id: "signature", icon: Icon.signature, key: "S", hint: "tool.signature.hint" },
    { id: "certsign", icon: Icon.seal, key: "C", hint: "tool.certsign.hint" },
  ],
  [
    { id: "eraser", icon: Icon.eraser, key: "E", hint: "tool.eraser.hint" },
    { id: "remove", icon: Icon.remove, key: "X", hint: "tool.remove.hint" },
    { id: "whiteout", icon: Icon.whiteout, key: "W", hint: "tool.whiteout.hint" },
  ],
];

export const TOOL_KEYS: Record<string, Tool> = Object.fromEntries(
  GROUPS.flat().filter((t) => t.key).map((t) => [t.key!.toLowerCase(), t.id]),
);

/** Phone width: a short bar with the tools used most (reachable with the thumb), the rest in a sheet. */
const PRIMARY: Tool[] = ["select", "text", "pen", "marker", "signature", "eraser"];

export function useNarrow() {
  const q = "(max-width: 820px)";
  const [narrow, setNarrow] = useState(() => typeof matchMedia !== "undefined" && matchMedia(q).matches);
  useEffect(() => {
    const m = matchMedia(q);
    const f = () => setNarrow(m.matches);
    m.addEventListener("change", f);
    return () => m.removeEventListener("change", f);
  }, []);
  return narrow;
}

export function Toolbar({ actions }: { actions: ToolAction[] }) {
  const tool = useStore((s) => s.tool);
  const narrow = useNarrow();
  const [more, setMore] = useState(false);
  const pick = (id: Tool) => { set({ tool: id, selected: null, editing: null, cell: null }); setMore(false); };
  if (narrow) {
    const all = GROUPS.flat();
    const current = all.find((d) => d.id === tool);
    // the chosen tool stays visible in the bar even when it lives in the sheet
    const bar = [...all.filter((d) => PRIMARY.includes(d.id)), ...(current && !PRIMARY.includes(current.id) ? [current] : [])];
    return (
      <nav className="toolbar compact" aria-label={t("tools.label")}>
        {bar.map((d) => (
          <button key={d.id} className={`tool${tool === d.id ? " on" : ""}`} aria-pressed={tool === d.id} onClick={() => pick(d.id)}
            title={t(`tool.${d.id}` as Key)}>{d.icon}</button>
        ))}
        <button className={`tool${more ? " on" : ""}`} onClick={() => setMore((v) => !v)} title={t("tools.more")} aria-expanded={more}>{Icon.more}</button>
        {more && (
          <div className="sheet-back" onPointerDown={(e) => e.target === e.currentTarget && setMore(false)}>
            <div className="tool-sheet" role="dialog" aria-label={t("tools.label")}>
              <div className="sheet-grip" />
              <p className="sheet-title">{t("tools.label")}</p>
              <div className="tool-grid">
                {all.map((d) => (
                  <button key={d.id} className={`tool-card${tool === d.id ? " on" : ""}`} onClick={() => pick(d.id)}>
                    {d.icon}<span>{t(`tool.${d.id}` as Key)}</span>
                  </button>
                ))}
              </div>
              {actions.length > 0 && (
                <>
                  <p className="sheet-title">{t("tools.document")}</p>
                  <div className="tool-grid">
                    {actions.map((a) => (
                      <button key={a.id} className="tool-card action" onClick={() => { setMore(false); a.run(); }}>
                        {a.icon}<span>{a.label}</span>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>
        )}
      </nav>
    );
  }
  return (
    <nav className="toolbar" aria-label={t("tools.label")}>
      {GROUPS.map((g, i) => (
        <div className="tool-group" key={i}>
          {g.map((d) => {
            const label = t(`tool.${d.id}` as Key);
            return (
              <button key={d.id} className={`tool${tool === d.id ? " on" : ""}`} aria-pressed={tool === d.id}
                onClick={() => set({ tool: d.id, selected: null, editing: null, cell: null })}
                title={`${label}${d.key ? ` (${d.key})` : ""} · ${t(d.hint)}`}>
                {d.icon}
                <span className="tool-label">{label}</span>
              </button>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

const COLORS = ["#1a1a1a", "#1f6feb", "#e5484d", "#2f9e44", "#f08c00", "#ffd43b", "#ae3ec9"];
const NOTE_COLORS = ["#d9a520", "#f2c94c", "#e5484d", "#2f9e44", "#1f6feb", "#ae3ec9"];

/** Small − n + stepper. */
function Stepper({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (n: number) => void }) {
  return (
    <span className="stepper" role="group" aria-label={label}>
      <span className="stepper-label">{label}</span>
      <button className="ghost tiny" disabled={value <= min} onClick={() => onChange(value - 1)} aria-label={`${label} −`}>{Icon.minus}</button>
      <b>{value}</b>
      <button className="ghost tiny" disabled={value >= max} onClick={() => onChange(value + 1)} aria-label={`${label} +`}>{Icon.plus}</button>
    </span>
  );
}

/** One table edit = one Undo step; while a cell is being typed in, rows/columns go next to it. */
function editTable(id: string, what: "row" | "col", delta: 1 | -1) {
  const s = get();
  const o = s.overlays.find((x) => x.id === id);
  if (!o || o.kind !== "table") return;
  const at = s.cell?.id === id ? (what === "row" ? s.cell.r + (delta > 0 ? 1 : 0) : s.cell.c + (delta > 0 ? 1 : 0)) : undefined;
  const next = resizeTable(o, what, delta, at);
  if (next === o) return;
  updateOverlay(id, next as Partial<Overlay>);
  if (s.cell?.id === id && (next.rows <= s.cell.r || next.cols <= s.cell.c)) set({ cell: null });
}

export function Props() {
  const tool = useStore((s) => s.tool);
  const opts = useStore((s) => s.opts);
  const selected = useStore((s) => s.selected);
  const sel = useStore((s) => s.overlays.find((o) => o.id === s.selected));
  const o = (patch: Partial<typeof opts>) => set((s) => ({ opts: { ...s.opts, ...patch } }));
  const patchSel = (patch: Record<string, unknown>) => { if (sel) updateOverlay(sel.id, patch as Partial<Overlay>); };

  const hintKey = ({ eraser: "hint.eraser", remove: "hint.remove", edittext: "hint.edittext", whiteout: "hint.whiteout", certsign: "hint.certsign", table: "hint.table", note: "hint.note", camera: "hint.camera" } as Partial<Record<Tool, Key>>)[tool];
  const form = useStore((s) => s.form);
  const hint = hintKey ? t(hintKey) : tool === "select" && !selected ? t(form ? "hint.selectForm" : "hint.select") : null;
  const isNote = sel?.kind === "note" && tool === "select";
  const isTable = sel?.kind === "table" && tool === "select";

  const showColor = !isNote && (["text", "pen", "marker", "rect", "ellipse", "line", "arrow", "table"].includes(tool) || (tool === "select" && sel && sel.kind !== "image" && sel.kind !== "whiteout"));
  const showWidth = ["pen", "marker", "rect", "ellipse", "line", "arrow"].includes(tool);
  const showText = tool === "text" || (tool === "select" && sel?.kind === "text");

  return (
    <div className="props">
      {showColor && (
        <div className="swatches" role="radiogroup" aria-label={t("props.color")}>
          {COLORS.map((c) => (
            <button key={c} className={`swatch${opts.color === c ? " on" : ""}`} style={{ background: c }} aria-label={c}
              onClick={() => {
                o({ color: c });
                if (sel?.kind === "table") patchSel({ color: c, border: c });
                else if (sel && "color" in sel) patchSel({ color: c });
              }} />
          ))}
          <label className="swatch custom" title={t("props.otherColor")}>
            <input type="color" value={opts.color} onChange={(e) => o({ color: e.target.value })} />
          </label>
        </div>
      )}
      {isNote && sel?.kind === "note" && (
        <div className="swatches" role="radiogroup" aria-label={t("props.color")}>
          {NOTE_COLORS.map((c) => (
            <button key={c} className={`swatch${sel.color === c ? " on" : ""}`} style={{ background: c }} aria-label={c} onClick={() => patchSel({ color: c })} />
          ))}
          <button className="chip" onClick={() => set({ editing: sel.id })}>{Icon.note}{t("note.open")}</button>
        </div>
      )}
      {showWidth && (
        <label className="field">{t("props.width")}
          <input type="range" min={1} max={16} value={opts.width} onChange={(e) => o({ width: +e.target.value })} />
        </label>
      )}
      {(tool === "rect" || tool === "ellipse") && (
        <button className={`chip${opts.fill ? " on" : ""}`} onClick={() => o({ fill: !opts.fill })}>{Icon.fill}{t("props.fill")}</button>
      )}
      {tool === "table" && (
        <>
          <Stepper label={t("table.rows")} value={opts.tableRows} min={1} max={30} onChange={(n) => o({ tableRows: n })} />
          <Stepper label={t("table.cols")} value={opts.tableCols} min={1} max={10} onChange={(n) => o({ tableCols: n })} />
        </>
      )}
      {isTable && sel?.kind === "table" && (
        <>
          <button className="chip" title={t("table.addRow")} onClick={() => editTable(sel.id, "row", 1)}>{Icon.rowAdd}<span className="chip-label">{t("table.addRow")}</span></button>
          <button className="chip" title={t("table.delRow")} disabled={sel.rows <= 1} onClick={() => editTable(sel.id, "row", -1)}>{Icon.rowDel}<span className="chip-label">{t("table.delRow")}</span></button>
          <button className="chip" title={t("table.addCol")} onClick={() => editTable(sel.id, "col", 1)}>{Icon.colAdd}<span className="chip-label">{t("table.addCol")}</span></button>
          <button className="chip" title={t("table.delCol")} disabled={sel.cols <= 1} onClick={() => editTable(sel.id, "col", -1)}>{Icon.colDel}<span className="chip-label">{t("table.delCol")}</span></button>
          <button className={`chip${sel.header ? " on" : ""}`} title={t("table.header")} onClick={() => patchSel({ header: !sel.header })}>{Icon.header}<span className="chip-label">{t("table.header")}</span></button>
          <label className="field">{t("props.size")}
            <select value={sel.size} onChange={(e) => patchSel({ size: +e.target.value })}>
              {[7, 8, 9, 10, 11, 12, 14, 16, 18, 20].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
        </>
      )}
      {showText && (
        <>
          <label className="field">{t("props.size")}
            <select value={sel?.kind === "text" ? sel.size : opts.size} onChange={(e) => {
              const size = +e.target.value;
              o({ size });
              if (sel?.kind === "text") patchSel({ size });
            }}>
              {[...new Set([8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 40, 48, 64, ...(sel?.kind === "text" ? [sel.size] : [])])]
                .sort((x, y) => x - y).map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
          <button className={`chip${(sel?.kind === "text" ? sel.bold : opts.bold) ? " on" : ""}`} title={t("props.bold")} onClick={() => {
            const bold = !(sel?.kind === "text" ? sel.bold : opts.bold);
            o({ bold });
            // an edited line has no bold of its own font: it changes to our font, which has one
            if (sel?.kind === "text") patchSel(sel.font ? { bold, font: undefined } : { bold });
          }}>{Icon.bold}</button>
        </>
      )}
      {tool === "eraser" && (
        <>
          <label className="field">{t("props.size")}
            <input type="range" min={6} max={60} value={opts.brush} onChange={(e) => o({ brush: +e.target.value })} />
          </label>
          {(["text", "images", "paths"] as const).map((k) => (
            <button key={k} className={`chip${opts.erase[k] ? " on" : ""}`} onClick={() => o({ erase: { ...opts.erase, [k]: !opts.erase[k] } })}>
              {t(`props.${k}`)}
            </button>
          ))}
        </>
      )}
      {tool === "certsign" && (
        <button className="chip" onClick={() => set({ certSign: "invisible" })}>{Icon.seal}{t("cert.invisible")}</button>
      )}
      {tool === "select" && selected && (
        <button className="chip danger" onClick={() => removeOverlay(selected)}>{Icon.trash}{t("props.delete")}</button>
      )}
      {hint && <span className="props-hint">{hint}</span>}
    </div>
  );
}
