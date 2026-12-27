/**
 * AdMob, only after the Google UMP consent flow (GDPR) says ads may be requested, and never while the "no ads"
 * subscription is active. Every feature is free; ads are what pays for it:
 *
 * - an adaptive banner at the bottom; its height is reserved in CSS (--ad-h), so it never covers the page or tools;
 * - an interstitial at natural breaks only (after a save, an extraction, a certificate signature, a merge), within
 *   the caps of adPolicy.ts (never at launch, never while working, at most one every 3 minutes);
 * - an App Open ad when the person comes back to the app after a real absence (not from our own file picker,
 *   camera or purchase screen), through the app's own native plugin, since the community plugin has none.
 *
 * Only Google's test ad units are used unless app.config.json says `useReal: true`.
 */
import { AdMob, AdmobConsentDebugGeography, AdmobConsentStatus, BannerAdPluginEvents, BannerAdPosition, BannerAdSize, InterstitialAdPluginEvents } from "@capacitor-community/admob";
import { registerPlugin } from "@capacitor/core";
import { APP } from "../config";
import { get as editor } from "../store";
import { AdPolicy, type Activity } from "./adPolicy";
import { adFree } from "./state";

interface AppOpenPlugin {
  load(o: { adId: string }): Promise<void>;
  show(): Promise<{ shown: boolean }>;
}
const AppOpen = registerPlugin<AppOpenPlugin>("AppOpen");

const testing = !APP.admob.useReal;
const ids = {
  banner: testing ? APP.admob.bannerId : APP.admob.realBannerId,
  interstitial: testing ? APP.admob.interstitialId : APP.admob.realInterstitialId,
  appOpen: testing ? APP.admob.appOpenId : APP.admob.realAppOpenId,
};

let started = false;
let initialized = false;
let privacyOptions = false;
let interstitialReady = false;
let appOpenReady = false;
/** a full-screen ad is on screen: the app goes to the background meanwhile, which is not an absence */
let fullscreen = false;
export const policy = new AdPolicy(Date.now());

const setHeight = (h: number) => document.documentElement.style.setProperty("--ad-h", `${Math.round(h)}px`);

/** What the editor is doing: ads never interrupt typing, a gesture, a dialog or a running job. */
function activity(): Activity {
  const s = editor();
  return {
    adFree: adFree(),
    editing: Boolean(s.editing || s.cell),
    busy: Boolean(s.busy),
    dialog: Boolean(s.certSign || s.dialog || s.menu || s.pageMenu || document.querySelector(".modal-back, .sheet-back")),
    gesture: s.gesture,
  };
}

export async function startAds(debugBuild: boolean): Promise<void> {
  if (started) return;
  started = true;
  // debug builds pretend to be in the EEA so the consent form can be checked on an emulator
  let info = await AdMob.requestConsentInfo(debugBuild ? { debugGeography: AdmobConsentDebugGeography.EEA } : {});
  if (info.isConsentFormAvailable && info.status === AdmobConsentStatus.REQUIRED) info = await AdMob.showConsentForm();
  privacyOptions = String(info.privacyOptionsRequirementStatus) === "REQUIRED";
  if (!info.canRequestAds) { started = false; return; }
  if (!initialized) {
    initialized = true;
    await AdMob.initialize({ initializeForTesting: testing });
    await AdMob.addListener(BannerAdPluginEvents.SizeChanged, (s) => setHeight(s.height));
    await AdMob.addListener(InterstitialAdPluginEvents.Dismissed, () => { fullscreen = false; interstitialReady = false; prepare(); });
    await AdMob.addListener(InterstitialAdPluginEvents.FailedToShow, () => { fullscreen = false; interstitialReady = false; });
  }
  await AdMob.showBanner({ adId: ids.banner, adSize: BannerAdSize.ADAPTIVE_BANNER, position: BannerAdPosition.BOTTOM_CENTER, margin: 0, isTesting: testing });
  prepare();
}

/** Loads the next interstitial and App Open ad in the background, so showing one never waits on the network. */
function prepare() {
  if (!started || adFree()) return;
  if (!interstitialReady) {
    AdMob.prepareInterstitial({ adId: ids.interstitial, isTesting: testing })
      .then(() => { interstitialReady = true; }).catch(() => { interstitialReady = false; });
  }
  if (!appOpenReady) AppOpen.load({ adId: ids.appOpen }).then(() => { appOpenReady = true; }).catch(() => { appOpenReady = false; });
}

export async function stopAds() {
  setHeight(0);
  if (!started) return;
  started = false;
  await AdMob.removeBanner().catch(() => {});
}

/**
 * A natural break happened. The interstitial waits until the screen is calm (the success dialog closed, nothing
 * being typed) for a few seconds at most; if the moment passes, nothing is shown.
 */
export function naturalBreak() {
  if (!started || adFree()) return;
  const until = Date.now() + 8000;
  const tryShow = () => {
    if (!interstitialReady || fullscreen) return;
    if (!policy.canInterstitial(Date.now(), activity())) {
      if (Date.now() < until) window.setTimeout(tryShow, 500);
      return;
    }
    fullscreen = true;
    policy.leavingForOwnScreen();
    policy.interstitialShown(Date.now());
    AdMob.showInterstitial().catch(() => { fullscreen = false; });
  };
  window.setTimeout(tryShow, 700);
}

/** Background / foreground, for App Open ads (and so our own full-screen ads are not counted as an absence). */
export function watchForeground() {
  // our own screens: the file and camera pickers are opened by clicking hidden file inputs
  document.addEventListener("click", (e) => {
    if ((e.target as Element | null)?.closest?.('input[type="file"]')) policy.leavingForOwnScreen();
  }, true);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") { policy.hidden(Date.now()); return; }
    if (fullscreen) { policy.visible(Date.now(), { ...activity(), dialog: true }); return; }
    if (!started || !appOpenReady) { policy.visible(Date.now(), { ...activity(), dialog: true }); return; }
    if (!policy.visible(Date.now(), activity())) return;
    fullscreen = true;
    appOpenReady = false;
    policy.leavingForOwnScreen();
    AppOpen.show().then((r) => { if (r.shown) policy.appOpenShown(Date.now()); })
      .catch(() => {}).finally(() => { fullscreen = false; prepare(); });
  });
}

/** EU users must be able to change their consent later (the UMP "privacy options" entry point). */
export const needsPrivacyOptions = () => privacyOptions;
export const showPrivacyOptions = () => { policy.leavingForOwnScreen(); return AdMob.showPrivacyOptionsForm(); };
