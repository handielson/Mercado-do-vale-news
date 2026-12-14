package br.com.mercadodovale.tvloja;

import android.app.Activity;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.view.WindowManager;
import android.util.Log;
import android.webkit.ConsoleMessage;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

/** MdV TV: tela cheia, deitada, abre a página da TV do site e se recupera sozinha quando a rede cai. */
public class MainActivity extends Activity {
    static final String PADRAO = "https://www.mercadodovale.com.br/tv";
    private WebView web;
    private final Handler h = new Handler(Looper.getMainLooper());
    private boolean erro = false;

    private String endereco() {
        SharedPreferences p = getSharedPreferences("tv", MODE_PRIVATE);
        return p.getString("url", PADRAO);
    }

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        WebView.setWebContentsDebuggingEnabled(true);
        web = new WebView(this);
        web.setBackgroundColor(Color.BLACK);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        s.setUserAgentString(s.getUserAgentString() + " MdvTv/1.0");
        web.setWebViewClient(new WebViewClient() {
            @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
                if (r.isForMainFrame()) { erro = true; tentarDeNovo(30000); }
            }
            @Override public void onPageFinished(WebView v, String url) {
                if (!erro) h.removeCallbacksAndMessages(null);
                Log.i("MdvTv", "pagina " + url);
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onConsoleMessage(ConsoleMessage m) {
                Log.i("MdvTv", m.messageLevel() + " " + m.message() + " @" + m.sourceId() + ":" + m.lineNumber());
                return true;
            }
            @Override public android.graphics.Bitmap getDefaultVideoPoster() {
                return android.graphics.Bitmap.createBitmap(1, 1, android.graphics.Bitmap.Config.ARGB_8888);
            }
        });
        setContentView(web);
        esconderBarras();
        aplicarIntent(getIntent());
        carregar();
    }

    private void aplicarIntent(Intent i) {
        if (i == null) return;
        String u = i.getStringExtra("url");
        if (u != null && u.startsWith("https://")) getSharedPreferences("tv", MODE_PRIVATE).edit().putString("url", u).apply();
    }

    private void carregar() { erro = false; web.loadUrl(endereco()); }

    private void tentarDeNovo(long ms) { h.removeCallbacksAndMessages(null); h.postDelayed(this::carregar, ms); }

    private void esconderBarras() {
        web.setSystemUiVisibility(View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
            | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
    }

    @Override protected void onNewIntent(Intent i) { super.onNewIntent(i); aplicarIntent(i); if (i != null && i.hasExtra("url")) carregar(); }

    @Override protected void onResume() { super.onResume(); esconderBarras(); if (erro) carregar(); }

    @Override public void onBackPressed() { if (web.canGoBack()) web.goBack(); }
}
