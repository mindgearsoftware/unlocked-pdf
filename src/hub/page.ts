/**
 * The hub's markup in one language, as a string with no DOM and no styles: the build writes it into each language's
 * HTML file (so every page is served already translated), and the page script uses it only when the HTML is empty
 * (in development). The page is one engraved plate, a catalogue of 1890: the document press on the workbench, with
 * the invoice, the notebook, the screwdriver and the coffee lying next to it.
 */
import { DONATE_URL, HUB_LANGS, SITE, TAGLINE, TOOLS, type HubLang } from "../config";
import { gearsSvg, grainPath, pose } from "./press";
import { ht, type WebKey } from "./texts";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");

/** The address of a language's hub page, relative to the domain (base = "/unlocked/"). */
export const hubPath = (base: string, lang: HubLang) => base + (HUB_LANGS.find((l) => l.id === lang)?.path ?? "");

const NOTES: { id: "a" | "b" | "c" | "d" | "e" | "f" | "g"; left: number; top: number; side: "l" | "r" }[] = [
  { id: "a", left: 82.3, top: 17, side: "r" },
  { id: "b", left: 0.4, top: 44, side: "l" },
  { id: "c", left: 82.3, top: 35, side: "r" },
  { id: "d", left: 0.4, top: 21, side: "l" },
  { id: "e", left: 82.3, top: 55, side: "r" },
  { id: "f", left: 82.3, top: 75, side: "r" },
  { id: "g", left: 0.4, top: 70, side: "l" },
];

/** Quotation marks as each language prints them. */
const QUOTES: Record<HubLang, [string, string]> = {
  en: ["“", "”"], ro: ["„", "”"], bg: ["„", "“"], cs: ["„", "“"], sk: ["„", "“"], pl: ["„", "”"],
  hu: ["„", "”"], hr: ["„", "”"], sl: ["„", "“"], sr: ["„", "“"], uk: ["«", "»"],
};

/** The rubber stamp's word, squeezed to fit the stamp when it is longer than PAID. */
function stamp(word: string) {
  const n = [...word].length;
  const size = n <= 4 ? 40 : n <= 7 ? 32 : 27;
  const fit = n <= 4 ? "" : ` textLength="${Math.min(176, n * size * 0.78).toFixed(0)}" lengthAdjust="spacingAndGlyphs"`;
  return `<text x="100" y="${n <= 4 ? 54 : 51}" text-anchor="middle" fill="#a8352b" stroke="none" class="sc" font-size="${size}" letter-spacing="${n <= 4 ? 7 : 3}"${fit}>${esc(word)}</text>`;
}

