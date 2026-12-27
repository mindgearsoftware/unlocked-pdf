/** Signing with a certificate file: choose the .p12/.pfx, type its password, get a signed copy. */
import { useRef, useState } from "react";
import { signWithCertificate, type Signed } from "../actions";
import type { Pt } from "../engine/types";
import { t } from "../i18n";
import { Icon } from "./icons";
import { Modal } from "./Modals";

export function CertModal({ place, onClose }: { place: { page: number; at: Pt } | null; onClose: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [password, setPassword] = useState("");
  const [visible, setVisible] = useState(place !== null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<Signed | null>(null);

  const sign = async () => {
    if (!file) { setError(t("cert.noFile")); return; }
    setBusy(true);
    setError(null);
    try {
      setDone(await signWithCertificate(new Uint8Array(await file.arrayBuffer()), password, visible ? place : null));
      setPassword("");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    return (
      <Modal title={t("cert.title")} onClose={onClose}>
        <p className="cert-done">{Icon.seal}<span>{t("cert.done", { name: done.name, date: done.date })}</span></p>
        <p className="muted small">{done.where ? t("app.saved", { file: done.where }) : t("toast.downloaded")}</p>
        <p className="muted small">{t("cert.note")}</p>
        <div className="modal-row"><span className="grow" /><button className="primary" onClick={onClose}>{t("close")}</button></div>
      </Modal>
    );
  }

  return (
    <Modal title={t("cert.title")} onClose={onClose}>
      <p className="muted">{t("cert.body")}</p>
      <input ref={input} type="file" accept=".p12,.pfx,application/x-pkcs12" hidden
        onChange={(e) => { setFile(e.target.files?.[0] ?? null); setError(null); e.target.value = ""; }} />
      <div className="cert-form">
        <button className="soft cert-file" onClick={() => input.current?.click()}>
          {Icon.seal}<span>{file ? file.name : t("cert.choose")}</span>
        </button>
        <label className="cert-field">
          <span>{t("cert.password")}</span>
          <input type="password" value={password} autoComplete="off" onChange={(e) => { setPassword(e.target.value); setError(null); }}
            onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") sign(); }} />
        </label>
        {place && (
          <label className="cert-check">
            <input type="checkbox" checked={visible} onChange={(e) => setVisible(e.target.checked)} />
            <span>{t("cert.visible", { n: place.page + 1 })}</span>
          </label>
        )}
      </div>
      {error && <p className="cert-error" role="alert">{error}</p>}
      <p className="muted small">{t("cert.note")}</p>
      <p className="muted small">{t("cert.token")}</p>
      <div className="modal-row">
        <span className="grow" />
        <button className="primary" onClick={sign} disabled={busy}>{Icon.seal}<span>{busy ? t("busy.signing") : t("cert.sign")}</span></button>
      </div>
    </Modal>
  );
}
