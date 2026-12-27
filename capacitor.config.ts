import type { CapacitorConfig } from "@capacitor/cli";
import app from "./app.config.json";

// name and id come from app.config.json, the app's single settings file
const config: CapacitorConfig = {
  appId: app.appId,
  appName: app.name,
  webDir: "dist-app",
  android: {
    // keep the page clear of the status and navigation bars (Android 15 draws apps edge-to-edge)
    adjustMarginsForEdgeToEdge: "force",
  },
};

export default config;