export function hubPage(lang: HubLang, base: string, showDonate: boolean): string {
  const tx = (k: WebKey) => esc(ht(lang, k));
  const cur = HUB_LANGS.find((l) => l.id === lang) ?? HUB_LANGS[0];
  // each tool has a page per language, under the language's folder (/unlocked/hu/pdf/)
  const editor = hubPath(base, lang) + TOOLS[0].path;
  // the page's own language first, then Romanian and English, then the rest in the list's order
  const order = [...HUB_LANGS].sort((a, b) => rank(a.id) - rank(b.id));
  function rank(id: HubLang) { return id === lang ? 0 : id === "ro" ? 1 : id === "en" ? 2 : 3; }
  const rest = pose(0);
  const amount = tx("hub.amount");
  const row = (label: string, cls = "") => `<div class="row${cls}"><span>${label}</span><span class="dots"></span><span>${amount}</span></div>`;
  return `
  <header class="mg-bar">
    <span class="mg-brand">
      <a class="mg-logo" href="${SITE.home}" aria-label="MindGear"><img src="${base}brand/mindgear-emblema.webp" alt="" class="mg-emblem" width="176" height="178"><img src="${base}brand/mindgear-cuvant.webp" alt="MindGear" class="mg-word" width="460" height="73"></a>
      <span class="mg-sep" aria-hidden="true"></span>
      <a class="mg-section" href="${hubPath(base, lang)}">Unlocked</a>
    </span>
    <details class="mg-langs">
      <summary aria-label="${esc(cur.name)}"><span class="mg-flag" data-flag="${cur.id}">${cur.label}</span></summary>
      <ul>${order.map((l) => `<li><a href="${base}${l.path}" hreflang="${l.id}" lang="${l.id}" data-lang="${l.id}"${l.id === lang ? ' aria-current="page"' : ""}><span class="mg-flag" data-flag="${l.id}">${esc(l.name)}</span></a></li>`).join("")}</ul>
    </details>
  </header>

  <svg width="0" height="0" style="position:absolute" aria-hidden="true">
    <defs>
      <pattern id="hatch" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M0 0v5" stroke="#34251a" stroke-width=".7" opacity=".55"/></pattern>
      <pattern id="hatch-d" width="3.2" height="3.2" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M0 0v3.2" stroke="#34251a" stroke-width=".8" opacity=".7"/></pattern>
      <pattern id="hatch-h" width="6" height="4" patternUnits="userSpaceOnUse"><path d="M0 2h6" stroke="#34251a" stroke-width=".6" opacity=".4"/></pattern>
      <filter id="rubber" x="-10%" y="-10%" width="120%" height="120%">
        <feTurbulence type="fractalNoise" baseFrequency=".05" numOctaves="2" seed="3" result="w"/>
        <feDisplacementMap in="SourceGraphic" in2="w" scale="3" result="d"/>
        <feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" seed="11" result="g"/>
        <feColorMatrix in="g" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -2.4 1.75" result="holes"/>
        <feComposite in="d" in2="holes" operator="in"/>
      </filter>
    </defs>
  </svg>

  <main class="plate">
    <div class="bench">
      <div class="scene">
        <svg class="wood" viewBox="0 0 1360 1070" preserveAspectRatio="none" aria-hidden="true">
          <rect x="18" y="196" width="1324" height="854" rx="6" fill="#d9bd8e" stroke="#34251a" stroke-width="1.6"/>
          <path d="${grainPath()}" fill="none" stroke="#5b3f22" stroke-width=".8" opacity=".42"/>
          <g stroke="#34251a" stroke-width="1.3"><path d="M18 548h1324M18 828h1324"/></g>
          <g fill="#34251a" opacity=".75"><circle cx="40" cy="568" r="3"/><circle cx="1320" cy="568" r="3"/><circle cx="40" cy="848" r="3"/><circle cx="1320" cy="848" r="3"/></g>
        </svg>
        <div class="frame"></div>
        <span class="plateno" aria-hidden="true">${tx("hub.plate")}</span>
        <span class="plateno r" aria-hidden="true">${esc(SITE.name)}</span>

        <header class="title">
          <h1>${esc(SITE.name)}</h1>
          <p class="sub">${esc(TAGLINE[lang])}</p>
          <svg class="rule" viewBox="0 0 300 14" aria-hidden="true"><path d="M0 7h120M180 7h120M130 7c6-6 14-6 20 0s14 6 20 0" fill="none" stroke="#34251a" stroke-width="1"/><circle cx="150" cy="7" r="2" fill="#34251a"/></svg>
          <p class="lead">${tx("hub.lead")}</p>
        </header>

        <figure class="press">
          <svg class="presssvg" viewBox="0 0 1300 660" role="group" aria-labelledby="press-cap">
            <g class="leader" fill="none" stroke="#34251a" stroke-width=".9">
              <path d="M232 168 L330 318"/><path d="M232 318 L452 337"/><path d="M232 488 L496 556"/>
              <path d="M1066 140 L742 288"/><path d="M1066 256 L892 284"/><path d="M1066 386 L1002 336"/><path d="M1066 516 L648 426"/>
              <g fill="#34251a" stroke="none"><circle cx="330" cy="318" r="2.6"/><circle cx="452" cy="337" r="2.6"/><circle cx="496" cy="556" r="2.6"/><circle cx="742" cy="288" r="2.6"/><circle cx="892" cy="284" r="2.6"/><circle cx="1002" cy="336" r="2.6"/><circle cx="648" cy="426" r="2.6"/></g>
            </g>

            <a class="go" href="${editor}" aria-label="${tx("hub.open")}">
              <g transform="translate(-40 10)">
                <rect x="260" y="80" width="840" height="500" fill="transparent"/>
                <ellipse class="ring" cx="680" cy="340" rx="440" ry="270"/>
                <path d="M300 556 L1090 556 L1200 500 L420 500 Z" fill="url(#hatch)" opacity=".8"/>
                <g transform="translate(130 -78)">
                  <path d="M560 540V300c0-80 40-110 90-110s90 30 90 110v240z" fill="#c49a52" stroke="#34251a" stroke-width="1.6"/>
                  <path d="M560 540V300c0-80 40-110 90-110s90 30 90 110v240z" fill="url(#hatch-d)"/>
                  <rect x="530" y="532" width="240" height="18" fill="#a77f3d" stroke="#34251a" stroke-width="1.4"/>
                </g>
                <g stroke="#34251a" stroke-width="1.3">
                  <path d="M645.9 207.8L775.9 129.8 784.1 144.2 654.1 222.2z" fill="#9e9a90"/>
                  <path d="M575.9 492.8L705.9 414.8 714.1 429.2 584.1 507.2z" fill="#9e9a90"/>
                  <path d="M715.9 492.8L845.9 414.8 854.1 429.2 724.1 507.2z" fill="#9e9a90"/>
                  <g fill="#c49a52"><circle cx="780" cy="137" r="8"/><circle cx="850" cy="422" r="8"/><circle cx="710" cy="422" r="8"/></g>
                </g>
                <g stroke="#34251a" stroke-width="1.4" fill="#b07c47">
                  <path d="M306 380h12l-2 26 4 8-3 140h-10l-3-140 4-8z"/><path d="M1066 380h12l-2 26 4 8-3 140h-10l-3-140 4-8z"/>
                  <path d="M436 302h10l-2 24 3 6-3 112h-8l-2-112 3-6z" opacity=".85"/><path d="M1196 302h10l-2 24 3 6-3 112h-8l-2-112 3-6z" opacity=".85"/>
                </g>
                <g stroke="#34251a" stroke-width="1.4">
                  <path d="M300 362h262l130-78H430z" fill="#c99a62"/><path d="M300 362h262v12H300z" fill="#a8763f"/>
                  <path d="M300 362h262l130-78H430z" fill="url(#hatch-h)" stroke="none"/>
                  <path d="M738 362h344l130-78H868z" fill="#c99a62"/><path d="M738 362h344v12H738z" fill="#a8763f"/>
                  <path d="M738 362h344l130-78H868z" fill="url(#hatch-h)" stroke="none"/>
                </g>
                <g stroke="#34251a" stroke-width="1">
                  <path d="M318 356h108l92-55H410z" fill="#f3ead4"/><path d="M318 353h108l92-55H410z" fill="#f8f1de"/>
                  <path d="M330 340l96 6 84-58-96-4z" fill="#fbf6e8"/>
                  <g stroke-width=".7" opacity=".6"><path d="M352 334l60 4M366 324l60 4M380 314l44 3"/></g>
                </g>
                <g stroke="#34251a" stroke-width="1">
                  <path d="M952 360h112l96-58H1048z" fill="#f3ead4"/><path d="M952 356h112l96-58H1048z" fill="#f8f1de"/><path d="M952 352h112l96-58H1048z" fill="#fbf6e8"/>
                  <path d="M986 352h40l6-12h-52z" fill="#2c2a28"/><path d="M986 352h40v5h-40z" fill="#4a4744"/><path d="M984 340c-2-14 4-22 12-22h18c8 0 14 8 12 22" fill="none" stroke="#5f6366" stroke-width="2.4"/><path d="M984 340c-2-14 4-22 12-22h18c8 0 14 8 12 22" fill="none" stroke="#b6b0a4" stroke-width="1"/>
                </g>
                <g stroke="#34251a" stroke-width="1.3">
                  <path d="M661.3 402.9L791.3 324.9 768.7 287.1 638.7 365.1z" fill="#8f8a80"/><circle cx="780" cy="306" r="22" fill="#a39d92"/>
                  <path d="M661.3 402.9L791.3 324.9 768.7 287.1 638.7 365.1z" fill="url(#hatch-d)" stroke="none" opacity=".7"/>
                </g>
                <g class="sheet" transform="${rest.sheet}"><g transform="matrix(1 0 -.8667 .52 544 297.6)">
                  <rect width="210" height="120" fill="#fffaf0" stroke="#34251a" stroke-width="1.4"/>
                  <g stroke="#34251a" stroke-width="1.6" opacity=".7"><path d="M18 18h110M18 34h170M18 46h150M18 58h164M18 82h140"/></g>
                  <rect x="18" y="66" width="120" height="8" fill="#151010"/>
                  <path d="M24 104c6-10 10-20 14-14s-6 16 2 12 8-12 12-8-2 10 4 7 10-8 16-6" fill="none" stroke="#24305e" stroke-width="2.2" stroke-linecap="round"/>
                  <circle cx="176" cy="100" r="11" fill="#a8352b" opacity=".85"/><circle cx="176" cy="100" r="7" fill="none" stroke="#f3d7c8" stroke-width="1"/>
                </g></g>
                <g stroke="#34251a" stroke-width="1.3">
                  <path d="M661.3 354.9L791.3 276.9 768.7 239.1 638.7 317.1z" fill="#a39d92"/><circle cx="780" cy="258" r="22" fill="#b6b0a4"/>
                  <path d="M661.3 354.9L791.3 276.9 768.7 239.1 638.7 317.1z" fill="url(#hatch-h)" stroke="none"/>
                </g>
                <g stroke="#34251a" stroke-width="1.3">
                  <path d="M495.1 351.7L599.1 289.3 589.9 273.9 485.9 336.3z" fill="#1d1712"/><circle cx="594.5" cy="281.6" r="9" fill="#c49a52"/><circle cx="490.5" cy="344" r="9" fill="#c49a52"/><circle cx="490.5" cy="344" r="2.5" fill="#34251a"/>
                  <path d="M490.5 344l-6 16M594.5 281.6l-4 14" stroke-width="2.6"/>
                </g>
                <g stroke="#34251a" stroke-width="1.4">
                  <path d="M800 140l130 90" stroke-width="7" stroke="#34251a"/><path d="M800 140l130 90" stroke-width="4.5" stroke="#c49a52"/>
                  <circle cx="800" cy="140" r="9" fill="#c49a52"/><circle cx="800" cy="140" r="3" fill="#34251a"/>
                  <path d="M924 230h12v30h-12z" fill="#b6b0a4"/><ellipse cx="930" cy="264" rx="16" ry="7" fill="#a8352b"/><ellipse cx="930" cy="262" rx="16" ry="7" fill="#c24a3c"/>
                </g>
                <path d="M560 540V300c0-80 40-110 90-110s90 30 90 110v240z" fill="#d8b267" stroke="#34251a" stroke-width="1.8"/>
                <path d="M712 540V310c0-50-14-80-36-96 26 6 46 34 46 86v240z" fill="url(#hatch)"/>
                <path d="M576 528V302c0-66 32-96 74-96s74 30 74 96v226z" fill="none" stroke="#34251a" stroke-width=".9" opacity=".7"/>
                <rect x="530" y="532" width="240" height="20" fill="#b98f45" stroke="#34251a" stroke-width="1.6"/>
                <rect x="530" y="532" width="240" height="20" fill="url(#hatch-h)"/>
                <g fill="#34251a"><circle cx="548" cy="542" r="3.2"/><circle cx="752" cy="542" r="3.2"/></g>
                <text x="650" y="508" text-anchor="middle" class="sc" font-size="13" letter-spacing="2" fill="#34251a">${tx("hub.pressNo")}</text>
                <g class="gears" stroke="#34251a" stroke-width="1.3">${gearsSvg()}</g>
                <g class="letters" font-style="italic" font-size="19" fill="#34251a">
                  <text x="356" y="300">D</text><text x="470" y="372">B</text><text x="512" y="578">G</text>
                  <text x="796" y="274">A</text><text x="946" y="286">C</text><text x="1050" y="320">E</text><text x="704" y="440">F</text>
                </g>
              </g>
            </a>
          </svg>
          <div class="notes">
            ${[...NOTES].sort((a, b) => a.id.localeCompare(b.id)).map((n) => `<p class="note${n.side === "l" ? " l" : ""}" style="left:${n.left}%;top:${n.top}%"><b>${n.id.toUpperCase()}.</b> <i>${tx(`hub.${n.id}.name` as WebKey)}</i> ${tx(`hub.${n.id}.text` as WebKey)}</p>`).join("\n            ")}
          </div>
          <p class="caption" id="press-cap"><span class="no">${tx("hub.capNo")}</span><br>${tx("hub.cap").replace("{pdf}", "<i>(PDF Unlocked)</i>")}</p>
        </figure>

        <section class="invoice" aria-label="${tx("hub.priceH")}">
          <h2>${tx("hub.invoice")}</h2>
          <div class="meta"><span>${tx("hub.invNo")}</span><span>${tx("hub.invTo")}</span></div>
          ${row("Basic")}
          ${row("Pro")}
          ${row("Enterprise*")}
          ${row(tx("hub.total"), " tot")}
          <p class="fine">${tx("hub.allPlans")}<br>* ${tx("hub.punch")}</p>
          <svg class="paid" viewBox="0 0 200 80" role="img" aria-label="${tx("hub.paid")}"><g filter="url(#rubber)" fill="none" stroke="#a8352b"><rect x="5" y="5" width="190" height="70" rx="8" stroke-width="5"/>${stamp(ht(lang, "hub.paid"))}</g></svg>
        </section>

        <figure class="notebook">
          <blockquote>${QUOTES[lang][0]}${tx("hub.why1")}${QUOTES[lang][1]}</blockquote>
          <figcaption><cite>Cosmin C.</cite></figcaption>
        </figure>

        <figure class="driver">
          <svg viewBox="0 0 260 120" aria-hidden="true">
            <g transform="rotate(-14 130 60)">
              <path d="M30 70h96l6 -4v-8l-6 -4H30c-10 0-16 6-16 8s6 8 16 8z" fill="#a8763f" stroke="#34251a" stroke-width="1.4"/>
              <path d="M24 60h100M30 66h94M30 54h94" stroke="#34251a" stroke-width=".7" opacity=".55"/>
              <path d="M126 52h16v16h-16z" fill="#c49a52" stroke="#34251a" stroke-width="1.3"/>
              <path d="M142 57h86l12 2v2l-12 2h-86z" fill="#b6b0a4" stroke="#34251a" stroke-width="1.2"/>
              <path d="M142 62h86" stroke="#34251a" stroke-width=".6" opacity=".6"/>
            </g>
            <path d="M22 72c8 20 30 34 60 38" fill="none" stroke="#7b5a33" stroke-width="2" stroke-dasharray="5 2"/>
          </svg>
          <div class="tag${[...ht(lang, "hub.free")].length > 8 ? " long" : ""}"><s>${tx("hub.oldPrice")}</s><strong>${tx("hub.free")}</strong></div>
        </figure>
${showDonate && DONATE_URL ? `
        <a class="coffee" href="${esc(DONATE_URL)}" target="_blank" rel="noopener">
          <svg viewBox="0 0 200 170" aria-hidden="true">
            <g class="steam" fill="none" stroke="#34251a" stroke-width="1.1" opacity=".55"><path d="M86 68c-8-10 8-16 0-28"/><path d="M102 70c-8-12 8-18 0-32"/><path d="M118 68c-8-10 8-16 0-28"/></g>
            <ellipse cx="100" cy="112" rx="86" ry="44" fill="#efe4cb" stroke="#34251a" stroke-width="1.4"/>
            <ellipse cx="100" cy="112" rx="86" ry="44" fill="url(#hatch)" opacity=".5"/>
            <ellipse cx="100" cy="108" rx="64" ry="31" fill="none" stroke="#34251a" stroke-width=".8" opacity=".6"/>
            <path d="M150 94c26-6 32 22 4 26" fill="none" stroke="#34251a" stroke-width="7"/><path d="M150 94c26-6 32 22 4 26" fill="none" stroke="#f6eed9" stroke-width="4"/>
            <ellipse cx="100" cy="98" rx="52" ry="26" fill="#f6eed9" stroke="#34251a" stroke-width="1.6"/>
            <ellipse cx="100" cy="97" rx="43" ry="20" fill="#5a3b22" stroke="#34251a" stroke-width="1"/>
            <ellipse cx="100" cy="97" rx="43" ry="20" fill="url(#hatch-d)"/>
            <path d="M80 90c8-4 22-5 32-2" fill="none" stroke="#c8a77d" stroke-width="2" opacity=".7"/>
          </svg>
          <span><span class="figno">${tx("hub.coffee")}</span><i>${tx("hub.donateBtn")}</i></span>
        </a>` : ""}
      </div>
    </div>
    <div class="colophon"><span>© ${esc(SITE.homeName)}</span><span>${tx("hub.footLine")}</span></div>
  </main>`;
}
