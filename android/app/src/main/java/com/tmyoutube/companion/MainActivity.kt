package com.tmyoutube.companion

import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.view.ViewGroup
import android.webkit.WebView
import androidx.activity.OnBackPressedCallback
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CloudOff
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material.icons.outlined.Tune
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledTonalIconButton
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity
import androidx.lifecycle.lifecycleScope
import com.tmyoutube.companion.playback.PlaybackController
import com.tmyoutube.companion.security.LocalCookieVault
import com.tmyoutube.companion.security.VaultStatusSnapshot
import com.tmyoutube.companion.settings.CompanionSettingsContent
import com.tmyoutube.companion.web.BundledWebAssets
import com.tmyoutube.companion.web.OriginPolicy
import com.tmyoutube.companion.web.TmYoutubeWebViewClient
import com.tmyoutube.companion.web.TmYoutubeWebViewFactory
import com.tmyoutube.companion.web.WebNativeMessageBridge
import kotlinx.coroutines.launch

class MainActivity : FragmentActivity() {

    private lateinit var originPolicy: OriginPolicy
    private lateinit var playbackController: PlaybackController
    private lateinit var localCookieVault: LocalCookieVault
    private lateinit var messageBridge: WebNativeMessageBridge
    private var retainedWebView: WebView? = null
    private var appAssetLoader: androidx.webkit.WebViewAssetLoader? = null

    private var connectionError by mutableStateOf<String?>(null)
    private var settingsSheetOpen by mutableStateOf(false)
    private var pendingImportCallback: ((Result<VaultStatusSnapshot>) -> Unit)? = null
    private var pendingImportScope: List<String> = listOf("youtube.com")

    private val notificationPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { _ ->
        // Denial does not block WebView or Media3 audio playback; notification UI simply follows OS policy.
    }

    private val safCookiePickerLauncher = registerForActivityResult(
        ActivityResultContracts.OpenDocument()
    ) { uri ->
        val callback = pendingImportCallback
        val scope = pendingImportScope
        pendingImportCallback = null

        if (uri == null) {
            callback?.invoke(Result.failure(IllegalStateException("File selection cancelled.")))
            return@registerForActivityResult
        }

        lifecycleScope.launch {
            // The activity lets an authentication-bound key prompt during import.
            val result = localCookieVault.importFromUri(uri, scope, this@MainActivity)
            callback?.invoke(result)
        }
    }

