/** Obiectele adăugate, desenate în SVG peste pagină (în spațiul paginii: viewBox = mărimea ei în puncte). */
import { useEffect, useMemo } from "react";
import { arrowHead, cellBox, cellTextAt, HEADER_TINT, tableGrid } from "../engine/content";
import { t } from "../i18n";
import { FONT_ASCENT, LINE_HEIGHT, type Box, type Overlay, type TextObject } from "../engine/types";
import { loadFaceOf, textStyle } from "./fontfaces";

const canvas = typeof document !== "undefined" ? document.createElement("canvas").getContext("2d") : null;

export function textWidth(o: Pick<TextObject, "text" | "size" | "bold" | "font">): number {
  if (!canvas) return 0;
  const st = textStyle(o);
  canvas.font = `${st.fontStyle} ${st.fontWeight} ${o.size}px ${st.fontFamily}`;
  const width = (l: string) => (canvas.measureText(l).width + Array.from(l).length * st.letter + (l.split(" ").length - 1) * st.word) * st.scale;
  return Math.max(...o.text.split("\n").map(width), o.size * 0.6);
}

/** Caseta în care stă obiectul (pentru selecție). */
export function bboxOf(o: Overlay): Box {
  const pad = (b: Box, p: number) => ({ x: b.x - p, y: b.y - p, w: b.w + 2 * p, h: b.h + 2 * p });
  switch (o.kind) {
    case "ink":
    case "marker": {
      const xs = o.points.map((p) => p.x), ys = o.points.map((p) => p.y);
      const x = Math.min(...xs), y = Math.min(...ys);
      return pad({ x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }, o.width / 2);
    }
    case "line":
    case "arrow": {
      const x = Math.min(o.from.x, o.to.x), y = Math.min(o.from.y, o.to.y);
      return pad({ x, y, w: Math.abs(o.to.x - o.from.x), h: Math.abs(o.to.y - o.from.y) }, Math.max(o.width, 6));
    }
    case "text":
      return { x: o.at.x, y: o.at.y, w: textWidth(o), h: o.text.split("\n").length * LINE_HEIGHT * o.size };
    case "note":
      return { x: o.at.x, y: o.at.y, w: 20, h: 20 };
    default:
      return o.box;
  }
}

