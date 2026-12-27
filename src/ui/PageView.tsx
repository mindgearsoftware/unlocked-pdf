/**
 * O pagină în editor: imaginea randată de MuPDF + SVG-ul cu obiectele adăugate + uneltele.
 * Coordonatele de lucru sunt în spațiul paginii (puncte); zoom-ul e doar mărimea pe ecran.
 *
 * Touch: double tap edits (a line of the PDF, an added text, a table cell, a note, a picture), long press opens a
 * menu (on an object: its actions; on the page: add something here). Form fields are filled by tapping them.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as RPE } from "react";
import { eraseDone, eraseLive, removeComponent, setField } from "../actions";
import { cellAt, cellBox } from "../engine/content";
import type { Box, Component, Field, Overlay, PageInfo, Pt, TableObject } from "../engine/types";
import { FONT_ASCENT, LINE_HEIGHT, type OrigFont } from "../engine/types";
import { t } from "../i18n";
import { pdf } from "../pdf";
import { addOverlay, commit, get, moved, newId, removeOverlay, set, updateOverlay, useStore } from "../store";
import { placeTable, startNote, startText } from "./create";
import { familyFor, loadFaceOf, textStyle } from "./fontfaces";
import { OverlayShape, bboxOf } from "./overlays";
import { snapDelta, type Guides } from "./snap";
import { TapTracker } from "./taps";

type Props = {
  index: number;
  info: PageInfo;
  onPlaceImage: (page: number, at: Pt) => void;
  onCamera: (page: number, at: Pt) => void;
  onSignature: (page: number, at: Pt) => void;
  onEditImage: (id: string) => void;
};

type Draft =
  | { kind: "stroke"; points: Pt[] }
  | { kind: "box"; from: Pt; to: Pt }
  | { kind: "erase"; points: Pt[] }
  | { kind: "move"; id: string; from: Pt; start: Overlay; moved: boolean }
  | { kind: "resize"; id: string; from: Pt; start: Box };

const DPR = () => Math.min(window.devicePixelRatio || 1, 2.5);
const BOX_TOOLS = new Set(["rect", "ellipse", "whiteout", "line", "arrow", "table"]);
const LONG_PRESS = 480;
/** one tracker for the whole editor: a double tap is two taps on the same target, whatever page */
const taps = new TapTracker();

