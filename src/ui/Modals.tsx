/** Ferestrele: semnătura desenată și susținerea proiectului. */
import { useCallback, useEffect, useRef, useState } from "react";
import { DONATE_URL, QUOTE } from "../config";
import { nudgeClosed, nudgeDonated } from "../nudge";
import { t } from "../i18n";
import { Icon } from "./icons";

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="modal-back" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title}>
        <header><h2>{title}</h2><button className="ghost" onClick={onClose} aria-label={t("close")}>{Icon.close}</button></header>
        {children}
      </div>
    </div>
  );
}

/** Semnătura: desenată cu mouse-ul sau degetul pe un fundal transparent, întoarsă ca PNG. */
export function SignatureModal({ onDone, onClose }: { onDone: (png: Uint8Array, w: number, h: number) => void; onClose: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [empty, setEmpty] = useState(true);
  const [ink, setInk] = useState("#1a1a1a");
  const last = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const c = ref.current!;
    const dpr = window.devicePixelRatio || 1;
    c.width = c.clientWidth * dpr;
    c.height = c.clientHeight * dpr;
    c.getContext("2d")!.scale(dpr, dpr);
  }, []);

  const at = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const draw = (e: React.PointerEvent) => {
    if (!last.current) return;
    const ctx = ref.current!.getContext("2d")!;
    const p = at(e);
    ctx.strokeStyle = ink;
    ctx.lineWidth = 2.4;
    ctx.lineCap = ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(last.current.x, last.current.y);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    last.current = p;
    setEmpty(false);
  };
  const clear = () => {
    const c = ref.current!;
    c.getContext("2d")!.clearRect(0, 0, c.width, c.height);
    setEmpty(true);
  };
  /** Doar partea desenată (fără marginile goale), ca semnătura să se așeze strâns pe pagină. */
  const done = async () => {
    const c = ref.current!;
    const ctx = c.getContext("2d")!;
    const { data, width, height } = ctx.getImageData(0, 0, c.width, c.height);
    let x0 = width, y0 = height, x1 = 0, y1 = 0;
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] > 8) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    }
    if (x1 <= x0) return;
    const pad = 6, w = x1 - x0 + 2 * pad, h = y1 - y0 + 2 * pad;
    const out = document.createElement("canvas");
    out.width = w;
    out.height = h;
    out.getContext("2d")!.drawImage(c, x0 - pad, y0 - pad, w, h, 0, 0, w, h);
    const blob = await new Promise<Blob>((ok) => out.toBlob((b) => ok(b!), "image/png"));
    const dpr = window.devicePixelRatio || 1;
    onDone(new Uint8Array(await blob.arrayBuffer()), w / dpr, h / dpr);
  };

  return (
    <Modal title={t("sig.title")} onClose={onClose}>
      <canvas ref={ref} className="sig-pad"
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); last.current = at(e); }}
        onPointerMove={draw} onPointerUp={() => (last.current = null)} />
      <div className="modal-row">
        <div className="swatches">
          {["#1a1a1a", "#1f3a8a"].map((c) => (
            <button key={c} className={`swatch${ink === c ? " on" : ""}`} style={{ background: c }} onClick={() => setInk(c)} aria-label={c} />
          ))}
        </div>
        <span className="grow" />
        <button className="soft" onClick={clear} disabled={empty}>{t("sig.clear")}</button>
        <button className="primary" onClick={done} disabled={empty}>{t("sig.place")}</button>
      </div>
    </Modal>
  );
}

export function DonateModal({ onClose }: { onClose: () => void }) {
  return (
    <Modal title={t("donate.title")} onClose={onClose}>
      <blockquote className="quote small">
        <p>“{QUOTE.text}”</p>
        <footer>{QUOTE.author}, {QUOTE.role}</footer>
      </blockquote>
      <p className="muted">{t("donate.body")}</p>
      <div className="modal-row">
        <span className="grow" />
        {DONATE_URL
          ? <a className="primary" href={DONATE_URL} target="_blank" rel="noopener">{Icon.heart}{t("donate.button")}</a>
          : <span className="muted small">{t("donate.unset")}</span>}
      </div>
    </Modal>
  );
}

/** After a download on the website: a small band offering a donation. Never blocks; closes with a click or Esc. */
export function DonateNudge({ onClose }: { onClose: () => void }) {
  const close = useCallback(() => { nudgeClosed(); onClose(); }, [onClose]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [close]);
  return (
    <aside className="nudge" role="status" aria-live="polite">
      <span className="nudge-icon">{Icon.heart}</span>
      <p>{t("nudge.text")}</p>
      <div className="nudge-row">
        <button className="ghost" onClick={close}>{t("nudge.later")}</button>
        <a className="primary" href={DONATE_URL} target="_blank" rel="noopener" onClick={() => { nudgeDonated(); onClose(); }}>{t("nudge.donate")}</a>
      </div>
      <button className="ghost nudge-x" onClick={close} aria-label={t("close")}>{Icon.close}</button>
    </aside>
  );
}
