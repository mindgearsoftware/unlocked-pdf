package com.mindgearsoftware.pdf;

import android.Manifest;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.database.Cursor;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;

/**
 * Files in and out of the WebView: a PDF handed over by "Open with"/"Share" is copied into the cache (the page reads
 * it back through the local server), and saved PDFs become real files in Downloads, because a browser-style download
 * does nothing inside a WebView.
 */
@CapacitorPlugin(
    name = "Files",
    permissions = { @Permission(alias = "storage", strings = { Manifest.permission.WRITE_EXTERNAL_STORAGE }) }
)
public class FilesPlugin extends Plugin {

    private JSObject pending;
    private final Map<String, File> parts = new HashMap<>();
    private final Map<String, String> names = new HashMap<>();

    @Override
    public void load() {
        pending = take(getActivity().getIntent());
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        JSObject f = take(intent);
        // kept until the page listens, in case it is still loading
        if (f != null) notifyListeners("incoming", f, true);
    }

    @PluginMethod
    public void takeIncoming(PluginCall call) {
        JSObject f = pending != null ? pending : new JSObject();
        pending = null;
        call.resolve(f);
    }

    @PluginMethod
    public void info(PluginCall call) {
        JSObject o = new JSObject();
        o.put("debug", BuildConfig.DEBUG);
        o.put("sdk", Build.VERSION.SDK_INT);
        call.resolve(o);
    }

    private JSObject take(Intent intent) {
        if (intent == null) return null;
        Uri uri = null;
        if (Intent.ACTION_VIEW.equals(intent.getAction())) uri = intent.getData();
        else if (Intent.ACTION_SEND.equals(intent.getAction())) uri = intent.getParcelableExtra(Intent.EXTRA_STREAM);
        if (uri == null) return null;
        // consumed: a later restart of the activity must not open it again
        intent.setAction(null);
        try {
            File dir = new File(getContext().getCacheDir(), "incoming");
            dir.mkdirs();
            File[] old = dir.listFiles();
            if (old != null) for (File o : old) o.delete();
            // a plain file name, so the URL the page fetches needs no escaping
            File out = new File(dir, System.currentTimeMillis() + ".pdf");
            try (InputStream in = getContext().getContentResolver().openInputStream(uri); OutputStream os = new FileOutputStream(out)) {
                if (in == null) return null;
                copy(in, os);
            }
            JSObject f = new JSObject();
            f.put("path", out.getAbsolutePath());
            f.put("name", displayName(uri));
            return f;
        } catch (Exception e) {
            return null;
        }
    }

    private String displayName(Uri uri) {
        String name = null;
        if ("content".equals(uri.getScheme())) {
            try (Cursor c = getContext().getContentResolver().query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
                if (c != null && c.moveToFirst()) name = c.getString(0);
            } catch (Exception ignored) {}
        }
        if (name == null) name = uri.getLastPathSegment();
        if (name == null || name.isEmpty()) name = "document.pdf";
        return name.toLowerCase().endsWith(".pdf") ? name : name + ".pdf";
    }

    @PluginMethod
    public void saveBegin(PluginCall call) {
        try {
            String id = UUID.randomUUID().toString();
            File dir = new File(getContext().getCacheDir(), "out");
            dir.mkdirs();
            File part = new File(dir, id + ".part");
            new FileOutputStream(part).close();
            parts.put(id, part);
            names.put(id, safeName(call.getString("name", "document.pdf")));
            JSObject o = new JSObject();
            o.put("id", id);
            call.resolve(o);
        } catch (Exception e) {
            call.reject(e.getMessage());
        }
    }

    @PluginMethod
    public void saveChunk(PluginCall call) {
        File part = parts.get(call.getString("id", ""));
        if (part == null) {
            call.reject("unknown save");
            return;
        }
        try (OutputStream os = new FileOutputStream(part, true)) {
            os.write(Base64.decode(call.getString("data", ""), Base64.DEFAULT));
            call.resolve();
        } catch (Exception e) {
            call.reject(e.getMessage());
        }
    }

    @PluginMethod
    public void saveEnd(PluginCall call) {
        if (Build.VERSION.SDK_INT < 29 && getPermissionState("storage") != PermissionState.GRANTED) {
            requestPermissionForAlias("storage", call, "storageGranted");
            return;
        }
        finishSave(call);
    }

    @PermissionCallback
    private void storageGranted(PluginCall call) {
        if (getPermissionState("storage") == PermissionState.GRANTED) finishSave(call);
        else call.reject("storage permission denied");
    }

    private void finishSave(PluginCall call) {
        String id = call.getString("id", "");
        File part = parts.remove(id);
        String name = names.remove(id);
        if (part == null || name == null) {
            call.reject("unknown save");
            return;
        }
        try {
            String saved = Build.VERSION.SDK_INT >= 29 ? toMediaStore(part, name) : toPublicDownloads(part, name);
            JSObject o = new JSObject();
            o.put("where", saved);
            call.resolve(o);
        } catch (Exception e) {
            call.reject(e.getMessage());
        } finally {
            part.delete();
        }
    }

    private String toMediaStore(File part, String name) throws Exception {
        ContentResolver cr = getContext().getContentResolver();
        ContentValues v = new ContentValues();
        v.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
        v.put(MediaStore.MediaColumns.MIME_TYPE, "application/pdf");
        v.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
        v.put(MediaStore.MediaColumns.IS_PENDING, 1);
        Uri uri = cr.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
        if (uri == null) throw new Exception("MediaStore insert failed");
        try (InputStream in = new FileInputStream(part); OutputStream os = cr.openOutputStream(uri)) {
            if (os == null) throw new Exception("cannot open output");
            copy(in, os);
        } catch (Exception e) {
            cr.delete(uri, null, null);
            throw e;
        }
        v.clear();
        v.put(MediaStore.MediaColumns.IS_PENDING, 0);
        cr.update(uri, v, null, null);
        // MediaStore renames on a clash ("x (1).pdf"): report the real name
        String finalName = name;
        try (Cursor c = cr.query(uri, new String[] { MediaStore.MediaColumns.DISPLAY_NAME }, null, null, null)) {
            if (c != null && c.moveToFirst()) finalName = c.getString(0);
        }
        return finalName;
    }

    @SuppressWarnings("deprecation")
    private String toPublicDownloads(File part, String name) throws Exception {
        File dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
        dir.mkdirs();
        String base = name.replaceAll("(?i)\\.pdf$", "");
        File out = new File(dir, name);
        for (int i = 1; out.exists(); i++) out = new File(dir, base + " (" + i + ").pdf");
        try (InputStream in = new FileInputStream(part); OutputStream os = new FileOutputStream(out)) {
            copy(in, os);
        }
        MediaScannerConnection.scanFile(getContext(), new String[] { out.getAbsolutePath() }, new String[] { "application/pdf" }, null);
        return out.getName();
    }

    private static String safeName(String n) {
        String s = n.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "_").trim();
        if (s.isEmpty()) s = "document.pdf";
        return s.toLowerCase().endsWith(".pdf") ? s : s + ".pdf";
    }

    private static void copy(InputStream in, OutputStream os) throws java.io.IOException {
        byte[] buf = new byte[64 * 1024];
        int n;
        while ((n = in.read(buf)) > 0) os.write(buf, 0, n);
    }
}