export function PageView({ index, info, onPlaceImage, onCamera, onSignature, onEditImage }: Props) {
  const zoom = useStore((s) => s.zoom);
  const version = useStore((s) => s.version);
  const tool = useStore((s) => s.tool);
  const opts = useStore((s) => s.opts);
  const selected = useStore((s) => s.selected);
  const editing = useStore((s) => s.editing);
  const cell = useStore((s) => s.cell);
  const form = useStore((s) => s.form);
  const search = useStore((s) => s.search);
  const overlays = useStore((s) => s.overlays).filter((o) => o.page === index);

  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const [visible, setVisible] = useState(false);
  const [ready, setReady] = useState(false);
  const [tick, setTick] = useState(0); // redesenare după o bucată de radieră
  const [draft, setDraft] = useState<Draft | null>(null);
  const [cursor, setCursor] = useState<Pt | null>(null);
  const [components, setComponents] = useState<Component[] | null>(null);
  const [hover, setHover] = useState<Component | null>(null);
  const [guides, setGuides] = useState<Guides | null>(null);
  const [fields, setFields] = useState<Field[]>([]);
  const [fieldEdit, setFieldEdit] = useState<Field | null>(null);
  const gesture = useStore((s) => s.gesture);
  const longPress = useRef(0);
  const pressFrom = useRef<{ x: number; y: number } | null>(null);
  const cancelLongPress = () => {
    if (longPress.current) { window.clearTimeout(longPress.current); longPress.current = 0; }
    pressFrom.current = null;
  };

  // pagina se randează doar când e aproape de ecran
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { rootMargin: "800px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!visible) return;
    let gone = false;
    const t = window.setTimeout(async () => {
      const scale = zoom * DPR();
      try {
        const r = await pdf.render(index, scale);
        const c = canvas.current;
        if (gone || !c) return;
        c.width = r.width;
        c.height = r.height;
        c.getContext("2d")!.putImageData(new ImageData(r.pixels as Uint8ClampedArray<ArrayBuffer>, r.width, r.height), 0, 0);
        setReady(true);
      } catch {
        /* pagina ștearsă între timp */
      }
    }, 60);
    return () => { gone = true; window.clearTimeout(t); };
  }, [visible, zoom, version, index, tick, info.width, info.height]);

  // elementele paginii, pentru „Elimină element” și „Editează text”
  const pickTool = tool === "remove" || tool === "edittext";
  useEffect(() => {
    setComponents(null);
    setHover(null);
    if (!pickTool || !visible) return;
    let gone = false;
    pdf.components(index).then((c) => { if (!gone) setComponents(c); }).catch(() => {});
    return () => { gone = true; };
  }, [pickTool, visible, version, index, tick]);

  // the page's form fields, filled by tapping them with the Select tool
  const fillable = form && tool === "select";
  useEffect(() => {
    if (!fillable || !visible) { setFields([]); return; }
    let gone = false;
    pdf.fields(index).then((f) => { if (!gone) setFields(f); }).catch(() => {});
    return () => { gone = true; };
  }, [fillable, visible, version, index]);

  const toPage = useCallback((e: { clientX: number; clientY: number }): Pt => {
    const r = svg.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * info.width, y: ((e.clientY - r.top) / r.height) * info.height };
  }, [info.width, info.height]);

  // ------------------------------------------------------------------------------------------------- radiera
  const pendingRects = useRef<Box[]>([]);
  const flushing = useRef<Promise<void> | null>(null);
  const brushRects = (a: Pt, b: Pt): Box[] => {
    const r = opts.brush / 2;
    const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / (r * 0.8)));
    const out: Box[] = [];
    for (let i = 1; i <= steps; i++) {
      const x = a.x + ((b.x - a.x) * i) / steps, y = a.y + ((b.y - a.y) * i) / steps;
      out.push({ x: x - r, y: y - r, w: 2 * r, h: 2 * r });
    }
    return out;
  };
  // a second finger turns the touch into a pinch/pan: whatever the first finger started is dropped
  useEffect(() => {
    if (!gesture) return;
    setDraft(null);
    setGuides(null);
    pendingRects.current = [];
    cancelLongPress();
    taps.reset();
  }, [gesture]);
  const flush = useCallback(async () => {
    if (flushing.current) return flushing.current;
    const rects = pendingRects.current.splice(0);
    if (!rects.length) return;
    flushing.current = eraseLive(index, rects).then(() => setTick((t) => t + 1)).catch(() => {}).finally(() => { flushing.current = null; });
    return flushing.current;
  }, [index]);
  useEffect(() => {
    if (draft?.kind !== "erase") return;
    const t = window.setInterval(flush, 140);
    return () => window.clearInterval(t);
  }, [draft?.kind, flush]);

  // ---------------------------------------------------------------------------------------------- evenimente
  const componentAt = (p: Pt): Component | null => {
    if (!components) return null;
    const wanted = tool === "edittext" ? components.filter((c) => c.kind === "text") : components;
    const under = wanted.filter((c) => p.x >= c.box.x - 1 && p.x <= c.box.x + c.box.w + 1 && p.y >= c.box.y - 1 && p.y <= c.box.y + c.box.h + 1);
    // cel mai mic element de sub mouse: un rând de text înaintea chenarului din jurul lui
    return under.sort((a, b) => a.box.w * a.box.h - b.box.w * b.box.h)[0] ?? null;
  };

  /** Starts the long-press timer; `run` fires if the finger stays put. Mouse users have right-click instead. */
  const armLongPress = (e: RPE<Element>, run: () => void) => {
    cancelLongPress();
    if (e.pointerType === "mouse") return;
    pressFrom.current = { x: e.clientX, y: e.clientY };
    longPress.current = window.setTimeout(() => {
      longPress.current = 0;
      pressFrom.current = null;
      setDraft(null);
      navigator.vibrate?.(12);
      run();
    }, LONG_PRESS);
  };

  const down = (e: RPE<SVGSVGElement>) => {
    if (e.button !== 0 || get().gesture) return;
    if (get().menu || get().pageMenu) set({ menu: null, pageMenu: null });
    if (fieldEdit) setFieldEdit(null);
    const p = toPage(e);
    if (get().editing || get().cell) {
      set({ editing: null, cell: null });
      if (tool === "text" || tool === "select") return;
    }
    switch (tool) {
      case "select": {
        set({ selected: null });
        if (taps.tap({ x: e.clientX, y: e.clientY, t: performance.now(), key: `page${index}` })) {
          e.preventDefault();
          cancelLongPress();
          editAt(p);
          return;
        }
        const { clientX: x, clientY: y } = e;
        armLongPress(e, () => set({ pageMenu: { page: index, at: p, x, y } }));
        return;
      }
      case "pen":
      case "marker":
        e.currentTarget.setPointerCapture(e.pointerId);
        setDraft({ kind: "stroke", points: [p] });
        return;
      case "eraser":
        e.currentTarget.setPointerCapture(e.pointerId);
        pendingRects.current.push(...brushRects(p, p));
        setDraft({ kind: "erase", points: [p] });
        return;
      case "text":
        // fără focusul implicit al clicului: altfel caseta nouă îl pierde pe loc și se închide goală
        e.preventDefault();
        startText(index, p);
        return;
      case "note":
        e.preventDefault();
        startNote(index, p);
        return;
      case "image":
        onPlaceImage(index, p);
        return;
      case "camera":
        onCamera(index, p);
        return;
      case "signature":
        onSignature(index, p);
        return;
      case "certsign":
        set({ certSign: { page: index, at: p } });
        return;
      case "remove":
      case "edittext": {
        const c = componentAt(p);
        if (!c) return;
        setHover(null);
        if (tool === "remove") removeComponent(index, c);
        else editText(c);
        return;
      }
      default:
        if (BOX_TOOLS.has(tool)) {
          // a table opens its first cell for typing when the finger lifts: no mouse events may steal that focus
          if (tool === "table") e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          setDraft({ kind: "box", from: p, to: p });
        }
    }
  };

  /**
   * „Editează text”: rândul se șterge din PDF și în locul lui apare o casetă de text cu același conținut, în fontul,
   * mărimea, culoarea și pe linia de bază a rândului (un rând înclinat sau vertical primește fontul nostru).
   */
  const editText = async (c: Component) => {
    let font: OrigFont | undefined;
    if (c.font && c.size && c.origin) font = { ...c.font, family: await familyFor(c.font) };
    await removeComponent(index, c);
    const size = font ? Math.round(c.size! * 100) / 100 : Math.max(6, Math.round((c.box.h / 1.2) * 2) / 2);
    const id = newId();
    const o: Overlay = {
      id, page: index, kind: "text", text: (c.text ?? "").trimEnd(), size,
      color: font && c.color ? (c.color as `#${string}`) : "#1a1a1a", bold: font?.bold ?? false,
      at: font ? { x: c.origin!.x, y: c.origin!.y - size * FONT_ASCENT } : { x: c.box.x, y: c.box.y + (c.box.h - size * LINE_HEIGHT) / 2 },
      ...(font ? { font } : {}),
    };
    // un singur pas în istoric pentru ștergere + casetă: casetă se adaugă peste pasul ștergerii
    const s = get();
    const overlays = [...s.overlays, o];
    const history = s.history.slice();
    history[s.at] = { ...history[s.at], overlays };
    set({ overlays, history, selected: id, editing: id, tool: "select" });
  };

  const move = (e: RPE<SVGSVGElement>) => {
    if (get().gesture) return;
    if (pressFrom.current && Math.hypot(e.clientX - pressFrom.current.x, e.clientY - pressFrom.current.y) > 10) cancelLongPress();
    const p = toPage(e);
    setCursor(p);
    if (pickTool && !draft) setHover(componentAt(p));
    if (!draft) return;
    switch (draft.kind) {
      case "stroke": {
        const last = draft.points[draft.points.length - 1];
        if (Math.hypot(p.x - last.x, p.y - last.y) * zoom < 1.5) return;
        setDraft({ ...draft, points: [...draft.points, p] });
        return;
      }
      case "erase": {
        const last = draft.points[draft.points.length - 1];
        pendingRects.current.push(...brushRects(last, p));
        setDraft({ ...draft, points: [...draft.points, p] });
        return;
      }
      case "box":
        setDraft({ ...draft, to: p });
        return;
      case "move": {
        const dx = p.x - draft.from.x, dy = p.y - draft.from.y;
        // a few pixels of finger jitter are not a move (and keep a long press alive)
        if (!draft.moved && Math.hypot(dx, dy) * zoom < 5) return;
        cancelLongPress();
        const others = get().overlays.filter((o) => o.page === index && o.id !== draft.id);
        const s = snapDelta(draft.start, dx, dy, others, info, 6 / zoom);
        setGuides(s.guides);
        updateOverlay(draft.id, moved(draft.start, s.dx, s.dy), false);
        if (!draft.moved) setDraft({ ...draft, moved: true });
        return;
      }
      case "resize": {
        const o = get().overlays.find((x) => x.id === draft.id)!;
        let w = Math.max(6, draft.start.w + p.x - draft.from.x);
        let h = Math.max(6, draft.start.h + p.y - draft.from.y);
        if (o.kind === "image") h = w * (draft.start.h / draft.start.w); // imaginile își păstrează proporția
        updateOverlay(draft.id, { box: { ...draft.start, w, h } } as Partial<Overlay>, false);
        return;
      }
    }
  };

  const up = async () => {
    cancelLongPress();
    setGuides(null);
    const d = draft;
    setDraft(null);
    if (!d) return;
    const { color, width } = opts;
    switch (d.kind) {
      case "stroke":
        if (tool === "marker") addOverlay(index, { kind: "marker", points: d.points, color: opts.color === "#1a1a1a" ? "#ffd43b" : color, width: Math.max(10, width * 4) });
        else addOverlay(index, { kind: "ink", points: d.points, color, width, opacity: 1 });
        return;
      case "erase":
        await flush();
        await flushing.current;
        await eraseDone();
        return;
      case "box": {
        const b = norm(d.from, d.to);
        const tiny = b.w < 3 && b.h < 3;
        if (tool === "table") { placeTable(index, d.from, tiny ? undefined : b); return; }
        if (tool === "line" || tool === "arrow") {
          if (!tiny) addOverlay(index, { kind: tool, from: d.from, to: d.to, color, width });
          return;
        }
        const box = tiny ? { x: d.from.x - 60, y: d.from.y - (tool === "whiteout" ? 12 : 40), w: 120, h: tool === "whiteout" ? 24 : 80 } : b;
        if (tool === "whiteout") addOverlay(index, { kind: "whiteout", box, color: "#ffffff" });
        else addOverlay(index, { kind: tool as "rect" | "ellipse", box, color, width, fill: opts.fill ? color + "33" : null });
        return;
      }
      case "move":
        if (d.moved) commit({ overlays: get().overlays });
        return;
      case "resize":
        commit({ overlays: get().overlays });
        return;
    }
  };

  /** Double tap on an added object: edit it the way that object is edited. */
  const openObject = (o: Overlay, p: Pt) => {
    if (o.locked) return;
    switch (o.kind) {
      case "text":
      case "note":
        set({ editing: o.id, selected: o.id });
        return;
      case "table": {
        const c = cellAt(o, p);
        if (c) set({ cell: { id: o.id, ...c }, selected: o.id });
        return;
      }
      case "image":
        onEditImage(o.id);
        return;
    }
  };

  const startMove = (o: Overlay) => (e: RPE<SVGElement>) => {
    if (tool !== "select" || e.button !== 0 || get().gesture) return;
    e.stopPropagation();
    const p = toPage(e);
    if (get().cell && get().cell!.id !== o.id) set({ cell: null });
    set({ selected: o.id, menu: null, pageMenu: null });
    if (taps.tap({ x: e.clientX, y: e.clientY, t: performance.now(), key: o.id })) {
      // the editor that opens takes the focus; the tap's own default must not take it back
      e.preventDefault();
      cancelLongPress();
      setDraft(null);
      openObject(o, p);
      return;
    }
    // touch: holding still opens the object's menu (mouse users have right-click)
    const { clientX: x, clientY: y } = e;
    armLongPress(e, () => set({ menu: { id: o.id, x, y } }));
    if (o.locked) return;
    svg.current!.setPointerCapture(e.pointerId);
    setDraft({ kind: "move", id: o.id, from: p, start: o, moved: false });
  };

  /** Double tap / double click on the page itself: rewrite the PDF line under it (the "Edit text" tool in one go). */
  const editAt = async (p: Pt) => {
    const cs = await pdf.components(index).catch(() => [] as Component[]);
    const c = cs.filter((x) => x.kind === "text" && p.x >= x.box.x - 1 && p.x <= x.box.x + x.box.w + 1 && p.y >= x.box.y - 1 && p.y <= x.box.y + x.box.h + 1)
      .sort((a, b) => a.box.w * a.box.h - b.box.w * b.box.h)[0];
    if (c) editText(c);
  };

  const startResize = (o: Overlay & { box: Box }) => (e: RPE<SVGElement>) => {
    e.stopPropagation();
    cancelLongPress();
    svg.current!.setPointerCapture(e.pointerId);
    setDraft({ kind: "resize", id: o.id, from: toPage(e), start: o.box });
  };

  const tapField = (f: Field) => (e: RPE<SVGElement>) => {
    if (tool !== "select" || get().gesture) return;
    e.stopPropagation();
    e.preventDefault();
    set({ selected: null, editing: null, cell: null });
    if (f.readOnly || f.type === "signature" || f.type === "button") return;
    if (f.type === "checkbox" || f.type === "radio") { setField(index, f.index, !f.on); return; }
    setFieldEdit(f);
  };

  const sel = overlays.find((o) => o.id === selected);
  const css = { width: info.width * zoom, height: info.height * zoom };
  const cursorStyle = tool === "select" ? "default" : tool === "eraser" ? "none" : pickTool ? "pointer" : tool === "text" ? "text" : "crosshair";
  const hits = search ? search.hits.map((h, i) => ({ h, i })).filter((x) => x.h.page === index) : [];
  const editingCell = cell && overlays.find((o): o is Overlay & TableObject => o.id === cell.id && o.kind === "table");

  return (
    <div className={`page${ready ? " ready" : ""}`} ref={wrap} style={css} data-page={index}>
      <canvas ref={canvas} className="page-canvas" style={css} />
      <svg ref={svg} className="page-svg" viewBox={`0 0 ${info.width} ${info.height}`} style={{ ...css, cursor: cursorStyle }}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
        onContextMenu={(e) => {
          if (e.target !== e.currentTarget || tool !== "select") return;
          e.preventDefault();
          set({ pageMenu: { page: index, at: toPage(e), x: e.clientX, y: e.clientY } });
        }}
        onPointerLeave={() => { setCursor(null); setHover(null); }}>
        {fields.map((f) => (
          <rect key={`f${f.index}`} className={`field-box ${f.type}${f.readOnly ? " ro" : ""}`} x={f.box.x} y={f.box.y} width={f.box.w} height={f.box.h}
            rx={1.5} strokeWidth={1 / zoom} onPointerDown={tapField(f)}>
            <title>{f.name}</title>
          </rect>
        ))}
        {hits.map(({ h, i }) => h.boxes.map((b, k) => (
          <rect key={`h${i}-${k}`} className={`search-hit${search?.at === i ? " on" : ""}`} x={b.x - 1} y={b.y - 1} width={b.w + 2} height={b.h + 2} rx={2} />
        )))}
        {overlays.map((o) => (
          <g key={o.id} onPointerDown={startMove(o)}
            onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); cancelLongPress(); set({ selected: o.id, menu: { id: o.id, x: e.clientX, y: e.clientY } }); }}
            style={{ cursor: tool === "select" ? "move" : undefined, pointerEvents: tool === "select" ? "auto" : "none" }}
            opacity={editing === o.id && o.kind === "text" ? 0 : 1}>
            <OverlayShape o={o} hit={tool === "select"} hideCell={cell?.id === o.id ? cell : null} />
          </g>
        ))}

        {draft?.kind === "stroke" && (
          <OverlayShape o={tool === "marker"
            ? { id: "d", page: index, kind: "marker", points: draft.points, color: opts.color === "#1a1a1a" ? "#ffd43b" : opts.color, width: Math.max(10, opts.width * 4) }
            : { id: "d", page: index, kind: "ink", points: draft.points, color: opts.color, width: opts.width, opacity: 1 }} />
        )}
        {draft?.kind === "box" && <BoxDraft tool={tool} from={draft.from} to={draft.to} color={opts.color} width={opts.width} fill={opts.fill} />}
        {draft?.kind === "erase" && (
          <polyline points={draft.points.map((q) => `${q.x},${q.y}`).join(" ")} fill="none" stroke="#ff4d4f" strokeOpacity={0.18}
            strokeWidth={opts.brush} strokeLinecap="round" strokeLinejoin="round" />
        )}
        {tool === "eraser" && cursor && (
          <circle cx={cursor.x} cy={cursor.y} r={opts.brush / 2} fill="rgba(255,255,255,.35)" stroke="#e5484d" strokeWidth={1 / zoom} />
        )}
        {hover && (
          <rect className={tool === "remove" ? "hover-remove" : "hover-edit"} x={hover.box.x - 1} y={hover.box.y - 1}
            width={hover.box.w + 2} height={hover.box.h + 2} rx={1.5} strokeWidth={1.5 / zoom} />
        )}

        {sel && tool === "select" && editing !== sel.id && (() => {
          const b = bboxOf(sel);
          return (
            <g>
              <rect x={b.x - 3} y={b.y - 3} width={b.w + 6} height={b.h + 6} className="sel" strokeWidth={1.25 / zoom} />
              {editingCell && editingCell.id === sel.id && (() => {
                const cb = cellBox(editingCell, cell!.r, cell!.c);
                return <rect x={cb.x} y={cb.y} width={cb.w} height={cb.h} className="cell-on" strokeWidth={2 / zoom} />;
              })()}
              {"box" in sel && !sel.locked && (
                <g onPointerDown={startResize(sel as Overlay & { box: Box })}>
                  {/* the visible handle is small; the touch target around it is about 48 px */}
                  <rect x={b.x + b.w - 24 / zoom} y={b.y + b.h - 24 / zoom} width={48 / zoom} height={48 / zoom} fill="transparent" />
                  <circle cx={b.x + b.w + 1 / zoom} cy={b.y + b.h + 1 / zoom} r={7 / zoom} className="handle" strokeWidth={1.5 / zoom} />
                </g>
              )}
            </g>
          );
        })()}
        {guides && (
          <g className="guides" strokeWidth={1 / zoom}>
            {guides.x.map((x) => <line key={`x${x}`} x1={x} x2={x} y1={0} y2={info.height} />)}
            {guides.y.map((y) => <line key={`y${y}`} y1={y} y2={y} x1={0} x2={info.width} />)}
          </g>
        )}
      </svg>
      {overlays.filter((o): o is Overlay & { kind: "text" } => o.id === editing && o.kind === "text").map((o) => <TextEditor key={o.id} o={o} zoom={zoom} />)}
      {overlays.filter((o): o is Overlay & { kind: "note" } => o.id === editing && o.kind === "note").map((o) => <NoteEditor key={o.id} o={o} zoom={zoom} page={info} />)}
      {editingCell && <CellEditor key={`${cell!.id}:${cell!.r}:${cell!.c}`} o={editingCell} r={cell!.r} c={cell!.c} zoom={zoom} />}
      {fieldEdit && <FieldEditor f={fieldEdit} zoom={zoom} onClose={() => setFieldEdit(null)} />}
    </div>
  );
}

