/**
 * The hub at the site root. Each language is its own page, written translated by the build (see hubPage); this
 * script adds the behaviour: the press (a hover nudges the sheet, a click runs it through and opens the editor),
 * the language list and offline support. Only the development page arrives empty and renders itself, so the
 * dictionaries stay out of the hub's script.
 */
import "@fontsource/im-fell-english/400.css";
import "@fontsource/im-fell-english/400-italic.css";
import "@fontsource/im-fell-english-sc/400.css";
import "@fontsource/kalam/400.css";
import "@fontsource/old-standard-tt/400.css";
import "@fontsource/old-standard-tt/400-italic.css";
import "@fontsource-variable/caveat/index.css";
import { HUB_LANGS, type HubLang } from "../config";
import { registerOffline } from "../site";
import { pose, type GearId } from "./press";
import "./hub.css";

const page = document.documentElement.lang;
const lang: HubLang = HUB_LANGS.find((l) => l.id === page)?.id ?? "en";
const root = document.getElementById("hub")!;

function press() {
  const go = root.querySelector<SVGAElement>(".go");
  const svg = root.querySelector<SVGSVGElement>(".presssvg");
  if (!go || !svg) return;
  const rots = (["D", "P", "B", "C"] as GearId[]).map((id) => [id, root.querySelector(`#g${id} .rot`)!] as const);
  const handle = root.querySelector(".handle")!, knob = root.querySelector(".knob")!, sheet = root.querySelector(".sheet")!;
  const draw = (deg: number) => {
    const p = pose(deg);
    for (const [id, el] of rots) el.setAttribute("transform", p.rot[id]);
    handle.setAttribute("d", p.handle);
    knob.setAttribute("cx", p.knob[0]);
    knob.setAttribute("cy", p.knob[1]);
    sheet.setAttribute("transform", p.sheet);
  };

  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let cur = 0, anim = 0, busy = false;
  const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
  function turnTo(to: number, ms: number, done?: () => void) {
    if (still) { done?.(); return; }
    cancelAnimationFrame(anim);
    const from = cur, t0 = performance.now();
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / ms);
      cur = from + (to - from) * ease(k);
      draw(cur);
      if (k < 1) anim = requestAnimationFrame(step); else done?.();
    };
    step(t0);
  }
  const nudge = () => { if (!busy) turnTo(28, 500); };
  const back = () => { if (!busy) turnTo(0, 500); };
  go.addEventListener("mouseenter", nudge); go.addEventListener("focus", nudge);
  go.addEventListener("mouseleave", back); go.addEventListener("blur", back);
  go.addEventListener("click", (e) => {
    if (still || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    busy = true;
    turnTo(380, 1400, () => { location.href = go.getAttribute("href")!; });
  });
  // coming back to the page from the editor, the press is at rest again
  window.addEventListener("pageshow", (e) => { if (e.persisted) { busy = false; cancelAnimationFrame(anim); cur = 0; draw(0); } });

  // on a phone the press is drawn without the margins that hold the notes
  const mq = matchMedia("(max-width: 760px)");
  const fit = () => svg.setAttribute("viewBox", mq.matches ? "250 90 960 520" : "0 0 1300 660");
  mq.addEventListener("change", fit);
  fit();
}

if (import.meta.env.DEV && !root.firstElementChild) {
  void import("./page").then(({ hubPage }) => { root.innerHTML = hubPage(lang, import.meta.env.BASE_URL, true); press(); });
} else press();

registerOffline();
// a click outside the language list closes it, as on the main site
document.addEventListener("pointerdown", (e) => {
  const d = root.querySelector<HTMLDetailsElement>(".mg-langs");
  if (d && !d.contains(e.target as Node)) d.removeAttribute("open");
});
