import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { addImages, download, imagesToPdf, mergeFile, openFile, redo, undo } from "./actions";
import { DONATE_URL, IS_APP, QUOTE, SITE } from "./config";
import type { Overlay, Pt } from "./engine/types";
import { t } from "./i18n";
import { LangSwitch, useLang } from "./i18n/react";
import { SiteBar } from "./ui/SiteBar";
import { addOverlay, get, removeOverlay, set, updateOverlay, useStore } from "./store";
import { Icon } from "./ui/icons";
import { CoffeeCup, FeedTable, InkRule, ToolRow } from "./ui/landing-art";
import { CertModal } from "./ui/CertModal";
import { useTouchGestures } from "./ui/gestures";
import { ImageEditModal, type Edited } from "./ui/ImageEdit";
import { ObjectMenu, PageMenu } from "./ui/ObjectMenu";
import { DonateModal, DonateNudge, SignatureModal } from "./ui/Modals";
import { NumbersModal } from "./ui/Numbers";
import { PageView } from "./ui/PageView";
import { SearchBar } from "./ui/Search";
import { Thumbs } from "./ui/Thumbs";
import { hasCamera, Props, TOOL_KEYS, Toolbar, type ToolAction } from "./ui/Tools";

const showDonate = !IS_APP && (Boolean(DONATE_URL) || import.meta.env.DEV);
// app-only parts (ads / subscription / settings, recent documents); the web build never loads them
const AppBar = IS_APP ? lazy(() => import("./app/AppBar")) : null;
const Library = IS_APP ? lazy(() => import("./app/Library")) : null;

function Brand() {
  return <span className="brand">{SITE.name}<span className="dot">.</span></span>;
}

/** An art-nouveau divider: a fine line, a lozenge, two whiplash curls. Drawn here, in the app's own hand. */
export function Flourish({ className = "" }: { className?: string }) {
  return (
    <svg className={`flourish ${className}`} viewBox="0 0 240 18" aria-hidden="true">
      <path d="M4 9h82c6 0 9-6 15-6s7 4 4 6c-3 2-8-1-6-4M236 9h-82c-6 0-9-6-15-6s-7 4-4 6c3 2 8-1 6-4" fill="none" stroke="currentColor" strokeWidth="1" strokeLinecap="round" />
      <path d="M120 2.5l6.5 6.5-6.5 6.5-6.5-6.5z" fill="none" stroke="currentColor" strokeWidth="1" />
      <circle cx="120" cy="9" r="1.6" fill="currentColor" />
    </svg>
  );
}

const isPdf = (f: File) => /pdf$/i.test(f.type) || /\.pdf$/i.test(f.name);
const isImage = (f: File) => /^image\/(png|jpe?g)$/i.test(f.type) || /\.(png|jpe?g)$/i.test(f.name);

/** Dropped files: a PDF opens; images alone become a new PDF (one page each). */
function openDropped(files: File[]) {
  const doc = files.find(isPdf);
  const images = files.filter(isImage);
  if (!doc && images.length) imagesToPdf(images);
  else if (doc ?? files[0]) openFile(doc ?? files[0]);
}