function norm(a: Pt, b: Pt): Box {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) };
}

function BoxDraft({ tool, from, to, color, width, fill }: { tool: string; from: Pt; to: Pt; color: string; width: number; fill: boolean }) {
  const b = norm(from, to);
  if (tool === "table") return <rect x={b.x} y={b.y} width={b.w} height={b.h} fill="none" stroke={color} strokeDasharray="4 3" strokeWidth={0.75} />;
  const o: Overlay | null =
    tool === "line" || tool === "arrow" ? { id: "d", page: 0, kind: tool, from, to, color, width }
      : tool === "whiteout" ? { id: "d", page: 0, kind: "whiteout", box: b, color: "#ffffff" }
        : { id: "d", page: 0, kind: tool as "rect" | "ellipse", box: b, color, width, fill: fill ? color + "33" : null };
  return (
    <g>
      <OverlayShape o={o} />
      {tool === "whiteout" && <rect x={b.x} y={b.y} width={b.w} height={b.h} fill="none" stroke="#999" strokeDasharray="3 2" strokeWidth={0.75} />}
    </g>
  );
}

/** Caseta de scris a unui text: același font și aceleași rânduri ca în PDF, ca ce vezi să fie ce iese. */
function TextEditor({ o, zoom }: { o: Overlay & { kind: "text" }; zoom: number }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  // focus pe loc, înainte de următoarea tastă (clicul care a creat caseta nu-l mai fură: preventDefault la apăsare)
  useLayoutEffect(() => {
    const t = ref.current;
    if (!t) return;
    t.focus({ preventScroll: true });
    t.setSelectionRange(t.value.length, t.value.length);
  }, []);
  const lines = o.text.split("\n");
  const cols = Math.max(4, ...lines.map((l) => l.length + 1));
  loadFaceOf(o);
  const st = textStyle(o);
  const finish = () => {
    const cur = get().overlays.find((x) => x.id === o.id);
    if (!cur || cur.kind !== "text") return;
    if (!cur.text.trim()) {
      commit({ overlays: get().overlays.filter((x) => x.id !== o.id) });
      set({ selected: null });
    } else commit({ overlays: get().overlays });
    if (get().editing === o.id) set({ editing: null });
  };
  return (
    <textarea ref={ref} className="text-editor" value={o.text} rows={lines.length} cols={cols} spellCheck={false}
      style={{
        left: o.at.x * zoom, top: o.at.y * zoom, fontSize: o.size * zoom, lineHeight: LINE_HEIGHT,
        color: o.color, fontFamily: st.fontFamily, fontWeight: st.fontWeight, fontStyle: st.fontStyle,
        letterSpacing: st.letter ? st.letter * zoom : undefined, wordSpacing: st.word ? st.word * zoom : undefined,
        transform: st.scale !== 1 ? `scaleX(${st.scale})` : undefined, transformOrigin: "0 0", width: `${cols * 0.62}em`,
      }}
      onChange={(e) => updateOverlay(o.id, { text: e.target.value }, false)}
      onBlur={finish}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape") (e.target as HTMLTextAreaElement).blur();
      }} />
  );
}

