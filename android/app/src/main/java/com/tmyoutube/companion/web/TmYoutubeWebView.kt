package com.tmyoutube.companion.web

import android.annotation.SuppressLint
import android.content.Context
import android.net.Uri
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.WebSettings
import android.webkit.WebView
import androidx.browser.customtabs.CustomTabsIntent
import com.tmyoutube.companion.BuildConfig

object TmYoutubeWebViewFactory {

    @SuppressLint("SetJavaScriptEnabled")
    @Suppress("DEPRECATION")
    fun create(
        context: Context,
        originPolicy: OriginPolicy,
        webViewClient: TmYoutubeWebViewClient,
    ): WebView {
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
        return WebView(context).apply {
            this.webViewClient = webViewClient
            // Compose hosts this view with WRAP_CONTENT, which makes Chromium lay the page out with a
            // zero-height viewport: 100vh/100dvh resolve to 0 while window.innerHeight stays correct.
            // An explicit MATCH_PARENT size keeps the CSS viewport equal to the real viewport.
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT,
            )
            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                mediaPlaybackRequiresUserGesture = false
                allowFileAccess = false
                allowContentAccess = false
                allowFileAccessFromFileURLs = false
                allowUniversalAccessFromFileURLs = false
                mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
                setSupportMultipleWindows(false)
                builtInZoomControls = false
                displayZoomControls = false
                userAgentString = "$userAgentString TMYoutubeCompanion/1.0"
            }

            CookieManager.getInstance().setAcceptCookie(true)
            CookieManager.getInstance().setAcceptThirdPartyCookies(this, true)
            loadUrl(originPolicy.primaryOrigin)
        }
    }

    fun openExternalInCustomTabs(context: Context, url: String) {
        val uri = runCatching { Uri.parse(url) }.getOrNull() ?: return
        if (uri.scheme?.lowercase() != "https") return
        val customTabs = CustomTabsIntent.Builder()
            .setShowTitle(true)
            .build()
        runCatching {
            customTabs.launchUrl(context, uri)
        }
    }
}
