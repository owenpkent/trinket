package studio.ok.trinket;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;

import androidx.webkit.WebViewAssetLoader;

import java.io.IOException;
import java.io.OutputStream;
import java.util.regex.Pattern;

/**
 * The whole app: the site, which is inside the package, shown in a web view.
 *
 * <p>The pages are served to the view from the package's own assets under an
 * address that never leaves the phone, so the app asks for no permissions and
 * has no way to the network. What the site cannot do by itself in a web view,
 * this does for it: the Back button, a link out to a browser, and saving a
 * picture, which the site offers as a download.
 */
public final class MainActivity extends Activity {
    /** Where the assets are served from. The host is reserved for this and is nobody's site. */
    private static final String HOST = WebViewAssetLoader.DEFAULT_DOMAIN;
    private static final String HOME = "https://" + HOST + "/assets/www/index.html";

    /** A picture the page has made: an address only the page itself can read. */
    private static final Pattern PICTURE =
            Pattern.compile("^blob:https://" + Pattern.quote(HOST) + "/[0-9a-fA-F-]{1,64}$");
    /** The name the site gives a picture, which says which toy it is of and when. */
    private static final Pattern NAME = Pattern.compile("^trinket-[a-z0-9-]{1,80}\\.png$");
    private static final String PNG = "data:image/png;base64,";
    /** More than any picture a toy makes, and little enough to hold twice over. */
    private static final int LARGEST = 48 * 1024 * 1024;

    /**
     * Run in the page when it offers a picture: read it there, where it can be
     * read, and hand it over with the name the site would have given the file.
     */
    private static final String HAND_OVER =
            "(function (address) {"
                    + "  var two = function (n) { return String(n).padStart(2, '0'); };"
                    + "  var now = new Date();"
                    + "  var toy = location.hash.replace(/[^a-z0-9-]/g, '') || 'toy';"
                    + "  var name = 'trinket-' + toy + '-' + now.getFullYear() + '-' + two(now.getMonth() + 1)"
                    + "    + '-' + two(now.getDate()) + '-' + two(now.getHours()) + two(now.getMinutes())"
                    + "    + two(now.getSeconds()) + '.png';"
                    + "  fetch(address)"
                    + "    .then(function (answer) { return answer.blob(); })"
                    + "    .then(function (blob) {"
                    + "      var reader = new FileReader();"
                    + "      reader.onloadend = function () { TrinketHost.savePicture(name, String(reader.result)); };"
                    + "      reader.readAsDataURL(blob);"
                    + "    })"
                    + "    .catch(function () { TrinketHost.savePicture(name, ''); });"
                    + "})";

    private WebView web;
    /** Set while Back has somewhere to go inside the site. Android 13 and later only. */
    private OnBackInvokedCallback back;