function useObjectUrl(o: Overlay): string | null {
  const url = useMemo(
    () => (o.kind === "image" ? URL.createObjectURL(new Blob([o.bytes as BlobPart], { type: o.mime })) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [o.kind === "image" ? o.bytes : null],
  );
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  return url;
}

const pts = (p: { x: number; y: number }[]) => p.map((q) => `${q.x},${q.y}`).join(" ");

/** Un obiect; `hit` adaugă o zonă de atingere mai lată (liniile subțiri se apucă greu). */
export function OverlayShape({ o, hit, hideCell }: { o: Overlay; hit?: boolean; hideCell?: { r: number; c: number } | null }) {
  const url = useObjectUrl(o);
  const hitStroke = hit ? { stroke: "transparent", strokeWidth: 14, fill: "none", pointerEvents: "stroke" as const } : null;
  switch (o.kind) {
    case "ink":
    case "marker": {
      const line = (
        <polyline points={pts(o.points.length === 1 ? [o.points[0], o.points[0]] : o.points)} fill="none" stroke={o.color}
          strokeWidth={o.width} strokeLinecap="round" strokeLinejoin="round"
          opacity={o.kind === "marker" ? 0.4 : o.opacity}
          style={o.kind === "marker" ? { mixBlendMode: "multiply" } : undefined} />
      );
      return <g>{line}{hitStroke && <polyline points={pts(o.points)} {...hitStroke} />}</g>;
    }
    case "rect":
      return <rect x={o.box.x} y={o.box.y} width={o.box.w} height={o.box.h} stroke={o.color} strokeWidth={o.width}
        fill={o.fill ?? "transparent"} strokeLinejoin="round" pointerEvents={hit ? "all" : undefined} />;
    case "ellipse":
      return <ellipse cx={o.box.x + o.box.w / 2} cy={o.box.y + o.box.h / 2} rx={o.box.w / 2} ry={o.box.h / 2}
        stroke={o.color} strokeWidth={o.width} fill={o.fill ?? "transparent"} pointerEvents={hit ? "all" : undefined} />;
    case "line":
    case "arrow":
      return (
        <g>
          <line x1={o.from.x} y1={o.from.y} x2={o.to.x} y2={o.to.y} stroke={o.color} strokeWidth={o.width} strokeLinecap="round" />
          {o.kind === "arrow" && <polygon points={pts(arrowHead(o.from, o.to, o.width))} fill={o.color} />}
          {hitStroke && <line x1={o.from.x} y1={o.from.y} x2={o.to.x} y2={o.to.y} {...hitStroke} />}
        </g>
      );
    case "whiteout":
      return <rect x={o.box.x} y={o.box.y} width={o.box.w} height={o.box.h} fill={o.color} />;
    case "image":
      return url ? <image href={url} x={o.box.x} y={o.box.y} width={o.box.w} height={o.box.h} preserveAspectRatio="none" /> : null;
    case "table": {
      const { xs, ys } = tableGrid(o);
      const x0 = xs[0], x1 = xs[xs.length - 1], y0 = ys[0], y1 = ys[ys.length - 1];
      return (
        <g>
          <rect x={x0} y={y0} width={x1 - x0} height={y1 - y0} fill={o.fill ?? "transparent"} pointerEvents={hit ? "all" : undefined} />
          {o.header && <rect x={x0} y={y0} width={x1 - x0} height={ys[1] - y0} fill={HEADER_TINT} />}
          <g stroke={o.border} strokeWidth={0.75}>
            {xs.map((x, i) => <line key={`x${i}`} x1={x} x2={x} y1={y0} y2={y1} />)}
            {ys.map((y, i) => <line key={`y${i}`} x1={x0} x2={x1} y1={y} y2={y} />)}
          </g>
          {o.cells.flatMap((row, r) => row.map((text, c) => {
            if (!text || (hideCell && hideCell.r === r && hideCell.c === c)) return null;
            const b = cellBox(o, r, c), at = cellTextAt(o, r, c);
            // a nested svg clips the text to its cell, like the clipping path written into the PDF
            return (
              <svg key={`${r}:${c}`} x={b.x} y={b.y} width={b.w} height={b.h} overflow="hidden">
                <text fill={o.color} fontFamily="Foaie Sans" fontSize={o.size} fontWeight={o.header && r === 0 ? 700 : 400} style={{ fontKerning: "none", whiteSpace: "pre" }}>
                  {text.split("\n").map((line, i) => (
                    <tspan key={i} x={at.x - b.x} y={at.y - b.y + o.size * (FONT_ASCENT + i * LINE_HEIGHT)}>{line || " "}</tspan>
                  ))}
                </text>
              </svg>
            );
          }))}
          {hit && <title>{t("overlay.table")}</title>}
        </g>
      );
    }
    case "note":
      return (
        <g className="note-pin">
          <path d={`M${o.at.x + 2} ${o.at.y + 2}h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-9l-5 4v-4h-2a2 2 0 0 1-2-2v-10a2 2 0 0 1 2-2z`}
            fill={o.color} stroke="#5b4212" strokeWidth={0.8} strokeLinejoin="round" />
          <path d={`M${o.at.x + 6} ${o.at.y + 7.5}h10M${o.at.x + 6} ${o.at.y + 11}h7`} stroke="#5b4212" strokeWidth={1} strokeLinecap="round" />
          {hit && <rect x={o.at.x - 6} y={o.at.y - 6} width={32} height={32} fill="transparent" />}
          {o.text && <title>{o.text}</title>}
        </g>
      );
    case "text": {
      loadFaceOf(o);
      const st = textStyle(o);
      return (
        <text fill={o.color} fontFamily={st.fontFamily} fontSize={o.size} fontWeight={st.fontWeight} fontStyle={st.fontStyle}
          letterSpacing={st.letter || undefined} wordSpacing={st.word || undefined}
          transform={st.scale !== 1 ? `translate(${o.at.x} 0) scale(${st.scale} 1) translate(${-o.at.x} 0)` : undefined}
          style={{ fontKerning: "none", fontVariantLigatures: "none", whiteSpace: "pre" }}>
          {o.text.split("\n").map((line, i) => (
            <tspan key={i} x={o.at.x} y={o.at.y + o.size * (FONT_ASCENT + i * LINE_HEIGHT)}>{line || " "}</tspan>
          ))}
          {hit && <title>{t("overlay.dblclick")}</title>}
        </text>
      );
    }
  }
}
