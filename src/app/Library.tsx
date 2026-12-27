/** The start screen's shelf of recent documents (app only): a tap reopens one, the × takes it off the shelf. */
import { useEffect, useState } from "react";
import { openBytes } from "../actions";
import { locale, t } from "../i18n";
import { toast } from "../store";
import { Icon } from "../ui/icons";
import { list, load, onLibrary, remove, touch, type Entry } from "./shelf";
import { setCurrent } from "./recent";

export default function Library() {
  const [items, setItems] = useState<Entry[] | null>(null);
  useEffect(() => {
    const refresh = () => list().then(setItems).catch(() => setItems([]));
    refresh();
    return onLibrary(refresh);
  }, []);
  if (!items?.length) return null;

  const open = async (e: Entry) => {
    const doc = await load(e.id).catch(() => null);
    if (!doc) { toast(t("library.gone")); remove(e.id); return; }
    setCurrent(e.id);
    if (await openBytes(`${doc.name}.pdf`, doc.bytes)) touch(e.id);
  };
  const when = (at: number) => new Date(at).toLocaleDateString(locale(), { day: "numeric", month: "short" });

  return (
    <section className="library" aria-label={t("library.title")}>
      <h2 className="library-title">{Icon.library}<span>{t("library.title")}</span></h2>
      <div className="shelf">
        {items.map((e, i) => (
          <div className="book" key={e.id} style={{ animationDelay: `${i * 45}ms` }}>
            <button className="book-cover" onClick={() => open(e)} title={e.name}>
              {e.thumb ? <img src={e.thumb} alt="" /> : <span className="book-blank">{Icon.file}</span>}
            </button>
            <div className="book-meta">
              <span className="book-name" title={e.name}>{e.name}</span>
              <span className="book-sub">{t("library.meta", { n: e.pages, date: when(e.at) })}</span>
            </div>
            <button className="book-x ghost tiny" onClick={() => remove(e.id)} title={t("library.remove")} aria-label={t("library.remove")}>{Icon.close}</button>
          </div>
        ))}
      </div>
      <p className="muted small library-note">{t("library.note")}</p>
    </section>
  );
}
