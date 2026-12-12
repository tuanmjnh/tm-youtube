package com.tmyoutube.companion.web

import android.net.http.SslError
import android.webkit.RenderProcessGoneDetail
import android.webkit.SslErrorHandler
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.webkit.WebViewAssetLoader

class TmYoutubeWebViewClient(
    private val originPolicy: OriginPolicy,
    private val onExternalUrl: (String) -> Unit,
    private val onConnectionStateChanged: (isError: Boolean, errorMessage: String?) -> Unit,
    private val onRendererGone: () -> Unit,
    // Non-null in bundled mode: every app request is served from APK assets.
    private val assetLoader: WebViewAssetLoader? = null,
) : WebViewClient() {

    override fun shouldInterceptRequest(
        view: WebView?,
        request: WebResourceRequest?,
    ): WebResourceResponse? {
        val loader = assetLoader ?: return super.shouldInterceptRequest(view, request)
        val url = request?.url ?: return super.shouldInterceptRequest(view, request)
        if (!originPolicy.isBundledLocal) return super.shouldInterceptRequest(view, request)
        if (url.scheme?.lowercase() != "https") return super.shouldInterceptRequest(view, request)
        if (url.host?.lowercase() != "appassets.androidplatform.net") {
            return super.shouldInterceptRequest(view, request)
        }
        return loader.shouldInterceptRequest(url)
    }

    override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
        val url = request?.url?.toString() ?: return true
        // Allow sub-frame embeds (such as official YouTube IFrame) to load inside iframes cleanly.
        if (request.isForMainFrame == false) {
            return false
        }
        return when (originPolicy.decideNavigation(url)) {
            NavigationDecision.ALLOW_IN_WEBVIEW -> false
            NavigationDecision.OPEN_EXTERNAL_BROWSER -> {
                onExternalUrl(url)
                true
            }
            NavigationDecision.BLOCK -> true
        }
    }

    override fun onPageFinished(view: WebView?, url: String?) {
        super.onPageFinished(view, url)
        if (originPolicy.isTrustedOrigin(url)) {
            onConnectionStateChanged(false, null)
        }
    }

    override fun onReceivedError(
        view: WebView?,
        request: WebResourceRequest?,
        error: WebResourceError?,
    ) {
        super.onReceivedError(view, request, error)
        if (request?.isForMainFrame == true) {
            val detail = error?.description?.toString() ?: "Network error"
            onConnectionStateChanged(true, detail)
        }
    }

    override fun onReceivedSslError(
        view: WebView?,
        handler: SslErrorHandler?,
        error: SslError?,
    ) {
        handler?.cancel()
        onConnectionStateChanged(true, "TLS certificate verification failed.")
    }

    override fun onRenderProcessGone(
        view: WebView?,
        detail: RenderProcessGoneDetail?,
    ): Boolean {
        onRendererGone()
        return true
    }
}
