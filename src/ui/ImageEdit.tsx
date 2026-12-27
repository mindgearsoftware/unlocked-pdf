/**
 * The photo editor: a picture (from the camera or the gallery) is turned and cropped before it goes on a page or
 * becomes a page. Done on a canvas on the device; the result is a JPEG (a PNG stays PNG, for transparency).
 */
import { useEffect, useRef, useState } from "react";
import { t } from "../i18n";
import { dragCrop, FULL, nextTurn, outputSize, turnCrop, turned, type Crop, type Handle, type Turn } from "./crop";
import { Icon } from "./icons";
import { Modal } from "./Modals";

export type Edited = { bytes: Uint8Array; mime: string; width: number; height: number; name: string };

/** Draws `bmp` turned by `turn` onto ctx, in the turned picture's own pixel space (call after scaling/translating). */
function drawTurned(ctx: CanvasRenderingContext2D, bmp: ImageBitmap, turn: Turn) {
  const { width: w, height: h } = bmp;
  if (turn === 90) { ctx.translate(h, 0); ctx.rotate(Math.PI / 2); }
  else if (turn === 180) { ctx.translate(w, h); ctx.rotate(Math.PI); }
  else if (turn === 270) { ctx.translate(0, w); ctx.rotate(-Math.PI / 2); }
  ctx.drawImage(bmp, 0, 0);
}

export function ImageEditModal({ file, onDone, onClose, title }: {
  file: Blob & { name?: string }; onDone: (r: Edited) => void; onClose: () => void; title?: string;
}) {
  const [bmp, setBmp] = useState<ImageBitmap | null>(null);
  const [error, setError] = useState(false);
  const [turn, setTurn] = useState<Turn>(0);
  const [crop, setCrop] = useState<Crop>(FULL);
  const [busy, setBusy] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });

  useEffect(() => {
    let gone = false;
    // phone photos are stored sideways with an EXIF tag; the bitmap comes out upright
    createImageBitmap(file, { imageOrientation: "from-image" } as ImageBitmapOptions).then((b) => { if (!gone) setBmp(b); else b.close(); }).catch(() => setError(true));
    return () => { gone = true; };
  }, [file]);
  useEffect(() => () => bmp?.close(), [bmp]);

  // the preview: the turned picture, fitted to the stage
  useEffect(() => {
    const c = canvas.current, s = stage.current;
    if (!bmp || !c || !s) return;
    const r = turned(bmp.width, bmp.height, turn);
    // the stage's inner width (its padding is 14 px each side)
    const maxW = s.clientWidth - 28, maxH = Math.min(window.innerHeight * 0.56, 560);
    const k = Math.min(maxW / r.w, maxH / r.h, 1.5);
    const w = Math.round(r.w * k), h = Math.round(r.h * k);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    c.width = w * dpr; c.height = h * dpr;
    c.style.width = `${w}px`; c.style.height = `${h}px`;
    const ctx = c.getContext("2d")!;
    ctx.setTransform(k * dpr, 0, 0, k * dpr, 0, 0);
    drawTurned(ctx, bmp, turn);
    setBox({ w, h });
  }, [bmp, turn]);

  const drag = (h: Handle) => (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const start = { x: e.clientX, y: e.clientY, c: crop };
    const mv = (ev: PointerEvent) => setCrop(dragCrop(start.c, h, (ev.clientX - start.x) / box.w, (ev.clientY - start.y) / box.h));
    const end = () => { el.removeEventListener("pointermove", mv); el.removeEventListener("pointerup", end); el.removeEventListener("pointercancel", end); };
    el.addEventListener("pointermove", mv);
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
  };

  const rotate = (dir: 1 | -1) => {
    if (dir > 0) { setTurn(nextTurn(turn)); setCrop(turnCrop(crop)); }
    else { setTurn(nextTurn(nextTurn(nextTurn(turn)))); setCrop(turnCrop(turnCrop(turnCrop(crop)))); }
  };

  const done = async () => {
    if (!bmp) return;
    setBusy(true);
    try {
      const out = outputSize(bmp.width, bmp.height, turn, crop);
      const r = turned(bmp.width, bmp.height, turn);
      const c = document.createElement("canvas");
      c.width = out.w; c.height = out.h;
      const ctx = c.getContext("2d")!;
      const png = file.type === "image/png";
      if (!png) { ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, out.w, out.h); }
      ctx.scale(out.scale, out.scale);
      ctx.translate(-crop.x * r.w, -crop.y * r.h);
      drawTurned(ctx, bmp, turn);
      const mime = png ? "image/png" : "image/jpeg";
      const blob = await new Promise<Blob>((ok, fail) => c.toBlob((b) => (b ? ok(b) : fail(new Error("encode"))), mime, 0.9));
      const base = (file.name ?? "photo").replace(/\.[a-z0-9]+$/i, "");
      onDone({ bytes: new Uint8Array(await blob.arrayBuffer()), mime, width: out.w, height: out.h, name: `${base}.${png ? "png" : "jpg"}` });
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };

  const frame = { left: crop.x * box.w, top: crop.y * box.h, width: crop.w * box.w, height: crop.h * box.h };
  return (
    <Modal title={title ?? t("photo.title")} onClose={onClose}>
      <div className="photo-stage" ref={stage}>
        {error ? <p className="cert-error">{t("error.badImage")}</p> : !bmp ? <p className="muted">{t("busy.opening")}</p> : null}
        <div className="photo-frame-wrap" style={{ width: box.w, height: box.h }}>
          <canvas ref={canvas} />
          {bmp && box.w > 0 && (
            <div className="crop" style={frame} onPointerDown={drag("move")}>
              {(["nw", "ne", "sw", "se"] as const).map((h) => <span key={h} className={`crop-h ${h}`} onPointerDown={drag(h)} />)}
              <span className="crop-grid" />
            </div>
          )}
        </div>
      </div>
      <div className="modal-row wrap">
        <button className="soft" onClick={() => rotate(-1)} disabled={!bmp} title={t("photo.left")} aria-label={t("photo.left")}>{Icon.rotateLeft}</button>
        <button className="soft" onClick={() => rotate(1)} disabled={!bmp} title={t("photo.right")} aria-label={t("photo.right")}>{Icon.rotate}</button>
        <button className="soft" onClick={() => setCrop(FULL)} disabled={!bmp}>{Icon.crop}<span>{t("photo.reset")}</span></button>
        <span className="grow" />
        <button className="primary" onClick={done} disabled={!bmp || busy}>{Icon.check}<span>{t("photo.use")}</span></button>
      </div>
    </Modal>
  );
}
