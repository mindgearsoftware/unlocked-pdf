/** Android-only start-up: saving, incoming files, recent documents, subscription check, then (maybe) ads. */
import { openFile, setSaver } from "../actions";
import { onEditor } from "../events";
import { t } from "../i18n";
import { get, toast } from "../store";
import { naturalBreak, startAds, stopAds, watchForeground } from "./ads";
import { handleBack } from "./back";
import { isSubscribed, useFakeBilling } from "./billing";
import { Files, readIncoming, saveToDownloads, type Incoming } from "./native";
import { keepRecent } from "./recent";
import { adFree, setAdFree, subscribeAdFree } from "./state";

setSaver(saveToDownloads);
keepRecent();
handleBack();
// an interstitial may follow a finished action (save, extract, sign, merge), within the caps of adPolicy.ts
onEditor((e) => { if (e.type === "break") naturalBreak(); });

async function open(f: Incoming) {
  if (get().history.length > 1 && !confirm(t("top.confirmOpen"))) return;
  try { await openFile(await readIncoming(f)); } catch (e) { toast(String(e instanceof Error ? e.message : e)); }
}

export async function boot() {
  await Files.addListener("incoming", open);
  const first = await Files.takeIncoming();
  if (first.path && first.name) open({ path: first.path, name: first.name });

  const { debug } = await Files.info().catch(() => ({ debug: false }));
  useFakeBilling(debug);
  watchForeground();
  // ads follow the subscription: on when it lapses, off as soon as it is bought or restored
  subscribeAdFree(() => (adFree() ? stopAds() : startAds(debug).catch(() => {})));
  let paid = false;
  try { paid = await isSubscribed(); } catch { /* no Play services: treat as not subscribed */ }
  setAdFree(paid);
  if (!paid) startAds(debug).catch(() => {});
  // a subscription can be bought or cancelled elsewhere; re-check when the app comes back
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") isSubscribed().then(setAdFree).catch(() => {});
  });
}