    // The only pages there are to run scripts from are the ones in the package.
    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);

        web = new WebView(this);
        web.setBackgroundColor(getColor(R.color.navy));
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        // A long press is a toy's to use, not the start of a text selection.
        web.setOnLongClickListener(view -> true);
        web.setHapticFeedbackEnabled(false);

        // The page is kept clear of the status bar, the navigation bar and any
        // cutout, with the shell's own colour behind them.
        FrameLayout frame = new FrameLayout(this);
        frame.setBackgroundColor(getColor(R.color.navy));
        frame.addView(
                web,
                new FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        frame.setOnApplyWindowInsetsListener(
                (view, insets) -> {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                        Insets bars =
                                insets.getInsets(
                                        WindowInsets.Type.systemBars()
                                                | WindowInsets.Type.displayCutout());
                        view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                    } else {
                        view.setPadding(
                                insets.getSystemWindowInsetLeft(),
                                insets.getSystemWindowInsetTop(),
                                insets.getSystemWindowInsetRight(),
                                insets.getSystemWindowInsetBottom());
                    }
                    return insets;
                });
        setContentView(frame);

        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        // Where each toy's settings are remembered.
        settings.setDomStorageEnabled(true);
        // A toy that makes a sound makes it when it is touched, not after a second tap.
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setSupportZoom(false);

        WebViewAssetLoader assets =
                new WebViewAssetLoader.Builder()
                        .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
                        .build();
        web.setWebViewClient(
                new WebViewClient() {
                    @Override
                    public WebResourceResponse shouldInterceptRequest(
                            WebView view, WebResourceRequest request) {
                        return assets.shouldInterceptRequest(request.getUrl());
                    }

                    @Override
                    public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                        Uri address = request.getUrl();
                        if (HOST.equals(address.getHost())) return false;
                        openOutside(address);
                        return true;
                    }

                    @Override
                    public void doUpdateVisitedHistory(WebView view, String url, boolean isReload) {
                        watchBack();
                    }

                    /**
                     * The page runs in a process of its own, which the system may
                     * end when memory is short. Left alone that would close the
                     * app: instead it opens again, from the start.
                     */
                    @Override
                    public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail gone) {
                        finish();
                        startActivity(getIntent());
                        return true;
                    }
                });

        web.addJavascriptInterface(new Host(), "TrinketHost");
        web.setDownloadListener(
                (address, agent, disposition, type, length) -> {
                    if (!PICTURE.matcher(address).matches()) return;
                    web.evaluateJavascript(HAND_OVER + "('" + address + "')", null);
                });

        if (saved == null || web.restoreState(saved) == null) web.loadUrl(HOME);
    }

    /**
     * A link to somewhere else opens in the browser, and an address to write
     * to in the mail app. The app itself has no network.
     */
    private void openOutside(Uri address) {
        String scheme = address.getScheme();
        if (!"https".equals(scheme) && !"http".equals(scheme) && !"mailto".equals(scheme)) return;
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, address));
        } catch (ActivityNotFoundException nobody) {
            Toast.makeText(this, R.string.link_failed, Toast.LENGTH_SHORT).show();
        }
    }

    /**
     * On Android 13 and later Back is only ours while we say so: from a toy it
     * goes back to the shelf, and from the shelf it is left to the system, which
     * closes the app with its own animation.
     */
    private void watchBack() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return;
        OnBackInvokedDispatcher dispatcher = getOnBackInvokedDispatcher();
        if (web.canGoBack() && back == null) {
            back = () -> web.goBack();
            dispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, back);
        } else if (!web.canGoBack() && back != null) {
            dispatcher.unregisterOnBackInvokedCallback(back);
            back = null;
        }
    }

    /** Back before Android 13, which is the only place this is still called. */
    @Override
    @SuppressWarnings("deprecation")
    @SuppressLint("GestureBackNavigation")
    public void onBackPressed() {
        if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    @Override
    protected void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        web.saveState(state);
    }

    /** Out of sight, a toy stops: its clock, its drawing and its sound. */
    @Override
    protected void onPause() {
        web.onPause();
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
    }

    @Override
    protected void onDestroy() {
        ((ViewGroup) web.getParent()).removeView(web);
        web.destroy();
        super.onDestroy();
    }

    /** What the page can ask of the app: to keep a picture it has made. */
    private final class Host {
        /** Called by the page, off the main thread. */
        @JavascriptInterface
        public void savePicture(String name, String picture) {
            boolean kept = false;
            if (name != null
                    && picture != null
                    && NAME.matcher(name).matches()
                    && picture.startsWith(PNG)
                    && picture.length() <= LARGEST) {
                try {
                    kept = keep(name, Base64.decode(picture.substring(PNG.length()), Base64.DEFAULT));
                } catch (IllegalArgumentException notBase64) {
                    kept = false;
                }
            }
            int said = kept ? R.string.picture_saved : R.string.picture_failed;
            runOnUiThread(() -> Toast.makeText(MainActivity.this, said, Toast.LENGTH_SHORT).show());
        }

        /** Into Pictures/Trinket, where the gallery finds it. This needs no permission. */
        private boolean keep(String name, byte[] png) {
            ContentResolver resolver = getContentResolver();
            ContentValues about = new ContentValues();
            about.put(MediaStore.Images.Media.DISPLAY_NAME, name);
            about.put(MediaStore.Images.Media.MIME_TYPE, "image/png");
            about.put(
                    MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/Trinket");
            about.put(MediaStore.Images.Media.IS_PENDING, 1);
            Uri place =
                    resolver.insert(
                            MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY),
                            about);
            if (place == null) return false;
            try (OutputStream out = resolver.openOutputStream(place)) {
                if (out == null) throw new IOException("Nowhere to write the picture.");
                out.write(png);
            } catch (IOException | RuntimeException failed) {
                // Half a picture is worse than none.
                resolver.delete(place, null, null);
                return false;
            }
            about.clear();
            about.put(MediaStore.Images.Media.IS_PENDING, 0);
            resolver.update(place, about, null, null);
            return true;
        }
    }
}
