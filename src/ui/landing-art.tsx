/**
 * The drawings of the website's start screen, engraved like the hub's catalogue plate: the feed table of the document
 * press (the drop area), an ink rule, the tools as small engraved icons and the workshop's coffee cup. Animated with
 * CSS only (plansa.css, `.pl-*`); nothing runs while the editor is open, and reduced motion stops it all.
 */
import { DONATE_URL } from "../config";
import { t } from "../i18n";
import { Icon } from "./icons";

/** The ornamental rule under the plate's title. */
export function InkRule() {
  return (
    <svg className="pl-rule" viewBox="0 0 300 14" aria-hidden="true">
      <path d="M0 7h120M180 7h120M130 7c6-6 14-6 20 0s14 6 20 0" fill="none" stroke="currentColor" strokeWidth="1" />
      <circle cx="150" cy="7" r="2" fill="currentColor" />
    </svg>
  );
}

/**
 * The press's feed table, seen as on the plate: a sheet lies on the table in front of the rollers. It moves towards
 * them on hover and runs between them while a file is dragged over the drop area.
 */
export function FeedTable() {
  return (
    <svg className="pl-feed" viewBox="0 0 320 150" aria-hidden="true">
      <defs>
        <pattern id="pl-hatch-h" width="6" height="4" patternUnits="userSpaceOnUse"><path d="M0 2h6" className="pl-hatch" strokeWidth=".6" /></pattern>
        <pattern id="pl-hatch" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M0 0v5" className="pl-hatch" strokeWidth=".7" /></pattern>
      </defs>
      <path d="M14 146 L220 146 L300 104 L94 104 Z" fill="url(#pl-hatch)" opacity=".5" />
      <g className="pl-ink">
        <path className="pl-leg" d="M22 117h9l-1.5 7 3 4-2 18h-7l-2-18 3-4z" /><path className="pl-leg" d="M198 117h9l-1.5 7 3 4-2 18h-7l-2-18 3-4z" />
        <path className="pl-leg" d="M282 66h7l-1 6 2 4-1.5 28h-5l-1.5-28 2-4z" opacity=".85" />
        <path className="pl-wood" d="M10 110h200l90-54H100z" /><path d="M10 110h200l90-54H100z" fill="url(#pl-hatch-h)" stroke="none" />
        <path className="pl-wood-2" d="M10 110h200v8H10z" />
      </g>
      <g className="pl-sheet">
        <g transform="matrix(1 0 -.8667 .52 132 62)">
          <rect className="pl-page" width="96" height="72" />
          <g className="pl-text" strokeWidth="1.6"><path d="M10 12h52M10 22h74M10 30h64M10 38h70" /></g>
          <rect className="pl-bar" x="10" y="44" width="54" height="5" />
          <path className="pl-sig" d="M14 62c4-7 6-13 9-9s-4 10 1 8 5-8 8-5-1 6 3 4 6-5 10-4" fill="none" strokeWidth="1.6" strokeLinecap="round" />
          <circle className="pl-seal" cx="82" cy="60" r="7" />
        </g>
      </g>
      <g className="pl-rollers pl-ink">
        <path className="pl-roller" d="M188 112 L278 58 L290 65 L200 119 Z" />
        <path className="pl-roller-top" d="M186 101 L276 47 L288 54 L198 108 Z" />
        <g className="pl-roller-lines"><path d="M196 104l90-54M193 112l90-54" /></g>
        <circle className="pl-brass" cx="283" cy="51" r="6" /><circle className="pl-brass" cx="285" cy="62" r="6" />
      </g>
    </svg>
  );
}

const offline = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M2.5 9a14 14 0 0 1 19 0M5.5 12.5a9.5 9.5 0 0 1 13 0M8.6 15.8a5 5 0 0 1 6.8 0" /><circle cx="12" cy="19" r="1" fill="currentColor" /><path d="M4 4l16 16" />
  </svg>
);

const TOOLS = [
  ["landing.tool.edit", Icon.edittext],
  ["landing.tool.redact", Icon.eraser],
  ["landing.tool.sign", Icon.signature],
  ["landing.tool.rotate", Icon.rotate],
  ["landing.tool.extract", Icon.file],
  ["landing.tool.images", Icon.image],
  ["landing.tool.offline", offline],
] as const;

/** What the editor does, as a row of small engraved icons. */
export function ToolRow() {
  return (
    <ul className="tool-row" aria-label={t("landing.toolsLabel")}>
      {TOOLS.map(([key, icon], i) => (
        <li key={key} style={{ animationDelay: `${0.3 + i * 0.05}s` }}><span className="tool-row-icon">{icon}</span><span>{t(key)}</span></li>
      ))}
    </ul>
  );
}

/** The donation box as the plate's coffee cup: a coffee for the workshop, on Liberapay. */
export function CoffeeCup() {
  return (
    <a className="pl-coffee" href={DONATE_URL} target="_blank" rel="noopener">
      <svg viewBox="0 0 200 170" aria-hidden="true">
        <defs>
          <pattern id="pl-hatch-c" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M0 0v5" className="pl-hatch" strokeWidth=".7" /></pattern>
          <pattern id="pl-hatch-d" width="3.2" height="3.2" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M0 0v3.2" className="pl-hatch" strokeWidth=".8" /></pattern>
        </defs>
        <g className="pl-steam" fill="none" strokeWidth="1.1"><path d="M86 68c-8-10 8-16 0-28" /><path d="M102 70c-8-12 8-18 0-32" /><path d="M118 68c-8-10 8-16 0-28" /></g>
        <g className="pl-ink">
          <ellipse className="pl-saucer" cx="100" cy="112" rx="86" ry="44" />
          <ellipse cx="100" cy="112" rx="86" ry="44" fill="url(#pl-hatch-c)" opacity=".5" stroke="none" />
          <ellipse cx="100" cy="108" rx="64" ry="31" fill="none" strokeWidth=".8" opacity=".6" />
          <path d="M150 94c26-6 32 22 4 26" fill="none" strokeWidth="7" /><path className="pl-cup-in" d="M150 94c26-6 32 22 4 26" fill="none" strokeWidth="4" stroke="currentColor" />
          <ellipse className="pl-cup" cx="100" cy="98" rx="52" ry="26" />
          <ellipse className="pl-coffee-in" cx="100" cy="97" rx="43" ry="20" strokeWidth="1" />
          <ellipse cx="100" cy="97" rx="43" ry="20" fill="url(#pl-hatch-d)" stroke="none" />
        </g>
      </svg>
      <span className="pl-coffee-body">{t("donate.body")}</span>
      <span className="pl-coffee-go">{t("donate.button")}</span>
    </a>
  );
}