    @OptIn(ExperimentalMaterial3Api::class)
    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)

        requestNotificationPermissionIfNeeded()

        originPolicy = OriginPolicy(bundledLocal = BuildConfig.BUNDLED_WEB_MODE)
        val assetLoader = if (originPolicy.isBundledLocal) {
            BundledWebAssets.createAssetLoader(this)
        } else {
            null
        }

        var bridgeRef: WebNativeMessageBridge? = null
        playbackController = PlaybackController(this) { snap ->
            bridgeRef?.emitPlaybackState(snap)
        }
        localCookieVault = LocalCookieVault(this) { snap ->
            bridgeRef?.emitVaultStatus(snap)
        }

        val bridge = WebNativeMessageBridge(
            originPolicy = originPolicy,
            playbackController = playbackController,
            localCookieVault = localCookieVault,
            activityProvider = { this },
            onRequestSafImport = { scopes, onResult ->
                launchCookieImportPicker(scopes, onResult)
            },
        )
        bridgeRef = bridge
        messageBridge = bridge

        lifecycleScope.launch {
            localCookieVault.initialize()
            runCatching { playbackController.ensureConnected() }
        }

        val webViewClient = TmYoutubeWebViewClient(
            originPolicy = originPolicy,
            onExternalUrl = { url -> TmYoutubeWebViewFactory.openExternalInCustomTabs(this, url) },
            onConnectionStateChanged = { isError, message ->
                connectionError = if (isError) {
                    message ?: getString(
                        if (originPolicy.isBundledLocal) R.string.bundled_load_failed else R.string.offline_subtitle
                    )
                } else {
                    null
                }
            },
            onRendererGone = {
                recreateWebView()
            },
            assetLoader = assetLoader,
        )

        appAssetLoader = assetLoader
        retainedWebView = createAttachedWebView(webViewClient)

        onBackPressedDispatcher.addCallback(
            this,
            object : OnBackPressedCallback(true) {
                override fun handleOnBackPressed() {
                    if (settingsSheetOpen) {
                        settingsSheetOpen = false
                        return
                    }
                    val wv = retainedWebView
                    if (wv != null && wv.canGoBack()) {
                        wv.goBack()
                    } else {
                        isEnabled = false
                        onBackPressedDispatcher.onBackPressed()
                    }
                }
            }
        )

        setContent {
            MaterialTheme(colorScheme = darkColorScheme()) {
                val vaultStatus by localCookieVault.status.collectAsState()
                val errMessage = connectionError

                Surface(modifier = Modifier.fillMaxSize()) {
                    Box(
                        modifier = Modifier
                            .fillMaxSize()
                            .background(MaterialTheme.colorScheme.background)
                            .windowInsetsPadding(WindowInsets.safeDrawing)
                    ) {
                        val activeWebView = retainedWebView
                        if (activeWebView != null) {
                            AndroidView(
                                factory = {
                                    (activeWebView.parent as? ViewGroup)?.removeView(activeWebView)
                                    activeWebView
                                },
                                modifier = Modifier.fillMaxSize(),
                            )
                        }

                        FilledTonalIconButton(
                            onClick = { settingsSheetOpen = true },
                            modifier = Modifier
                                .align(Alignment.TopEnd)
                                .padding(top = 8.dp, end = 8.dp)
                                .size(38.dp),
                        ) {
                            Icon(
                                imageVector = Icons.Outlined.Tune,
                                contentDescription = getString(R.string.settings_action),
                                modifier = Modifier.size(18.dp),
                            )
                        }

                        if (errMessage != null) {
                            Box(
                                modifier = Modifier
                                    .fillMaxSize()
                                    .background(MaterialTheme.colorScheme.background.copy(alpha = 0.94f))
                                    .padding(24.dp),
                                contentAlignment = Alignment.Center,
                            ) {
                                Column(
                                    horizontalAlignment = Alignment.CenterHorizontally,
                                    verticalArrangement = Arrangement.spacedBy(12.dp),
                                ) {
                                    Icon(
                                        imageVector = Icons.Outlined.CloudOff,
                                        contentDescription = null,
                                        modifier = Modifier.size(40.dp),
                                        tint = MaterialTheme.colorScheme.primary,
                                    )
                                    Text(
                                        text = getString(R.string.offline_title),
                                        style = MaterialTheme.typography.titleMedium,
                                    )
                                    Text(
                                        text = errMessage,
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    )
                                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                        Button(
                                            onClick = {
                                                connectionError = null
                                                retainedWebView?.loadUrl(originPolicy.primaryOrigin)
                                            }
                                        ) {
                                            Icon(Icons.Outlined.Refresh, contentDescription = null, modifier = Modifier.size(16.dp))
                                            Spacer(Modifier.size(6.dp))
                                            Text(getString(R.string.retry_action))
                                        }
                                        OutlinedButton(onClick = { settingsSheetOpen = true }) {
                                            Text(getString(R.string.settings_action))
                                        }
                                    }
                                }
                            }
                        }
                    }

                    if (settingsSheetOpen) {
                        ModalBottomSheet(onDismissRequest = { settingsSheetOpen = false }) {
                            CompanionSettingsContent(
                                trustedOrigin = originPolicy.primaryOrigin,
                                isConnectionError = errMessage != null,
                                media3ActiveTitle = playbackController.activeTitleSummary(),
                                vaultStatus = vaultStatus,
                                onRetryWeb = {
                                    settingsSheetOpen = false
                                    connectionError = null
                                    retainedWebView?.loadUrl(originPolicy.primaryOrigin)
                                },
                                onImportCredential = {
                                    launchCookieImportPicker(listOf("youtube.com")) {}
                                },
                                onUnlockVault = {
                                    lifecycleScope.launch { localCookieVault.unlock(this@MainActivity) }
                                },
                                onLockVault = {
                                    lifecycleScope.launch { localCookieVault.lock() }
                                },
                                onDeleteVault = {
                                    lifecycleScope.launch { localCookieVault.deleteVault() }
                                },
                                onToggleRemember = { checked ->
                                    lifecycleScope.launch { localCookieVault.setOptions(rememberOnDevice = checked, biometricEnabled = null) }
                                },
                                onToggleBiometric = { checked ->
                                    lifecycleScope.launch { localCookieVault.setOptions(rememberOnDevice = null, biometricEnabled = checked) }
                                },
                            )
                        }
                    }
                }
            }
        }
    }

    private fun createAttachedWebView(webViewClient: TmYoutubeWebViewClient): WebView {
        return TmYoutubeWebViewFactory.create(this, originPolicy, webViewClient).also { wv ->
            messageBridge.attachTo(wv)
        }
    }

    private fun recreateWebView() {
        val old = retainedWebView
        retainedWebView = null
        old?.let {
            (it.parent as? ViewGroup)?.removeView(it)
            it.destroy()
        }
        val webViewClient = TmYoutubeWebViewClient(
            originPolicy = originPolicy,
            onExternalUrl = { url -> TmYoutubeWebViewFactory.openExternalInCustomTabs(this, url) },
            onConnectionStateChanged = { isError, message ->
                connectionError = if (isError) {
                    message ?: getString(
                        if (originPolicy.isBundledLocal) R.string.bundled_load_failed else R.string.offline_subtitle
                    )
                } else {
                    null
                }
            },
            onRendererGone = { recreateWebView() },
            assetLoader = appAssetLoader,
        )
        retainedWebView = createAttachedWebView(webViewClient)
    }

    private fun launchCookieImportPicker(
        scopes: List<String>,
        onResult: (Result<VaultStatusSnapshot>) -> Unit,
    ) {
        pendingImportScope = scopes.ifEmpty { listOf("youtube.com") }
        pendingImportCallback = onResult
        safCookiePickerLauncher.launch(arrayOf("text/plain", "text/*"))
    }

    private fun requestNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val granted = ContextCompat.checkSelfPermission(
                this,
                Manifest.permission.POST_NOTIFICATIONS,
            ) == PackageManager.PERMISSION_GRANTED
            if (!granted) {
                notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
            }
        }
    }

    override fun onDestroy() {
        messageBridge.release()
        playbackController.release()
        localCookieVault.release()
        retainedWebView?.let { wv ->
            (wv.parent as? ViewGroup)?.removeView(wv)
            wv.destroy()
        }
        retainedWebView = null
        super.onDestroy()
    }
}
