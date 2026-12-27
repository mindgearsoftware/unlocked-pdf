/**
 * The phone's Back button (MainActivity sends it to the page's history): it closes what is open on top (a dialog, a
 * sheet, a menu, the search bar, an editor), then leaves the document for the start screen (asking first if there are
 * unsaved changes), and only then leaves the app.
 */
import { t } from "../i18n";
import { get, set, subscribe } from "../store";

let pushed = false;
let ignore = false;

function push() {
  if (pushed) return;
  history.pushState({ editor: true }, "");
  pushed = true;
}

/** Something on top that Back should close first. Dialogs close like a tap on their backdrop. */
function closeTop(): boolean {
  const back = [...document.querySelectorAll<HTMLElement>(".modal-back, .sheet-back, .menu-back")].pop();
  if (back) { back.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })); return true; }
  const s = get();
  if (s.search || s.menu || s.pageMenu || s.dialog || s.editing || s.cell || s.certSign) {
    (document.activeElement as HTMLElement | null)?.blur?.();
    set({ search: null, menu: null, pageMenu: null, dialog: null, editing: null, cell: null, certSign: null });
    return true;
  }
  return false;
}

export function handleBack() {
  subscribe(() => {
    const open = Boolean(get().name);
    if (open) push();
    else if (pushed) { pushed = false; ignore = true; history.back(); }
  });
  window.addEventListener("popstate", () => {
    if (ignore) { ignore = false; return; }
    pushed = false;
    if (closeTop()) { if (get().name) push(); return; }
    const s = get();
    if (!s.name) return;
    if (s.history.length > 1 && !confirm(t("top.confirmLeave"))) { push(); return; }
    set({ name: null });
  });
}