function Landing({ onPick, onPickImages, onScan }: { onPick: () => void; onPickImages: () => void; onScan: () => void }) {
  const [over, setOver] = useState(false);
  const busy = useStore((s) => s.busy);
  return (
    <main className="landing"
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); openDropped([...e.dataTransfer.files]); }}>
      {IS_APP ? (
        <header className="landing-top">
          <span className="brand-link"><Brand /></span>
          <span className="grow" />
          {AppBar && <Suspense fallback={null}><AppBar place="landing" /></Suspense>}
          <LangSwitch />
        </header>
      ) : <SiteBar />}
      <section className="hero">
        <p className="eyebrow">{t(IS_APP ? "app.eyebrow" : "landing.eyebrow")}</p>
        {IS_APP
          ? <h1>{t("landing.h1a")}<br /><em>{t("app.h1b")}</em></h1>
          : <><p className="web-kicker">{t("web.kicker")}</p><h1 className="web-h1">{t("web.h1a")}<br /><em>{t("web.h1b")}</em></h1><InkRule /><p className="web-lead">{t("web.lead")}</p></>}
        {IS_APP && <Flourish className="hero-flourish" />}
        <button className={`drop${over ? " over" : ""}${IS_APP ? "" : " web-drop"}`} onClick={onPick} disabled={Boolean(busy)}>
          {IS_APP ? <span className="drop-icon">{Icon.file}</span> : <FeedTable />}
          <span className="drop-title">{busy ?? t("landing.open")}</span>
          <span className="drop-sub">{t(IS_APP ? "app.openSub" : "landing.drop")}</span>
        </button>
        <p className="alt">
          {hasCamera && <><button className="link" onClick={onScan} disabled={Boolean(busy)}>{t("landing.scan")}</button><span className="alt-sep"> · </span></>}
          {!hasCamera && <>{t("landing.imagesLead")} </>}
          <button className="link" onClick={onPickImages} disabled={Boolean(busy)}>{t("landing.imagesAction")}</button>
        </p>
        {!IS_APP && <ToolRow />}
        {Library && <Suspense fallback={null}><Library /></Suspense>}
        {IS_APP && <ul className="features">
          <li><b>{t("landing.f1b")}</b> {t("landing.f1")}</li>
          <li><b>{t("landing.f2b")}</b> {t("app.f2")}</li>
          <li><b>{t("landing.f3b")}</b> {t("landing.f3")}</li>
        </ul>}
        <p className="privacy">{Icon.lock}<span>{t(IS_APP ? "app.privacy" : "landing.privacy")}</span></p>
        {!IS_APP && <section className="catch" aria-labelledby="catch-h">
          <h2 id="catch-h">{t("catch.h")} <em>{t("catch.sub")}</em></h2>
          <ul className="features">
            {(["1", "2", "3"] as const).map((n) => <li key={n}><b>{t(`catch.${n}b`)}</b> {t(`catch.${n}`)}</li>)}
          </ul>
        </section>}
        {showDonate && DONATE_URL && <section className="land-donate"><CoffeeCup /></section>}
      </section>
      <blockquote className="quote">
        <p>“{QUOTE.text}”</p>
        <footer>{QUOTE.author} <span>· {QUOTE.role}</span></footer>
      </blockquote>
      {!IS_APP && <footer className="site-foot">
        <p className="made">{t("foot.made")}</p>
        <p>{t("foot.line")}</p>
        <nav>
          {DONATE_URL && <a href={DONATE_URL} target="_blank" rel="noopener">{t("foot.support")}</a>}
          <a href={SITE.home}>{SITE.homeName}</a>
        </nav>
      </footer>}
    </main>
  );
}

/** What the photo editor's result is for. */
type PhotoFor = { kind: "place"; page: number; at: Pt } | { kind: "replace"; id: string } | { kind: "newPdf" } | { kind: "appendPage" };

