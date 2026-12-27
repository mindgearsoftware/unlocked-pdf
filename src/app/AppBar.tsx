/**
 * App-only controls: the settings sheet (theme, language, ads and the optional "no ads" subscription, ad privacy
 * choices). Every feature of the app is free; the subscription only removes the ads.
 */
import { useEffect, useState, useSyncExternalStore } from "react";
import { t, type Key } from "../i18n";
import { LangSwitch } from "../i18n/react";
import { toast } from "../store";
import { Icon } from "../ui/icons";
import { Modal } from "../ui/Modals";
import { needsPrivacyOptions, policy, showPrivacyOptions } from "./ads";
import { isFake, manage, price, restore, subscribe } from "./billing";
import { adFree, setAdFree, subscribeAdFree } from "./state";
import { setTheme, useTheme, type Theme } from "./theme";

export default function AppBar({ place }: { place: "landing" | "editor" }) {
  const free = useSyncExternalStore(subscribeAdFree, adFree);
  const [open, setOpen] = useState(false);
  return (
    <>
      {place === "landing"
        ? <button className="ghost icon-btn settings-btn" onClick={() => setOpen(true)} title={t("app.settings")} aria-label={t("app.settings")}>{Icon.gear}</button>
        : !free && <button className="ghost noads" onClick={() => setOpen(true)}>{t("app.noAds")}</button>}
      {open && <SettingsModal onClose={() => setOpen(false)} />}
    </>
  );
}

const THEMES: { id: Theme; icon: React.ReactNode }[] = [
  { id: "auto", icon: Icon.auto }, { id: "light", icon: Icon.sun }, { id: "dark", icon: Icon.moon },
];

function SettingsModal({ onClose }: { onClose: () => void }) {
  const free = useSyncExternalStore(subscribeAdFree, adFree);
  const theme = useTheme();
  const [cost, setCost] = useState("…");
  const [busy, setBusy] = useState(false);
  useEffect(() => { price().then(setCost); }, []);

  const run = async (fn: () => Promise<boolean>, okKey: "app.active" | "app.restored", noneKey?: "app.noneFound") => {
    setBusy(true);
    // Google Play's purchase screen is our own: coming back from it is not an absence (no App Open ad)
    policy.leavingForOwnScreen();
    try {
      const ok = await fn();
      setAdFree(ok);
      if (ok) toast(t(okKey)); else if (noneKey) toast(t(noneKey));
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      // a cancelled purchase is not an error worth showing
      if (!/cancel/i.test(msg)) toast(t("app.billingError", { error: msg }));
    } finally { setBusy(false); }
  };

  return (
    <Modal title={t("app.settings")} onClose={onClose}>
      <div className="settings">
        <section>
          <h3>{t("app.appearance")}</h3>
          <div className="seg">
            {THEMES.map((x) => (
              <button key={x.id} className={`seg-btn${theme === x.id ? " on" : ""}`} onClick={() => setTheme(x.id)} aria-pressed={theme === x.id}>
                {x.icon}<span>{t(`app.theme.${x.id}` as Key)}</span>
              </button>
            ))}
          </div>
        </section>
        <section>
          <h3>{t("lang.label")}</h3>
          <LangSwitch />
        </section>
        <section>
          <h3>{t("app.noAdsTitle")}</h3>
          <p className="muted small">{t("app.allFree")}</p>
          <p className="muted">{free ? t("app.active") : t("app.noAdsBody", { price: cost })}</p>
          {isFake() && <p className="muted small">{t("app.debugBilling")}</p>}
          <div className="modal-row wrap">
            {free
              ? <>
                  <span className="grow" />
                  <button className="soft" disabled={busy} onClick={() => { policy.leavingForOwnScreen(); manage().then(() => isFake() && setAdFree(false)); }}>{t("app.manage")}</button>
                </>
              : <>
                  <button className="soft" disabled={busy} onClick={() => run(restore, "app.restored", "app.noneFound")}>{t("app.restore")}</button>
                  <span className="grow" />
                  <button className="primary" disabled={busy} onClick={() => run(subscribe, "app.active")}>{t("app.subscribe", { price: cost })}</button>
                </>}
          </div>
        </section>
        {needsPrivacyOptions() && (
          <section><button className="link small" onClick={() => showPrivacyOptions()}>{t("app.adChoices")}</button></section>
        )}
      </div>
    </Modal>
  );
}
