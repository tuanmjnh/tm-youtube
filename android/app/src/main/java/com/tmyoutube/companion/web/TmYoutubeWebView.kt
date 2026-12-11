package com.tmyoutube.companion.web

import android.annotation.SuppressLint
import android.content.Context
import android.net.Uri
import android.webkit.CookieManager
import android.webkit.WebSettings
import android.webkit.WebView
import androidx.browser.customtabs.CustomTabsIntent
import com.tmyoutube.companion.BuildConfig

object TmYoutubeWebViewFactory {

    @SuppressLint("SetJavaScriptEnabled")
    fun create(
        context: Context,
        originPolicy: OriginPolicy,
        webViewClient: TmYoutubeWebViewClient,
    ): WebView {
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
        return WebView(context).apply {
            this.webViewClient = webViewClient
            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                mediaPlaybackRequiresUserGesture = false
                allowFileAccess = false
                allowContentAccess = false
                @Suppress("DEPRECATION")
                allowFileAccessFromFileURLs = false
                @Suppress("DEPRECATION")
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
