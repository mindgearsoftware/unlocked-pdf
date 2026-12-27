/** The bar of the web pages: the same as mindgearsoftware.com's, with "Unlocked" as its section, and the language. */
import { useEffect, useRef } from "react";
import { HUB_LANGS, SITE } from "../config";
import { LANGS, setLang } from "../i18n";
import { useLang } from "../i18n/react";

const BASE = import.meta.env.BASE_URL;

export function SiteBar() {
  const lang = useLang();
  const box = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    // a click anywhere else closes the list, as on the main site
    const close = (e: PointerEvent) => { if (box.current && !box.current.contains(e.target as Node)) box.current.removeAttribute("open"); };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, []);
  const cur = LANGS.find((l) => l.id === lang) ?? LANGS[0];
  return (
    <header className="mg-bar">
      <span className="mg-brand">
        <a className="mg-logo" href={SITE.home} aria-label="MindGear">
          <img src={`${BASE}brand/mindgear-emblema.webp`} alt="" className="mg-emblem" width={176} height={178} />
          <img src={`${BASE}brand/mindgear-cuvant.webp`} alt="MindGear" className="mg-word" width={460} height={73} />
        </a>
        <span className="mg-sep" aria-hidden="true" />
        <a className="mg-section" href={BASE + (HUB_LANGS.find((l) => l.id === lang)?.path ?? "")}>Unlocked</a>
      </span>
      <details className="mg-langs" ref={box}>
        <summary aria-label={`Language: ${cur.name}`}><span className="mg-flag" data-flag={cur.id}>{cur.label}</span></summary>
        <ul>
          {[...LANGS].sort((a, b) => (a.id === "ro" ? -1 : b.id === "ro" ? 1 : 0)).map((l) => (
            <li key={l.id}>
              <button lang={l.id} data-lang={l.id} aria-current={l.id === lang ? "page" : undefined}
                onClick={() => { void setLang(l.id); box.current?.removeAttribute("open"); }}>
                <span className="mg-flag" data-flag={l.id}>{l.name}</span>
              </button>
            </li>
          ))}
        </ul>
      </details>
    </header>
  );
}
