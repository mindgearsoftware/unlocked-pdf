/** Page numbering: where, how, from which number; then one text per page (editable, one Undo step). */
import { useState } from "react";
import { numberPages } from "../actions";
import { t, type Key } from "../i18n";
import { DEFAULT_NUMBERS, numberLabel, type NumberFormat, type NumberOptions, type NumberPosition } from "../numbering";
import { useStore } from "../store";
import { Modal } from "./Modals";
import { textWidth } from "./overlays";

const POSITIONS: NumberPosition[] = ["bottom-center", "bottom-right", "bottom-left", "top-center", "top-right"];
const FORMATS: NumberFormat[] = ["n", "n-of", "page-n", "page-n-of"];

export function NumbersModal({ onClose }: { onClose: () => void }) {
  const count = useStore((s) => s.pages.length);
  const [o, setO] = useState<NumberOptions>(DEFAULT_NUMBERS);
  const p = (patch: Partial<NumberOptions>) => setO((x) => ({ ...x, ...patch }));
  const words = { page: t("numbers.wordPage"), pageOf: t("numbers.wordPageOf") };
  const total = count - (o.skipFirst ? 1 : 0) + o.start - 1;
  return (
    <Modal title={t("numbers.title")} onClose={onClose}>
      <div className="form-grid">
        <span className="form-label">{t("numbers.position")}</span>
        <div className="seg wrap">
          {POSITIONS.map((v) => (
            <button key={v} className={`seg-btn${o.position === v ? " on" : ""}`} onClick={() => p({ position: v })}>
              <PosIcon v={v} />{t(`numbers.pos.${v}` as Key)}
            </button>
          ))}
        </div>
        <span className="form-label">{t("numbers.format")}</span>
        <div className="seg wrap">
          {FORMATS.map((f) => (
            <button key={f} className={`seg-btn${o.format === f ? " on" : ""}`} onClick={() => p({ format: f })}>
              {numberLabel(f, o.start, Math.max(total, o.start), words)}
            </button>
          ))}
        </div>
        <span className="form-label">{t("numbers.start")}</span>
        <div className="row-inline">
          <input className="num-input" type="number" min={0} max={9999} value={o.start} inputMode="numeric"
            onChange={(e) => p({ start: Math.max(0, Math.min(9999, Math.round(+e.target.value || 0))) })} />
          <label className="cert-check"><input type="checkbox" checked={o.skipFirst} onChange={(e) => p({ skipFirst: e.target.checked })} /><span>{t("numbers.skipFirst")}</span></label>
        </div>
        <span className="form-label">{t("props.size")}</span>
        <div className="seg">
          {[8, 9, 10, 11, 12, 14].map((n) => <button key={n} className={`seg-btn${o.size === n ? " on" : ""}`} onClick={() => p({ size: n })}>{n}</button>)}
        </div>
      </div>
      <div className="modal-row">
        <span className="muted small">{t("numbers.note")}</span>
        <span className="grow" />
        <button className="primary" disabled={count - (o.skipFirst ? 1 : 0) < 1} onClick={() => {
          numberPages(o, (text, size) => textWidth({ text, size, bold: false }));
          onClose();
        }}>{t("numbers.apply")}</button>
      </div>
    </Modal>
  );
}

/** A tiny page with a dot where the number goes. */
function PosIcon({ v }: { v: NumberPosition }) {
  const [vv, h] = v.split("-");
  const cx = h === "left" ? 6 : h === "right" ? 14 : 10, cy = vv === "top" ? 6 : 20;
  return (
    <svg viewBox="0 0 20 26" width="15" height="19" aria-hidden="true">
      <rect x="1" y="1" width="18" height="24" rx="2" fill="none" stroke="currentColor" strokeWidth="1.4" />
      <rect x={cx - 2.5} y={cy - 1.2} width="5" height="2.4" rx="1" fill="currentColor" />
    </svg>
  );
}
