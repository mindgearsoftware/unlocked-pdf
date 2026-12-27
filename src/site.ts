/** What every page of the site shares: fonts, base styles, language-aware title, offline support. */
import "@fontsource/cormorant-garamond/latin-ext-400.css";
import "@fontsource/cormorant-garamond/latin-ext-400-italic.css";
import "@fontsource/cormorant-garamond/latin-ext-500.css";
import "@fontsource/cormorant-garamond/400.css";
import "@fontsource/cormorant-garamond/400-italic.css";
import "@fontsource/cormorant-garamond/500.css";
import "@fontsource-variable/inter";
import "@fontsource-variable/source-serif-4/opsz.css";
import "@fontsource-variable/source-serif-4/opsz-italic.css";
import "./base.css";
import { getLang, onLang, t, type Key } from "./i18n";

/** The static HTML is in English; this keeps lang, title and description in the chosen language. */
export function syncDocument(title: Key, description: Key) {
  const apply = () => {
    document.documentElement.lang = getLang();
    document.title = t(title);
    document.querySelector('meta[name="description"]')?.setAttribute("content", t(description));
  };
  apply();
  onLang(apply);
}

// installable and usable offline (production only; in development it would cache stale modules)
export function registerOffline() {
  if (import.meta.env.PROD && "serviceWorker" in navigator) {
    const base = import.meta.env.BASE_URL;
    window.addEventListener("load", () => navigator.serviceWorker.register(`${base}sw.js`, { scope: base }).catch(() => {}));
  }
}
