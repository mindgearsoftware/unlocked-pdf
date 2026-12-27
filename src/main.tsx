import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { registerOffline, syncDocument } from "./site";
import "./styles.css";
import "@fontsource/im-fell-english/400.css";
import "@fontsource/im-fell-english/400-italic.css";
import "@fontsource/im-fell-english-sc/400.css";
import "@fontsource/kalam/400.css";
import "@fontsource/old-standard-tt/400.css";
import "@fontsource/old-standard-tt/400-italic.css";
import "@fontsource-variable/caveat/index.css";
import "./plansa.css";
import App from "./App";
import { IS_APP } from "./config";
import { ready } from "./i18n";

await ready;
syncDocument("pdf.title", "pdf.description");

// the Android app has its own look (brass, paper, dark wood) and a light / dark choice, set before the first paint
if (IS_APP) {
  document.documentElement.classList.add("app");
  await Promise.all([import("./app/theme"), import("./app/theme.css")]);
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// pentru testele din browser (doar în dezvoltare)
if (import.meta.env.DEV) import("./store").then((s) => Object.assign(window, { __editor: s }));

// the app has its assets bundled, so it needs no service worker; it has native start-up instead
if (IS_APP) import("./app/boot").then((m) => m.boot()).catch((e) => console.error(e));
else registerOffline();