export default function App() {
  useLang(); // the whole tree re-renders in the new language
  const name = useStore((s) => s.name);
  const pages = useStore((s) => s.pages);
  const zoom = useStore((s) => s.zoom);
  const canUndo = useStore((s) => s.at > 0);
  const canRedo = useStore((s) => s.at < s.history.length - 1);
  const busy = useStore((s) => s.busy);
  const toastText = useStore((s) => s.toast);
  const certSign = useStore((s) => s.certSign);
  const searching = useStore((s) => s.search !== null);
  const dialog = useStore((s) => s.dialog);
  const nudge = useStore((s) => s.nudge);
  const [donate, setDonate] = useState(false);
  const [pagesOpen, setPagesOpen] = useState(false);
  const [signFor, setSignFor] = useState<{ page: number; at: Pt } | null>(null);
  const [photo, setPhoto] = useState<{ file: File; for: PhotoFor } | null>(null);

  const openInput = useRef<HTMLInputElement>(null);
  const mergeInput = useRef<HTMLInputElement>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const cameraInput = useRef<HTMLInputElement>(null);
  const pagesInput = useRef<HTMLInputElement>(null);
  const photoFor = useRef<PhotoFor | null>(null);
  const main = useRef<HTMLDivElement>(null);

  useTouchGestures(main, Boolean(name));

  const fit = useCallback(() => {
    const w = main.current?.clientWidth ?? 900;
    const widest = Math.max(...get().pages.map((p) => p.width), 1);
    // pe lățime, dar nu peste 125%: pe un ecran lat, pagina întreagă ar ieși uriașă
    set({ zoom: Math.max(0.3, Math.min(1.25, (w - (w < 600 ? 24 : 64)) / widest)) });
  }, []);
  useEffect(() => { if (name) fit(); }, [name, fit]);

  const setZoom = (z: number) => set({ zoom: Math.max(0.25, Math.min(4, Math.round(z * 100) / 100)) });

  const goTo = (i: number) => main.current?.querySelector(`[data-page="${i}"]`)?.scrollIntoView({ behavior: "smooth", block: "start" });

  /** Imagine sau semnătură: centrată în punctul ales, cel mult 40% din lățimea paginii. */
  const place = (page: number, at: Pt, bytes: Uint8Array, mime: string, w: number, h: number) => {
    const info = get().pages[page];
    const k = Math.min(1, (info.width * 0.4) / w);
    const box = { x: at.x - (w * k) / 2, y: at.y - (h * k) / 2, w: w * k, h: h * k };
    const id = addOverlay(page, { kind: "image", box, bytes, mime });
    set({ tool: "select", selected: id });
  };

  const pickPhoto = (target: PhotoFor, camera: boolean) => {
    photoFor.current = target;
    (camera ? cameraInput : imageInput).current?.click();
  };

  const onPhotoFile = (f: File | undefined) => {
    const target = photoFor.current;
    if (!f || !target) return;
    if (!/^image\//.test(f.type) && !isImage(f)) { set({ toast: t("toast.notImage") }); return; }
    setPhoto({ file: f, for: target });
  };

  const onEdited = (r: Edited, target: PhotoFor) => {
    setPhoto(null);
    const file = () => new File([r.bytes as BlobPart], r.name, { type: r.mime });
    switch (target.kind) {
      case "place": place(target.page, target.at, r.bytes, r.mime, r.width * 0.75, r.height * 0.75); return;
      case "newPdf": imagesToPdf([file()]); return;
      case "appendPage": addImages([file()]); return;
      case "replace": {
        const o = get().overlays.find((x) => x.id === target.id);
        if (!o || o.kind !== "image") return;
        const box = { ...o.box, h: o.box.w * (r.height / r.width) };
        updateOverlay(o.id, { bytes: r.bytes, mime: r.mime, box } as Partial<Overlay>);
      }
    }
  };

  // scurtăturile de tastatură
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (!get().name) return;
      const t = e.target as HTMLElement;
      if (t.closest("input, textarea, select")) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "z") { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
      if (mod && e.key.toLowerCase() === "y") { e.preventDefault(); redo(); return; }
      if (mod && e.key.toLowerCase() === "s") { e.preventDefault(); download(); return; }
      if (mod && e.key.toLowerCase() === "f") { e.preventDefault(); set({ search: get().search ?? { query: "", hits: [], at: 0 } }); return; }
      if (mod && (e.key === "=" || e.key === "+")) { e.preventDefault(); setZoom(get().zoom * 1.15); return; }
      if (mod && e.key === "-") { e.preventDefault(); setZoom(get().zoom / 1.15); return; }
      if (mod) return;
      const sel = get().selected;
      if ((e.key === "Delete" || e.key === "Backspace") && sel) { e.preventDefault(); removeOverlay(sel); return; }
      if (e.key === "Escape") { set({ selected: null, editing: null, cell: null, tool: "select" }); return; }
      const tool = TOOL_KEYS[e.key.toLowerCase()];
      if (tool) set({ tool, selected: null, cell: null });
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);

  // Ctrl + rotița = zoom
  useEffect(() => {
    const el = main.current;
    if (!el) return;
    const w = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      setZoom(get().zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1));
    };
    el.addEventListener("wheel", w, { passive: false });
    return () => el.removeEventListener("wheel", w);
  }, [name]);

  const openSearch = () => set({ search: get().search ?? { query: "", hits: [], at: 0 } });
  const actions: ToolAction[] = [
    { id: "search", icon: Icon.search, label: t("search.label"), run: openSearch },
    { id: "numbers", icon: Icon.numbers, label: t("numbers.title"), run: () => set({ dialog: "numbers" }) },
    { id: "pages", icon: Icon.file, label: t("top.pages"), run: () => setPagesOpen(true) },
    ...(hasCamera ? [{ id: "scan", icon: Icon.scan, label: t("tools.scanPage"), run: () => pickPhoto({ kind: "appendPage" }, true) }] : []),
    { id: "images", icon: Icon.image, label: t("thumbs.images"), run: () => pagesInput.current?.click() },
    { id: "merge", icon: Icon.merge, label: t("thumbs.merge"), run: () => mergeInput.current?.click() },
  ];

  const inputs = (
    <>
      <input ref={openInput} type="file" accept="application/pdf,.pdf" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) openFile(f); e.target.value = ""; }} />
      <input ref={mergeInput} type="file" accept="application/pdf,.pdf" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) mergeFile(f); e.target.value = ""; }} />
      <input ref={imageInput} type="file" accept="image/png,image/jpeg" hidden onChange={(e) => { onPhotoFile(e.target.files?.[0]); e.target.value = ""; }} />
      {/* the camera: Android opens it straight away for capture inputs; elsewhere it is a normal picker */}
      <input ref={cameraInput} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { onPhotoFile(e.target.files?.[0]); e.target.value = ""; }} />
      {/* images that become whole pages: a new PDF from the start screen, appended pages in the editor */}
      <input ref={pagesInput} type="file" accept="image/png,image/jpeg" multiple hidden onChange={(e) => {
        const fs = [...(e.target.files ?? [])];
        if (fs.length) (get().name ? addImages(fs) : imagesToPdf(fs));
        e.target.value = "";
      }} />
    </>
  );
  const toast = toastText && <div className="toast" role="status">{toastText}</div>;
  const photoModal = photo && (
    <ImageEditModal file={photo.file} onClose={() => setPhoto(null)} onDone={(r) => onEdited(r, photo.for)}
      title={photo.for.kind === "newPdf" || photo.for.kind === "appendPage" ? t("photo.scanTitle") : undefined} />
  );

  if (!name) {
    return (
      <>
        {inputs}
        <Landing onPick={() => openInput.current?.click()} onPickImages={() => pagesInput.current?.click()} onScan={() => pickPhoto({ kind: "newPdf" }, true)} />
        {photoModal}
        {busy && <div className="busy"><Gear />{busy}</div>}
        {toast}
      </>
    );
  }

  return (
    <div className={`editor${pagesOpen ? " pages-open" : ""}`}
      onDragOver={(e) => e.dataTransfer.types.includes("Files") && e.preventDefault()}
      onDrop={(e) => {
        const fs = [...e.dataTransfer.files];
        if (!fs.length) return;
        e.preventDefault();
        const doc = fs.find(isPdf);
        if (doc) mergeFile(doc);
        else if (fs.some(isImage)) addImages(fs.filter(isImage));
      }}>
      {inputs}
      <header className="topbar">
        <button className="ghost brand-btn" title={t("top.openOther")} onClick={() => {
          if (get().history.length <= 1 || confirm(t("top.confirmOpen"))) {
            if (IS_APP) set({ name: null }); else openInput.current?.click();
          }
        }}><Brand /></button>
        <span className="doc-name" title={name}>{name}</span>
        {/* on narrow screens the thumbnails (page operations) are a panel opened from here */}
        <button className={`ghost pages-toggle${pagesOpen ? " on" : ""}`} onClick={() => setPagesOpen((v) => !v)} title={t("top.pages")}>{Icon.file}</button>
        <div className="top-group">
          <button className="ghost" onClick={undo} disabled={!canUndo} title={t("top.undo")}>{Icon.undo}</button>
          <button className="ghost" onClick={redo} disabled={!canRedo} title={t("top.redo")}>{Icon.redo}</button>
        </div>
        <div className="top-group zoom">
          <button className="ghost" onClick={() => setZoom(zoom / 1.15)} title={t("top.zoomOut")}>{Icon.minus}</button>
          <button className="ghost zoom-val" onClick={fit} title={t("top.fit")}>{Math.round(zoom * 100)}%</button>
          <button className="ghost" onClick={() => setZoom(zoom * 1.15)} title={t("top.zoomIn")}>{Icon.plus}</button>
        </div>
        <button className={`ghost search-toggle${searching ? " on" : ""}`} onClick={() => (searching ? set({ search: null }) : openSearch())} title={t("search.label")}>{Icon.search}</button>
        <span className="grow" />
        <LangSwitch />
        {showDonate && <button className="ghost donate" onClick={() => setDonate(true)}>{Icon.heart}<span>{t("top.support")}</span></button>}
        {AppBar && <Suspense fallback={null}><AppBar place="editor" /></Suspense>}
        <button className="primary save" onClick={download} disabled={Boolean(busy)}>{Icon.download}<span>{t(IS_APP ? "app.save" : "top.download")}</span></button>
      </header>
      {searching ? <SearchBar area={main} /> : <Props />}
      <div className="workspace">
        <Toolbar actions={actions} />
        <Thumbs onGo={(i) => { setPagesOpen(false); goTo(i); }} onMerge={() => mergeInput.current?.click()} onImages={() => pagesInput.current?.click()}
          onNumbers={() => set({ dialog: "numbers" })} />
        <div className="canvas-area" ref={main} onPointerDown={(e) => { if (e.target === e.currentTarget) set({ selected: null, cell: null }); }}>
          {pages.map((info, i) => (
            <PageView key={i} index={i} info={info}
              onPlaceImage={(page, at) => pickPhoto({ kind: "place", page, at }, false)}
              onCamera={(page, at) => pickPhoto({ kind: "place", page, at }, true)}
              onEditImage={(id) => {
                const o = get().overlays.find((x) => x.id === id);
                if (o?.kind === "image") setPhoto({ file: new File([o.bytes as BlobPart], o.mime === "image/png" ? "image.png" : "image.jpg", { type: o.mime }), for: { kind: "replace", id } });
              }}
              onSignature={(page, at) => setSignFor({ page, at })} />
          ))}
        </div>
      </div>
      {busy && <div className="busy"><Gear />{busy}</div>}
      {toast}
      <ObjectMenu />
      <PageMenu camera={hasCamera} onImage={(page, at) => pickPhoto({ kind: "place", page, at }, false)}
        onCamera={(page, at) => pickPhoto({ kind: "place", page, at }, true)} onSignature={(page, at) => setSignFor({ page, at })} />
      {certSign && <CertModal place={certSign === "invisible" ? null : certSign} onClose={() => set({ certSign: null })} />}
      {donate && <DonateModal onClose={() => setDonate(false)} />}
      {nudge && !IS_APP && <DonateNudge onClose={() => set({ nudge: false })} />}
      {dialog === "numbers" && <NumbersModal onClose={() => set({ dialog: null })} />}
      {photoModal}
      {signFor && (
        <SignatureModal onClose={() => setSignFor(null)} onDone={(png, w, h) => {
          place(signFor.page, signFor.at, png, "image/png", w * 0.75, h * 0.75);
          setSignFor(null);
        }} />
      )}
    </div>
  );
}

/** The busy indicator: a small brass gear turning (only visible while something takes a moment). */
function Gear() {
  return (
    <svg className="gear" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
      <path fill="currentColor" d="M10.6 2h2.8l.5 2.4a8 8 0 0 1 1.9.8l2-1.4 2 2-1.4 2a8 8 0 0 1 .8 1.9l2.4.5v2.8l-2.4.5a8 8 0 0 1-.8 1.9l1.4 2-2 2-2-1.4a8 8 0 0 1-1.9.8l-.5 2.4h-2.8l-.5-2.4a8 8 0 0 1-1.9-.8l-2 1.4-2-2 1.4-2a8 8 0 0 1-.8-1.9L2 13.4v-2.8l2.4-.5a8 8 0 0 1 .8-1.9l-1.4-2 2-2 2 1.4a8 8 0 0 1 1.9-.8zM12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z" />
    </svg>
  );
}