/** Typing in a table cell: the same font and size as the PDF, at the cell. Tab moves to the next cell. */
function CellEditor({ o, r, c, zoom }: { o: Overlay & TableObject; r: number; c: number; zoom: number }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const b = cellBox(o, r, c);
  const start = useRef(o.cells[r]?.[c] ?? "");
  useLayoutEffect(() => {
    const t = ref.current;
    if (!t) return;
    t.focus({ preventScroll: true });
    t.setSelectionRange(t.value.length, t.value.length);
  }, []);
  const write = (text: string) => {
    const cells = o.cells.map((row, i) => (i === r ? row.map((v, j) => (j === c ? text : v)) : row));
    updateOverlay(o.id, { cells } as Partial<Overlay>, false);
  };
  const finish = () => {
    const cur = get().overlays.find((x) => x.id === o.id);
    if (cur && cur.kind === "table" && (cur.cells[r]?.[c] ?? "") !== start.current) commit({ overlays: get().overlays });
  };
  const go = (dr: number, dc: number) => {
    let nr = r, nc = c + dc;
    if (nc >= o.cols) { nc = 0; nr++; } else if (nc < 0) { nc = o.cols - 1; nr--; }
    nr += dr;
    if (nr < 0 || nr >= o.rows) { set({ cell: null }); return; }
    set({ cell: { id: o.id, r: nr, c: nc } });
  };
  return (
    <textarea ref={ref} className="cell-editor" value={o.cells[r]?.[c] ?? ""} spellCheck={false}
      aria-label={t("table.cell", { r: r + 1, c: c + 1 })}
      style={{
        left: b.x * zoom, top: b.y * zoom, width: b.w * zoom, height: b.h * zoom, fontSize: o.size * zoom,
        lineHeight: LINE_HEIGHT, color: o.color, fontWeight: o.header && r === 0 ? 700 : 400, padding: `${3 * zoom}px`,
      }}
      onChange={(e) => write(e.target.value)}
      onBlur={finish}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Tab") { e.preventDefault(); finish(); go(0, e.shiftKey ? -1 : 1); }
        if (e.key === "Escape") { finish(); set({ cell: null }); }
      }} />
  );
}

