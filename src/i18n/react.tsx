/** React bindings: re-render on language change, and the language switch (EN · RO pills, or a list for more). */
import { useSyncExternalStore } from "react";
import { LANGS, getLang, onLang, setLang, t } from "./index";

export function useLang() {
  return useSyncExternalStore(onLang, getLang);
}

export function LangSwitch() {
  const lang = useLang();
  if (LANGS.length > 2) {
    return (
      <select className="lang-select" value={lang} aria-label={t("lang.label")} title={t("lang.label")}
        onChange={(e) => void setLang(e.target.value as typeof lang)}>
        {LANGS.map((l) => <option key={l.id} value={l.id} lang={l.id}>{l.label}</option>)}
      </select>
    );
  }
  return (
    <div className="lang" role="group" aria-label="Language / Limba">
      {LANGS.map((l) => (
        <button key={l.id} lang={l.id} className={l.id === lang ? "on" : ""} aria-pressed={l.id === lang}
          title={l.name} onClick={() => void setLang(l.id)}>{l.label}</button>
      ))}
    </div>
  );
}
