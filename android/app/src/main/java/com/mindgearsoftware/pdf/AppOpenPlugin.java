package com.mindgearsoftware.pdf;

import androidx.annotation.NonNull;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.ads.AdError;
import com.google.android.gms.ads.AdRequest;
import com.google.android.gms.ads.FullScreenContentCallback;
import com.google.android.gms.ads.LoadAdError;
import com.google.android.gms.ads.appopen.AppOpenAd;

/**
 * App Open ads (the community AdMob plugin has none). The page decides when one may show (src/app/adPolicy.ts:
 * only after a real absence, never coming back from our own pickers); this only loads one ahead and shows it.
 * The Mobile Ads SDK is initialised by the AdMob plugin after the UMP consent flow, and reads the consent itself.
 */
@CapacitorPlugin(name = "AppOpen")
public class AppOpenPlugin extends Plugin {

    /** Google: an App Open ad older than 4 hours should not be shown. */
    private static final long MAX_AGE_MS = 4 * 3600 * 1000L;

    private AppOpenAd ad;
    private long loadedAt;
    private boolean loading;

    @PluginMethod
    public void load(PluginCall call) {
        String adId = call.getString("adId");
        if (adId == null || adId.isEmpty()) {
            call.reject("adId missing");
            return;
        }
        if (ad != null && System.currentTimeMillis() - loadedAt < MAX_AGE_MS) {
            call.resolve();
            return;
        }
        if (loading) {
            call.reject("already loading");
            return;
        }
        loading = true;
        getActivity().runOnUiThread(() -> AppOpenAd.load(getContext(), adId, new AdRequest.Builder().build(), new AppOpenAd.AppOpenAdLoadCallback() {
            @Override
            public void onAdLoaded(@NonNull AppOpenAd loaded) {
                loading = false;
                ad = loaded;
                loadedAt = System.currentTimeMillis();
                call.resolve();
            }

            @Override
            public void onAdFailedToLoad(@NonNull LoadAdError error) {
                loading = false;
                ad = null;
                call.reject(error.getMessage());
            }
        }));
    }

    @PluginMethod
    public void show(PluginCall call) {
        if (ad == null || System.currentTimeMillis() - loadedAt >= MAX_AGE_MS) {
            ad = null;
            JSObject o = new JSObject();
            o.put("shown", false);
            call.resolve(o);
            return;
        }
        AppOpenAd showing = ad;
        ad = null;
        getActivity().runOnUiThread(() -> {
            showing.setFullScreenContentCallback(new FullScreenContentCallback() {
                @Override
                public void onAdDismissedFullScreenContent() {
                    JSObject o = new JSObject();
                    o.put("shown", true);
                    call.resolve(o);
                }

                @Override
                public void onAdFailedToShowFullScreenContent(@NonNull AdError error) {
                    JSObject o = new JSObject();
                    o.put("shown", false);
                    call.resolve(o);
                }
            });
            showing.show(getActivity());
        });
    }
}