/** A comment's editor: a small card next to the note. An empty note disappears when closed. */
function NoteEditor({ o, zoom, page }: { o: Overlay & { kind: "note" }; zoom: number; page: PageInfo }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const start = useRef(o.text);
  useLayoutEffect(() => { ref.current?.focus({ preventScroll: true }); }, []);
  const finish = () => {
    const cur = get().overlays.find((x) => x.id === o.id);
    if (!cur || cur.kind !== "note") return;
    if (!cur.text.trim()) removeOverlay(o.id);
    else if (cur.text !== start.current) commit({ overlays: get().overlays });
    if (get().editing === o.id) set({ editing: null });
  };
  const w = 240;
  const left = Math.max(4, Math.min(page.width * zoom - w - 4, o.at.x * zoom - 20));
  return (
    <div className="note-card" style={{ left, top: (o.at.y + 24) * zoom, width: w }} onPointerDown={(e) => e.stopPropagation()}>
      <textarea ref={ref} value={o.text} placeholder={t("note.placeholder")} rows={4}
        onChange={(e) => updateOverlay(o.id, { text: e.target.value }, false)}
        onBlur={finish}
        onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Escape") (e.target as HTMLTextAreaElement).blur(); }} />
      <div className="note-row">
        <span className="muted small">{t("note.hint")}</span>
        <button className="ghost tiny" onPointerDown={(e) => e.preventDefault()} onClick={() => ref.current?.blur()}>{t("note.done")}</button>
      </div>
    </div>
  );
}

/** Filling a text or choice field: a real input over the field, written into the PDF when it closes. */
function FieldEditor({ f, zoom, onClose }: { f: Field; zoom: number; onClose: () => void }) {
  const [value, setValue] = useState(f.value);
  const ref = useRef<HTMLInputElement & HTMLTextAreaElement & HTMLSelectElement>(null);
  useLayoutEffect(() => { ref.current?.focus({ preventScroll: true }); }, []);
  const done = () => {
    if (value !== f.value) setField(f.page, f.index, value);
    onClose();
  };
  const style = {
    left: f.box.x * zoom, top: f.box.y * zoom, width: Math.max(f.box.w * zoom, 80), height: Math.max(f.box.h * zoom, 32),
    fontSize: Math.max(13, Math.min(f.box.h * zoom * 0.62, 22)),
  };
  const keys = (e: React.KeyboardEvent) => {
    e.stopPropagation();
    if (e.key === "Escape") onClose();
    if (e.key === "Enter" && !f.multiline) done();
  };
  if (f.type === "choice") {
    return (
      <select ref={ref} className="field-editor" style={style} value={value} aria-label={f.name}
        onChange={(e) => { setValue(e.target.value); setField(f.page, f.index, e.target.value); onClose(); }} onBlur={onClose} onKeyDown={keys}>
        {!f.options.includes(value) && <option value={value}>{value || "—"}</option>}
        {f.options.map((o) => <option key={o} value={o}>{o}</option>)}
      </select>
    );
  }
  return f.multiline
    ? <textarea ref={ref} className="field-editor" style={style} value={value} aria-label={f.name} onChange={(e) => setValue(e.target.value)} onBlur={done} onKeyDown={keys} />
    : <input ref={ref} className="field-editor" style={style} value={value} aria-label={f.name} onChange={(e) => setValue(e.target.value)} onBlur={done} onKeyDown={keys} enterKeyHint="done" />;
}
