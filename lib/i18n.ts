export type Locale = "en" | "vi";

export type AccentColorId =
  | "cobalt"
  | "emerald"
  | "violet"
  | "rose"
  | "amber"
  | "graphite";

export interface AccentColorOption {
  id: AccentColorId;
  swatchHex: string;
  label: Record<Locale, string>;
}

export const ACCENT_COLORS: AccentColorOption[] = [
  {
    id: "cobalt",
    swatchHex: "#2563eb",
    label: { en: "Cobalt", vi: "Xanh Cobalt" },
  },
  {
    id: "emerald",
    swatchHex: "#10b981",
    label: { en: "Emerald", vi: "Ngọc lục bảo" },
  },
  {
    id: "violet",
    swatchHex: "#7c3aed",
    label: { en: "Violet", vi: "Tím Violet" },
  },
  {
    id: "rose",
    swatchHex: "#e11d48",
    label: { en: "Rose", vi: "Đỏ Hoa Hồng" },
  },
  { id: "amber", swatchHex: "#d97706", label: { en: "Amber", vi: "Hổ phách" } },
  {
    id: "graphite",
    swatchHex: "#475569",
    label: { en: "Graphite", vi: "Xám Than" },
  },
];

export interface TranslationDictionary {
  nav: {
    workspace: string;
    toolsSystem: string;
    dashboard: string;
    mobileDashboard: string;
    home: string;
    youtube: string;
    downloads: string;
    library: string;
    storage: string;
    providers: string;
    settings: string;
  };
  common: {
    close: string;
    cancel: string;
    openDownloads: string;
    browseYouTube: string;
    exportedToDevice: string;
    filesCount: string;
    removeNamed: string;
    removedNamed: string;
    toggleNamed: string;
    clipboardUnavailable: string;
    routingSharedLink: string;
    processingSharedLink: string;
  };
  a11y: {
    primaryNav: string;
    mobileNav: string;
    playerControls: string;
    volume: string;
    loadingYoutube: string;
    youtubeCategories: string;
    clearSearch: string;
    quickNavigation: string;
  };
  header: {
    searchPlaceholder: string;
    offline: string;
    install: string;
    quickSettings: string;
    switchTheme: string;
    collapseSidebar: string;
    hideSidebar: string;
    showSidebar: string;
    account: string;
  };
  sidebarFooter: {
    privacy: string;
    terms: string;
    privacyTitle: string;
    privacyBody: string;
    termsTitle: string;
    termsBody: string;
  };
  settings: {
    title: string;
    subtitle: string;
    quickSettingsTitle: string;
    quickSettingsDesc: string;
    languageTitle: string;
    languageDesc: string;
    appearanceTitle: string;
    appearanceDesc: string;
    accentTitle: string;
    accentDesc: string;
    sidebarModeTitle: string;
    sidebarModeDesc: string;
    sidebarFull: string;
    sidebarIcon: string;
    sidebarHidden: string;
    sidebarDesktopOnly: string;
    densityTitle: string;
    densityDesc: string;
    compactDensity: string;
    light: string;
    dark: string;
    system: string;
    pwaTitle: string;
    pwaDesc: string;
    pwaStandalone: string;
    pwaReady: string;
    pwaManual: string;
    storageTitle: string;
    storageDesc: string;
    manageStorage: string;
    providersTitle: string;
    providersDesc: string;
    viewProviders: string;
    openFullSettings: string;
    backgroundAudioTitle: string;
    backgroundAudioSupported: string;
    backgroundAudioLimited: string;
    backgroundAudioUnsupported: string;
    mediaControlsAvailable: string;
    mediaControlsUnavailable: string;
    backgroundAudioHint: string;
  };
  pwa: {
    iosTitle: string;
    iosDesc: string;
    iosStep1: string;
    iosStep2: string;
    iosStep3: string;
    done: string;
    updateReady: string;
    reload: string;
  };
  google: {
    settingsCardTitle: string;
    settingsCardDesc: string;
    privacyNotice: string;
    identityLabel: string;
    youtubeScopeLabel: string;
    statusDisconnected: string;
    statusIdentityOnly: string;
    statusAuthorized: string;
    statusTokenExpired: string;
    statusPermissionDenied: string;
    statusLoading: string;
    statusOfflineCache: string;
    statusError: string;
    signInBtn: string;
    connectYoutubeBtn: string;
    reconnectBtn: string;
    refreshBtn: string;
    disconnectBtn: string;
    revokeBtn: string;
    clearCacheBtn: string;
    clearAllBtn: string;
    exportJsonBtn: string;
    consentPreviewTitle: string;
    consentPreviewBody: string;
    lastRefreshed: string;
    neverRefreshed: string;
    cachedOnDevice: string;
    offlineCopy: string;
    notConfiguredTitle: string;
    notConfiguredDesc: string;
    authDomainNote: string;
    clearConfirmTitle: string;
    clearConfirmDesc: string;
    clearConfirmAction: string;
    disconnectConfirmTitle: string;
    disconnectConfirmDesc: string;
    disconnectOnly: string;
    disconnectAndClear: string;
    homeSectionTitle: string;
    homeSectionDesc: string;
    homeTeaserDesc: string;
    openSettingsBtn: string;
    tabChannel: string;
    tabSubscriptions: string;
    tabPlaylists: string;
    tabUnsupported: string;
    subscribersLabel: string;
    videosLabel: string;
    viewsLabel: string;
    noChannelFound: string;
    noSubscriptions: string;
    noPlaylists: string;
    noPlaylistItems: string;
    backToPlaylists: string;
    openOnYoutube: string;
    loadMore: string;
    loading: string;
    unsupportedHistoryTitle: string;
    unsupportedHistoryBody: string;
    unsupportedFeedTitle: string;
    unsupportedFeedBody: string;
    localPlaybackNote: string;
    tokenExpiredBanner: string;
    exportSuccess: string;
    cacheCleared: string;
    disconnectedToast: string;
    revokedToast: string;
  };
  home: {
    title: string;
    subtitle: string;
    addAudio: string;
    newDownload: string;
    launcherTitle: string;
    launcherDesc: string;
    launcherPlaceholder: string;
    openAction: string;
    quickJump: string;
    localLibrary: string;
    providerPolicy: string;
    continueListening: string;
    continueWatching: string;
    continueWatchingDesc: string;
    savedLinks: string;
    savedLinksDesc: string;
    clearHistory: string;
    openMusic: string;
    audioEngineDesc: string;
    resume: string;
    pause: string;
    noActiveTrack: string;
    noActiveTrackDesc: string;
    browse: string;
    recentAudio: string;
    viewAll: string;
    noTracksYet: string;
    noTracksYetDesc: string;
    importAudio: string;
    recentDownloads: string;
    queue: string;
    noDownloadsYet: string;
    noDownloadsYetDesc: string;
    inspectUrl: string;
    storageAndBookmarks: string;
    manage: string;
    browserQuota: string;
    opfsMedia: string;
    persistent: string;
    standard: string;
    youtubeLinks: string;
    noYoutubeLinks: string;
  };
  youtube: {
    title: string;
    subtitle: string;
    isolatedBadge: string;
    isolatedLabel: string;
    noticeLabel: string;
    openOnYoutubeMusic: string;
    searchPlaceholder: string;
    searchWatch: string;
    backToYoutube: string;
    saveLink: string;
    saved: string;
    openInYoutube: string;
    moreVideos: string;
    moreActions: string;
    policyNotice: string;
    loading: string;
    emptyTitle: string;
    emptyDesc: string;
    errorTitle: string;
    errorDesc: string;
    watch: string;
    watchWithVideo: string;
    listen: string;
    listenAudioOnly: string;
    openTheater: string;
    listenPreparing: string;
    listenDownloading: string;
    listenError: string;
    exploreHeading: string;
    exploreDesc: string;
    resultsFor: string;
    loadMore: string;
    loadingMore: string;
    recentSearches: string;
    searchSuggestions: string;
    matchingVideos: string;
    noSuggestions: string;
    clearHistory: string;
    clearHistoryTitle: string;
    clearHistoryDesc: string;
    confirmClear: string;
    cancel: string;
    copyLink: string;
    share: string;
    linkCopied: string;
    removed: string;
    views: string;
    categoryAll: string;
    unavailableTitle: string;
    unavailableDesc: string;
    noticeApiKeyMissing: string;
    noticeApiUnconfigured: string;
    noticeCuratedFallback: string;
    noticeVideoUnavailable: string;
    madeForKidsNotice: string;
    notEmbeddableDesc: string;
    closeTheater: string;
  };
  music: {
    title: string;
    subtitle: string;
    importAudio: string;
    addUrl: string;
    podcasts: string;
    newPlaylist: string;
    tracksHeading: string;
    tracksDesc: string;
    filterPlaceholder: string;
    emptyTitle: string;
    emptyDesc: string;
    importFiles: string;
    explorePodcasts: string;
    play: string;
    pause: string;
    playNext: string;
    addToQueue: string;
    removeFromLibrary: string;
    allTracks: string;
    playPlaylist: string;
    deletePlaylist: string;
    removeFromPlaylist: string;
    playlistEmpty: string;
  };
  downloads: {
    title: string;
    subtitle: string;
    keepAwake: string;
    active: string;
    queuedPaused: string;
    storedInApp: string;
    needsAttention: string;
    inspectTitle: string;
    inspectDesc: string;
    urlPlaceholder: string;
    inspectBtn: string;
    inspectingBtn: string;
    batchModeLabel: string;
    batchModeVideo: string;
    batchModeAudio: string;
    formatVideoHint: string;
    formatAudioHint: string;
    concurrencyLabel: string;
    concurrencyHint: string;
    detectedLinks: string;
    clearInput: string;
    activeSlots: string;
    pauseAll: string;
    resumeAll: string;
    retryFailed: string;
    clearFinished: string;
    filterAll: string;
    filterActive: string;
    filterQueued: string;
    filterCompleted: string;
    filterFailed: string;
    queueAllBtn: string;
    queueingBtn: string;
    batchEmpty: string;
    singleFormatsTitle: string;
    singleInspectHint: string;
    singleFormatQueueBtn: string;
    singleFormatInspectBtn: string;
    singleFormatNoResults: string;
    singleFormatTypeVideo: string;
    singleFormatTypeAudio: string;
    singleFormatTypeMuxed: string;
    startOpfsDownload: string;
    queueTitle: string;
    queueDesc: string;
    emptyTitle: string;
    emptyDesc: string;
    saveToDevice: string;
    savedToDevice: string;
    jobDetails: string;
    cancelTransfer: string;
    deleteLocalFile: string;
    largeFileNotice: string;
    nativeHttpsOnly: string;
    nativeHttpError: string;
    nativeNotMedia: string;
    nativeBlockedHost: string;
    nativeStartFailed: string;
    nativeSavedHint: string;
    networkModeLabel: string;
    networkModeClientOnly: string;
    networkModeServerAssisted: string;
    networkModeClientOnlyHint: string;
    networkModeServerAssistedHint: string;
    networkModeServerUnconfiguredHint: string;
    networkModeConsentTitle: string;
    networkModeConsentDesc: string;
    networkModeConsentCancel: string;
    networkModeConsentConfirm: string;
    corsNote: string;
    methodLabel: string;
    methodDirectBrowser: string;
    methodClientExtractor: string;
    methodAndroidNative: string;
    methodServerAssisted: string;
    diagnosticsTitle: string;
    diagnosticsSourceHost: string;
    diagnosticsMethod: string;
    diagnosticsContentType: string;
    diagnosticsResume: string;
    diagnosticsStorage: string;
    diagnosticsErrorCode: string;
    diagnosticsNoValue: string;
    statusDownloading: string;
    statusMerging: string;
    statusInspecting: string;
    statusPaused: string;
    statusQueued: string;
    statusFailed: string;
    statusCanceled: string;
    statusBlocked: string;
    detailTitle: string;
    detailStatus: string;
    detailProvider: string;
    detailTransferred: string;
    detailUpdated: string;
    detailSourceUrl: string;
    detailOpfsKey: string;
    detailResumeValidators: string;
    deleteTitle: string;
    deleteDesc: string;
    deleteCancel: string;
    deleteConfirm: string;
    deleteDone: string;
    queueDoneToast: string;
    queueFailedToast: string;
    exportMissingToast: string;
    exportDoneToast: string;
    exportFailedToast: string;
    unableToQueue: string;
    loading: string;
    moreActions: string;
    decreaseConcurrency: string;
    increaseConcurrency: string;
  };
  library: {
    title: string;
    subtitle: string;
    searchPlaceholder: string;
    tabAudio: string;
    tabFiles: string;
    tabPlaylists: string;
    tabHistory: string;
    tabYoutube: string;
    updatedLabel: string;
    audioFallback: string;
    emptyAudioTitle: string;
    emptyAudioDesc: string;
    addAudio: string;
    emptyFilesTitle: string;
    emptyFilesDesc: string;
    emptyPlaylistsTitle: string;
    emptyPlaylistsDesc: string;
    deletePlaylistNamed: string;
    emptyHistoryTitle: string;
    emptyHistoryDesc: string;
    emptyYoutubeTitle: string;
    emptyYoutubeDesc: string;
  };
  player: {
    nowPlaying: string;
    minimize: string;
    fullscreen: string;
    exitFullscreen: string;
    switchToVideo: string;
    musicVisualizer: string;
    sleepTimer: string;
    sleepTimerActive: string;
    queue: string;
    playbackQueue: string;
    clearUpcoming: string;
    playbackBlocked: string;
    play: string;
    pause: string;
    close: string;
    retry: string;
    loadingPlayer: string;
    seekPosition: string;
    youtubeEmbed: string;
    localVideo: string;
  };
  video: {
    playerTitle: string;
    playVideo: string;
    isolatedNotice: string;
    fullscreen: string;
    exitFullscreen: string;
    listenAudioMode: string;
    qualityAuto: string;
    decodingSmooth: string;
    decodingSupported: string;
    decodingFallback: string;
  };
  providersRuntime: {
    runtimeTitle: string;
    runtimeDesc: string;
    runProbe: string;
    probing: string;
    webWorker: string;
    jspiSupport: string;
    opfsSupport: string;
    deviceMemory: string;
    wasmCeiling: string;
    supported: string;
    unavailable: string;
    complianceTitle: string;
    complianceDesc: string;
    matrixTitle: string;
    matrixDesc: string;
    workerCores: string;
    probeDone: string;
    probeFailed: string;
    clientEngine: string;
    clientEngineUnsupported: string;
    clientEngineIdle: string;
    clientEngineLoading: string;
    clientEngineReady: string;
    clientEngineFailed: string;
    managerTitle: string;
    managerDesc: string;
    cacheStateLabel: string;
    engineStateLabel: string;
    stateUnknown: string;
    stateChecking: string;
    stateNotPrepared: string;
    statePartial: string;
    stateDownloading: string;
    stateVerifying: string;
    stateReady: string;
    stateOutdated: string;
    stateRepairNeeded: string;
    stateFailed: string;
    stateUnsupported: string;
    prepareBtn: string;
    verifyBtn: string;
    updateBtn: string;
    repairBtn: string;
    cancelBtn: string;
    clearBtn: string;
    retryBtn: string;
    copyDiagnosticsBtn: string;
    diagnosticsCopied: string;
    clearConfirmTitle: string;
    clearConfirmDesc: string;
    clearConfirmAction: string;
    cancelAction: string;
    autoPrepareLabel: string;
    autoPrepareDesc: string;
    manifestVersionLabel: string;
    assetsValidLabel: string;
    storageUsedLabel: string;
    originStrategyLabel: string;
    originStrategyValue: string;
    downloadingPhase: string;
    verifyingPhase: string;
    offlineScopeNote: string;
    lastPreparedLabel: string;
    browserCapGroupTitle: string;
    browserCapSupported: string;
    browserCapUnsupported: string;
    engineGroupTitle: string;
    engineErrorCodeLabel: string;
    networkGroupTitle: string;
    networkModeClientOnly: string;
    networkModeServerAssisted: string;
    networkModeServerUnconfigured: string;
    proxyStatusLabel: string;
    proxyStatusConfigured: string;
    proxyStatusServerRoute: string;
    proxyStatusNotConfigured: string;
    proxyStatusInvalid: string;
    proxyOptionalHint: string;
    initEngineBtn: string;
    retryEngineBtn: string;
    recheckRuntimeBtn: string;
    viewDiagnosticsBtn: string;
    diagnosticsDialogTitle: string;
    diagnosticsDialogDesc: string;
    closeBtn: string;
  };
  cookieVault: {
    title: string;
    desc: string;
    statusNotConfigured: string;
    statusSessionOnly: string;
    statusSavedLocked: string;
    statusSavedUnlocked: string;
    statusNeedsAttention: string;
    modeLabel: string;
    modeSession: string;
    modeDevice: string;
    rowsLabel: string;
    domainsLabel: string;
    updatedLabel: string;
    never: string;
    engineLabel: string;
    lastResultLabel: string;
    lastResultSuccess: string;
    lastResultAuth: string;
    lastResultBot: string;
    lastResultNetwork: string;
    lastResultUnsupported: string;
    lastResultUnknown: string;
    proxyLabel: string;
    proxyHost: string;
    proxyTrustNotice: string;
    persistenceLabel: string;
    persistenceHint: string;
    storageUnavailableNote: string;
    importBtn: string;
    replaceBtn: string;
    unlockBtn: string;
    lockBtn: string;
    clearSessionBtn: string;
    deleteBtn: string;
    privacyNote: string;
    consentTitle: string;
    consentDesc: string;
    consentConfirm: string;
    cancelAction: string;
    deleteConfirmTitle: string;
    deleteConfirmDesc: string;
    deleteConfirmAction: string;
    importOk: string;
    importSessionOk: string;
    importDegraded: string;
    unlockOk: string;
    deleteOk: string;
    errorInvalid: string;
    errorNoDomains: string;
    errorLocked: string;
    errorDecrypt: string;
    errorStorage: string;
    errorQuota: string;
    errorAuthRequired: string;
    errorBotChallenge: string;
    errorProxy: string;
    errorUnsupported: string;
    errorGeneric: string;
    apkManagedLabel: string;
    apkManagedNotice: string;
  };
  storagePage: {
    estimatedTitle: string;
    estimatedDesc: string;
    persistentBadge: string;
    standardBadge: string;
    usageLabel: string;
    opfsMediaLabel: string;
    requestPersistent: string;
    clearTemp: string;
    clearAll: string;
    opfsFilesTitle: string;
    opfsFilesDesc: string;
    noFiles: string;
    backupTitle: string;
    backupDesc: string;
    exportBackup: string;
    importBackup: string;
    backupExportDone: string;
    backupImportDone: string;
    backupImportFailed: string;
    permissionGranted: string;
    permissionStandard: string;
    tempCleared: string;
    clearAllTitle: string;
    clearAllDesc: string;
    clearAllConfirm: string;
    allCleared: string;
  };
  nativeCompanion: {
    title: string;
    desc: string;
    badgeNative: string;
    badgeWeb: string;
    media3Label: string;
    media3Active: string;
    media3WebFallback: string;
    opfsNote: string;
    vaultTitle: string;
    vaultStatusNotConfigured: string;
    vaultStatusLocked: string;
    vaultStatusReady: string;
    vaultStatusNeedsReimport: string;
    rememberLabel: string;
    biometricLabel: string;
    rowsLabel: string;
    domainsLabel: string;
    importBtn: string;
    replaceBtn: string;
    unlockBtn: string;
    lockBtn: string;
    deleteBtn: string;
    webOnlyHint: string;
    privacyNote: string;
    credentialUseNote: string;
    openSettingsBtn: string;
    openSettingsDesc: string;
  };
}

export const TRANSLATIONS: Record<Locale, TranslationDictionary> = {
  en: {
    nav: {
      workspace: "Workspace",
      toolsSystem: "Tools & System",
      dashboard: "Dashboard",
      mobileDashboard: "Workspace",
      home: "Home",
      youtube: "YouTube",
      downloads: "Downloads",
      library: "Library",
      storage: "Storage",
      providers: "Providers",
      settings: "Settings",
    },
    common: {
      close: "Close",
      cancel: "Cancel",
      openDownloads: "Open Downloads",
      browseYouTube: "Browse YouTube",
      exportedToDevice: "Exported to device",
      filesCount: "{count} files",
      removeNamed: "Remove {name}",
      removedNamed: "Removed {name}",
      toggleNamed: "Toggle {name}",
      clipboardUnavailable: "Clipboard unavailable",
      routingSharedLink: "Routing shared media link...",
      processingSharedLink: "Processing shared link...",
    },
    a11y: {
      primaryNav: "Primary sidebar navigation",
      mobileNav: "Mobile bottom navigation",
      playerControls: "Unified media player controls",
      volume: "Volume",
      loadingYoutube: "Loading YouTube viewer...",
      youtubeCategories: "YouTube categories",
      clearSearch: "Clear search",
      quickNavigation: "Quick navigation and commands",
    },
    header: {
      searchPlaceholder: "Search or paste URL...",
      offline: "Offline",
      install: "Install",
      quickSettings: "Quick settings",
      switchTheme: "Switch theme",
      collapseSidebar: "Collapse to icons",
      hideSidebar: "Hide sidebar (Ctrl+B)",
      showSidebar: "Show sidebar menu",
      account: "Google account",
    },
    sidebarFooter: {
      privacy: "Privacy",
      terms: "Terms",
      privacyTitle: "Local-First Privacy",
      privacyBody:
        "Your audio library, playlists, OPFS downloaded files, and YouTube bookmarks stay strictly on your device in IndexedDB and Origin Private File System. No tracking cookies or personal telemetry are collected.",
      termsTitle: "Usage Terms & Compliance",
      termsBody:
        "YouTube videos play exclusively inside the official YouTube Embedded Player without downloading or background audio extraction. The transfer queue only handles direct user-permitted files, RSS podcasts, and non-DRM HLS streams.",
    },
    settings: {
      title: "Settings",
      subtitle:
        "Language, app colors, theme mode, PWA status, OPFS storage, and provider policies.",
      quickSettingsTitle: "Appearance & Language",
      quickSettingsDesc:
        "Customize interface language, theme, and accent color.",
      languageTitle: "Language",
      languageDesc: "Switch interface language between English and Vietnamese.",
      appearanceTitle: "Theme Mode",
      appearanceDesc: "Choose Light, Dark, or follow your operating system.",
      accentTitle: "App Accent Color",
      accentDesc:
        "Personalize primary buttons, active indicators, and focus rings.",
      sidebarModeTitle: "Sidebar Menu (Ctrl+B)",
      sidebarModeDesc:
        "Full labels, icon rail, or hidden. Ctrl+B or the sidebar toggle cycles all three.",
      sidebarFull: "Full",
      sidebarIcon: "Icon",
      sidebarHidden: "Hidden",
      sidebarDesktopOnly: "Desktop / Tablet",
      densityTitle: "Interface Density",
      densityDesc: "Use tighter spacing for dense lists and desktop workflows.",
      compactDensity: "Compact spacing mode",
      light: "Light",
      dark: "Dark",
      system: "System",
      pwaTitle: "PWA & Standalone Mode",
      pwaDesc:
        "Install TM Youtube on Android or Desktop for standalone navigation and offline shell.",
      pwaStandalone: "Running in standalone PWA mode",
      pwaReady: "Ready to install on this device",
      pwaManual:
        "Use browser menu → Add to Home Screen if prompt is unavailable",
      storageTitle: "Storage & OPFS Quota",
      storageDesc:
        "Inspect origin-private media storage, persistent quota status, and cleanup controls.",
      manageStorage: "Manage Storage",
      providersTitle: "Providers & Policy Registry",
      providersDesc:
        "Review enabled download adapters and YouTube compliance boundaries.",
      viewProviders: "View Providers",
      openFullSettings: "Open Full Settings Page",
      backgroundAudioTitle: "Background audio",
      backgroundAudioSupported: "Supported by this browser",
      backgroundAudioLimited: "Limited (media controls partially available)",
      backgroundAudioUnsupported: "Unavailable in this browser",
      mediaControlsAvailable: "Media controls: available",
      mediaControlsUnavailable: "Media controls: unavailable",
      backgroundAudioHint:
        "You can switch apps or lock your phone while audio is playing. Media controls appear when supported by your browser.",
    },
    pwa: {
      iosTitle: "Install TM Youtube on iOS",
      iosDesc:
        "Safari and Chrome on iOS install web apps from the Share menu so it launches full-screen from your Home Screen.",
      iosStep1: "Tap the Share icon on the browser toolbar.",
      iosStep2: "Scroll down and choose Add to Home Screen.",
      iosStep3: "Tap Add in the top-right corner to finish.",
      done: "Done",
      updateReady: "App update ready",
      reload: "Reload",
    },
    google: {
      settingsCardTitle: "Google Account & YouTube (Read-Only)",
      settingsCardDesc:
        "Optional sign-in to view your own channel, subscriptions, and accessible playlists locally on this device.",
      privacyNotice:
        "Account data and YouTube snapshots are stored only in this browser (IndexedDB). Access tokens remain strictly in memory and are never uploaded or persisted.",
      identityLabel: "Google account",
      youtubeScopeLabel: "YouTube account data",
      statusDisconnected: "Not connected",
      statusIdentityOnly: "Signed in (identity only)",
      statusAuthorized: "Read-only active (in-memory)",
      statusTokenExpired: "Access expired — reconnect to refresh",
      statusPermissionDenied: "YouTube read access declined",
      statusLoading: "Connecting...",
      statusOfflineCache: "Offline / cached copy",
      statusError: "Attention required",
      signInBtn: "Sign in with Google",
      connectYoutubeBtn: "Connect YouTube read-only",
      reconnectBtn: "Reconnect YouTube",
      refreshBtn: "Refresh Google data",
      disconnectBtn: "Disconnect",
      revokeBtn: "Disconnect & revoke permission",
      clearCacheBtn: "Clear cached Google data",
      clearAllBtn: "Clear all Google accounts",
      exportJsonBtn: "Export local JSON snapshot",
      consentPreviewTitle: "Before granting permission",
      consentPreviewBody:
        "TM-Youtube requests only the read-only scope (youtube.readonly) to list your channel, subscriptions, and playlists. It never writes, likes, subscribes, or deletes anything on YouTube.",
      lastRefreshed: "Last refreshed",
      neverRefreshed: "Not refreshed yet",
      cachedOnDevice: "Cached on this device",
      offlineCopy: "Offline / cached copy",
      notConfiguredTitle: "Firebase / Google env configuration missing",
      notConfiguredDesc:
        "Set NEXT_PUBLIC_FIREBASE_PROJECT_ID, NEXT_PUBLIC_FIREBASE_API_KEY, and NEXT_PUBLIC_FIREBASE_APP_ID in .env.local (or hosting env), add this domain to Authorized domains, and enable YouTube Data API v3.",
      authDomainNote: "Active auth handler",
      clearConfirmTitle: "Clear cached Google data on this device?",
      clearConfirmDesc:
        "Removes only Google profile, channel, subscription, and playlist snapshots from IndexedDB. Your OPFS media files, local playlists, local playback history, and WASM runtime cache remain untouched. This does not delete anything from your Google account.",
      clearConfirmAction: "Clear Google Cache",
      disconnectConfirmTitle: "Disconnect Google account?",
      disconnectConfirmDesc:
        "Clears active in-memory OAuth tokens and signs out on this device. Choose whether to keep or remove the local cached snapshots.",
      disconnectOnly: "Sign out (keep local cache)",
      disconnectAndClear: "Sign out & clear cache",
      homeSectionTitle: "YouTube Account Data",
      homeSectionDesc: "Read-only Google YouTube snapshot cached on this device.",
      homeTeaserDesc:
        "Optional: connect your Google account in Settings to view your channel, subscriptions, and playlists here.",
      openSettingsBtn: "Account Settings",
      tabChannel: "My Channel",
      tabSubscriptions: "Subscriptions",
      tabPlaylists: "My Playlists",
      tabUnsupported: "History & Feed Limits",
      subscribersLabel: "subscribers",
      videosLabel: "videos",
      viewsLabel: "views",
      noChannelFound: "No YouTube channel found on this Google account.",
      noSubscriptions: "This Google account has no visible subscriptions.",
      noPlaylists: "No accessible playlists found on this account.",
      noPlaylistItems: "This playlist has no visible videos.",
      backToPlaylists: "Back to playlists",
      openOnYoutube: "Open on YouTube",
      loadMore: "Load more",
      loading: "Loading YouTube account data...",
      unsupportedHistoryTitle: "Private Watch History & Watch Later",
      unsupportedHistoryBody:
        "YouTube does not expose private Watch History or the special Watch Later playlist through the standard YouTube Data API.",
      unsupportedFeedTitle: "Personalized YouTube Home Feed",
      unsupportedFeedBody:
        "Standard YouTube Data API does not return your personalized youtube.com Home recommendations. The Discover feed below shows public regional videos instead.",
      localPlaybackNote:
        "Note: 'Continue watching' above is strictly TM-Youtube playback history stored on this device, separate from your Google account.",
      tokenExpiredBanner:
        "Showing locally cached YouTube data. Temporary authorization expired on reload — reconnect when you want a fresh sync.",
      exportSuccess: "Local Google cache JSON exported",
      cacheCleared: "Cached Google data cleared on this device",
      disconnectedToast: "Signed out of Google on this device",
      revokedToast: "Disconnected and requested OAuth permission revocation",
    },
    home: {
      title: "Media Workspace",
      subtitle:
        "Official YouTube viewer, independent local music player, and resumable OPFS downloads.",
      addAudio: "Add Audio",
      newDownload: "New Download",
      launcherTitle: "Open Video, Stream, or Media URL",
      launcherDesc:
        "YouTube links open in the official player; paste one into Downloads to save the audio or video. Direct MP3/MP4, RSS feeds, and non-DRM HLS URLs open in Downloads.",
      launcherPlaceholder: "Search YouTube or paste a URL (https://...)",
      openAction: "Open",
      quickJump: "Quick jump:",
      localLibrary: "Local Library",
      providerPolicy: "Provider Policy",
      continueListening: "Continue Listening",
      continueWatching: "Continue watching",
      continueWatchingDesc: "Local history of YouTube videos opened in this app.",
      savedLinks: "Saved YouTube links",
      savedLinksDesc: "Bookmarks stored in this app.",
      clearHistory: "Clear history",
      openMusic: "Open Music",
      audioEngineDesc: "Independent local & podcast audio engine",
      resume: "Resume",
      pause: "Pause",
      noActiveTrack: "No active audio track",
      noActiveTrackDesc:
        "Import audio files or stream a podcast RSS enclosure.",
      browse: "Browse",
      recentAudio: "Recent Audio",
      viewAll: "View all",
      noTracksYet: "No local tracks yet",
      noTracksYetDesc:
        "Import audio files or download permitted audio to OPFS.",
      importAudio: "Import Audio",
      recentDownloads: "Recent Downloads",
      queue: "Queue",
      noDownloadsYet: "No downloads yet",
      noDownloadsYetDesc:
        "Inspect a direct media URL, podcast feed, or non-DRM HLS playlist.",
      inspectUrl: "Inspect URL",
      storageAndBookmarks: "Storage & Bookmarks",
      manage: "Manage",
      browserQuota: "Browser Quota (est.)",
      opfsMedia: "OPFS media",
      persistent: "Persistent",
      standard: "Standard",
      youtubeLinks: "YouTube Watch Links",
      noYoutubeLinks:
        "Saved YouTube watch links appear here and open only in the official player.",
    },
    youtube: {
      title: "YouTube",
      subtitle:
        "Discover videos, watch them in the official player, or listen to the audio in-app.",
      isolatedBadge: "Isolated from the download queue",
      isolatedLabel: "Isolation policy",
      noticeLabel: "Data source notice",
      openOnYoutubeMusic: "Open in YouTube Music",
      searchPlaceholder:
        "Search YouTube videos or paste a youtube.com / youtu.be link...",
      searchWatch: "Search / Watch",
      backToYoutube: "Back to YouTube",
      saveLink: "Save link",
      saved: "Saved",
      openInYoutube: "Open in YouTube",
      moreVideos: "More Official Videos",
      moreActions: "More actions",
      policyNotice:
        "Watch plays inside the official YouTube IFrame Player. Listen streams audio directly in your browser without downloading to OPFS or IndexedDB; the download queue never accepts YouTube links.",
      loading: "Loading YouTube viewer...",
      emptyTitle: "No matching YouTube videos",
      emptyDesc:
        "Try another search query or paste a full YouTube URL to watch directly.",
      errorTitle: "Unable to load YouTube results",
      errorDesc:
        "Check your network connection or paste a direct YouTube video link above.",
      watch: "Watch",
      watchWithVideo: "Watch (with video)",
      listen: "Listen",
      listenAudioOnly: "Listen (audio only)",
      openTheater: "Open video view",
      listenPreparing: "Preparing the audio stream...",
      listenDownloading: "Connecting audio stream...",
      listenError: "Could not start audio playback",
      exploreHeading: "Popular in your region",
      exploreDesc: "Public videos from the YouTube Data API, not personalized recommendations.",
      resultsFor: "Results for",
      loadMore: "Load more",
      loadingMore: "Loading...",
      recentSearches: "Recent searches",
      searchSuggestions: "Search suggestions",
      matchingVideos: "Matching videos",
      noSuggestions: "No matching suggestions",
      clearHistory: "Clear history",
      clearHistoryTitle: "Clear recent searches?",
      clearHistoryDesc:
        "This removes the search terms saved in this browser. It does not affect bookmarks saved in the app.",
      confirmClear: "Clear",
      cancel: "Cancel",
      copyLink: "Copy link",
      share: "Share",
      linkCopied: "Link copied",
      removed: "Removed",
      views: "views",
      categoryAll: "All",
      unavailableTitle: "Video unavailable",
      unavailableDesc:
        "This video may be private, removed, or not embeddable. Try another video.",
      noticeApiKeyMissing:
        "Live YouTube search is not configured on this server. Showing a fixed set of official YouTube videos; paste any YouTube link or video ID to open it in the official player.",
      noticeApiUnconfigured:
        "This app build has no YouTube metadata service configured. Search and home lists stay empty; paste any YouTube link or video ID to open it in the official player.",
      noticeCuratedFallback:
        "YouTube Data API is unavailable right now. Showing a fixed set of official YouTube videos; paste any YouTube link or video ID to open it in the official player.",
      noticeVideoUnavailable:
        "Metadata for this video is unavailable. The official embedded player below may still work.",
      madeForKidsNotice:
        "This video is marked Made for Kids. It plays in the privacy-enhanced embed and is not added to local watch history.",
      notEmbeddableDesc:
        "The owner does not allow this video to be embedded. Open it on YouTube to watch.",
      closeTheater: "Close player",
    },
    music: {
      title: "Music & Podcasts",
      subtitle:
        "Persistent local audio, OPFS downloads, direct permitted streams, and podcast feeds.",
      importAudio: "Import Audio",
      addUrl: "Add URL",
      podcasts: "Podcasts",
      newPlaylist: "New Playlist",
      tracksHeading: "Audio Tracks",
      tracksDesc:
        "Playback continues across route navigation and supports lock-screen Media Session controls.",
      filterPlaceholder: "Filter tracks...",
      emptyTitle: "No audio tracks in your Music library",
      emptyDesc:
        "Import MP3/M4A/FLAC/WAV files from your device, add a permitted audio URL, or subscribe to a Podcast RSS feed.",
      importFiles: "Import Files",
      explorePodcasts: "Explore Podcasts",
      play: "Play",
      pause: "Pause",
      playNext: "Play next",
      addToQueue: "Add to queue",
      removeFromLibrary: "Remove from library",
      allTracks: "All tracks",
      playPlaylist: "Play playlist",
      deletePlaylist: "Delete playlist",
      removeFromPlaylist: "Remove from playlist",
      playlistEmpty: "This playlist has no tracks yet.",
    },
    downloads: {
      title: "Downloads & OPFS Queue",
      subtitle:
        "Foreground resumable downloads streamed chunk-by-chunk into private OPFS storage.",
      keepAwake: "Keep screen awake",
      active: "Active",
      queuedPaused: "Queued / Paused",
      storedInApp: "Stored in app",
      needsAttention: "Needs attention",
      inspectTitle: "Inspect Permitted Media URL",
      inspectDesc:
        "YouTube links, CORS-enabled direct files (MP3/MP4/WebM), Podcast RSS feeds, and public non-DRM HLS playlists. YouTube extraction needs a browser with JSPI or a Node 25+ server, and may ask for the Cookie Vault on flagged networks.",
      urlPlaceholder: "https://example.com/episode.mp3 or a direct .m3u8 / .xml URL",
      inspectBtn: "Inspect URL",
      inspectingBtn: "Inspecting...",
      batchModeLabel: "Format for all links",
      batchModeVideo: "Video best",
      batchModeAudio: "Audio best",
      formatVideoHint: "Video + audio, merged into one file.",
      formatAudioHint: "Audio only file.",
      concurrencyLabel: "Parallel downloads (1–10)",
      concurrencyHint: "Simultaneous files",
      detectedLinks: "unique links",
      clearInput: "Clear links",
      activeSlots: "Active slots",
      pauseAll: "Pause all",
      resumeAll: "Resume all",
      retryFailed: "Retry failed",
      clearFinished: "Clear failed/canceled",
      filterAll: "All",
      filterActive: "Active",
      filterQueued: "Queued",
      filterCompleted: "Completed",
      filterFailed: "Failed",
      queueAllBtn: "Inspect & queue all",
      queueingBtn: "Inspecting & queueing...",
      batchEmpty: "Add at least one URL.",
      singleFormatsTitle: "Available formats",
      singleInspectHint: "Pick a format below before queueing",
      singleFormatQueueBtn: "Queue selected format",
      singleFormatInspectBtn: "Inspect formats",
      singleFormatNoResults: "No downloadable formats found for this URL.",
      singleFormatTypeVideo: "Video",
      singleFormatTypeAudio: "Audio",
      singleFormatTypeMuxed: "Video + Audio",
      startOpfsDownload: "Start OPFS Download",
      queueTitle: "Transfer Queue",
      queueDesc:
        "Files stored in OPFS remain private to the app until you choose Save to device.",
      emptyTitle: "No download tasks yet",
      emptyDesc:
        "Paste one or more permitted media URLs above (one per line) to inspect formats and stream directly into OPFS.",
      saveToDevice: "Save to device",
      savedToDevice: "Saved to device",
      jobDetails: "Job details",
      cancelTransfer: "Cancel transfer",
      deleteLocalFile: "Delete local file",
      largeFileNotice:
        "Large file exceeds mobile in-browser WASM ceiling; direct OPFS stream and device export remain supported.",
      nativeHttpsOnly: "Only https links can be downloaded on the device.",
      nativeHttpError: "The remote server returned an error for this file.",
      nativeNotMedia: "This URL is a web page, not a media file.",
      nativeBlockedHost: "YouTube links need the extractor; they cannot be copied directly.",
      nativeStartFailed: "The device download could not start.",
      nativeSavedHint: "The file is in the device Downloads folder.",
      networkModeLabel: "Download network mode",
      networkModeClientOnly: "Client-only",
      networkModeServerAssisted: "Server-assisted",
      networkModeClientOnlyHint:
        "Media bytes go from the source to this device. No server route is called.",
      networkModeServerAssistedHint:
        "Server routes may relay media. Use only when you accept that traffic.",
      networkModeServerUnconfiguredHint:
        "Server-assisted mode is unavailable in this build because no API or proxy origin is configured.",
      networkModeConsentTitle: "Enable Server-assisted mode?",
      networkModeConsentDesc:
        "When enabled, inspection or downloads that cannot run locally may pass through the configured server/proxy. That uses server bandwidth, allows the operator to see request metadata (such as target URL and IP), and should never be used with private cookies or signed credentials you do not want relayed. You can switch back to Client-only at any time.",
      networkModeConsentCancel: "Stay Client-only",
      networkModeConsentConfirm: "Enable Server-assisted",
      corsNote:
        "Direct browser download needs permission from the publisher (CORS). Changing hosting will not grant CORS access for blocked origins.",
      methodLabel: "Method",
      methodDirectBrowser: "Direct browser download",
      methodClientExtractor: "Client extractor",
      methodAndroidNative: "Android native",
      methodServerAssisted: "Server-assisted",
      diagnosticsTitle: "Diagnostics",
      diagnosticsSourceHost: "Source host",
      diagnosticsMethod: "Method",
      diagnosticsContentType: "Content-Type",
      diagnosticsResume: "Resume (Range)",
      diagnosticsStorage: "Local storage (OPFS)",
      diagnosticsErrorCode: "Last error code",
      diagnosticsNoValue: "Not available",
      statusDownloading: "Downloading",
      statusMerging: "Merging",
      statusInspecting: "Inspecting",
      statusPaused: "Paused",
      statusQueued: "Queued",
      statusFailed: "Failed",
      statusCanceled: "Canceled",
      statusBlocked: "Blocked",
      detailTitle: "Transfer details",
      detailStatus: "Status",
      detailProvider: "Provider",
      detailTransferred: "Transferred",
      detailUpdated: "Updated",
      detailSourceUrl: "Source URL",
      detailOpfsKey: "OPFS key",
      detailResumeValidators: "Resume validators",
      deleteTitle: "Delete local file and job record?",
      deleteDesc:
        "This removes “{name}” from OPFS app storage and clears the download entry. Files already saved to your device Downloads folder are not affected.",
      deleteCancel: "Cancel",
      deleteConfirm: "Delete file",
      deleteDone: "Deleted local OPFS file",
      queueDoneToast: "Queued {count} download(s)",
      queueFailedToast: "{count} link(s) could not be queued",
      exportMissingToast: "OPFS file not found in local app storage.",
      exportDoneToast: "Saved “{name}” to device",
      exportFailedToast: "Unable to export file to device",
      unableToQueue: "Unable to queue download",
      loading: "Loading downloads...",
      moreActions: "More actions for {name}",
      decreaseConcurrency: "Decrease parallel downloads",
      increaseConcurrency: "Increase parallel downloads",
    },
    library: {
      title: "Library",
      subtitle:
        "Local audio, OPFS files, playlists, listening history, and separate YouTube watch links.",
      searchPlaceholder: "Search library...",
      tabAudio: "Audio",
      tabFiles: "OPFS Files",
      tabPlaylists: "Playlists",
      tabHistory: "History",
      tabYoutube: "Saved YouTube Links",
      updatedLabel: "Updated",
      audioFallback: "Audio",
      emptyAudioTitle: "No local audio tracks",
      emptyAudioDesc:
        "Downloaded audio and listened YouTube tracks appear here.",
      addAudio: "Add audio",
      emptyFilesTitle: "No completed OPFS files",
      emptyFilesDesc:
        "Completed downloads stored inside the app appear here for playback or export.",
      emptyPlaylistsTitle: "No playlists created",
      emptyPlaylistsDesc: "Playlists you build appear here.",
      deletePlaylistNamed: "Delete playlist {name}",
      emptyHistoryTitle: "No listening history yet",
      emptyHistoryDesc:
        "Tracks you play in Music or Podcasts will appear here.",
      emptyYoutubeTitle: "No saved YouTube watch links",
      emptyYoutubeDesc:
        "Save videos from the YouTube watch page to revisit them in the official player.",
    },
    player: {
      nowPlaying: "Now Playing",
      minimize: "Minimize",
      fullscreen: "Fullscreen",
      exitFullscreen: "Exit fullscreen",
      switchToVideo: "Video mode",
      musicVisualizer: "Audio visualizer",
      sleepTimer: "Sleep timer",
      sleepTimerActive: "Sleep timer active",
      queue: "Queue",
      playbackQueue: "Playback Queue",
      clearUpcoming: "Clear upcoming",
      playbackBlocked: "Playback was blocked by the browser.",
      play: "Play",
      pause: "Pause",
      close: "Close",
      retry: "Retry",
      loadingPlayer: "Preparing player...",
      seekPosition: "Seek playback position",
      youtubeEmbed: "YouTube Player",
      localVideo: "Local Video",
    },
    video: {
      playerTitle: "Media Modal Player",
      playVideo: "Play Video",
      isolatedNotice:
        "App-owned local OPFS & non-DRM HLS playback (strictly separate from YouTube).",
      fullscreen: "Fullscreen",
      exitFullscreen: "Exit fullscreen",
      listenAudioMode: "Audio mode",
      qualityAuto: "Auto",
      decodingSmooth: "Hardware / Smooth decode",
      decodingSupported: "Supported codec",
      decodingFallback: "Fallback decode",
    },
    providersRuntime: {
      runtimeTitle: "Worker RPC & JSPI Runtime Guardrails",
      runtimeDesc:
        "Feature-detected browser capabilities for isolated Dedicated Workers and mobile WASM memory limits.",
      runProbe: "Run Worker Probe",
      probing: "Probing...",
      webWorker: "Dedicated Web Worker",
      jspiSupport: "WebAssembly JSPI (Suspending)",
      opfsSupport: "OPFS Direct Storage",
      deviceMemory: "Device Memory Hint",
      wasmCeiling: "Safe WASM Size Limit",
      supported: "Supported",
      unavailable: "Unavailable",
      complianceTitle: "Optional WASM License & Isolation Gate",
      complianceDesc:
        "yt-dlp runs in a Dedicated Worker inside this tab (Pyodide + ffmpeg.wasm); the server route is only a fallback for older browsers.",
      matrixTitle: "Capability & Compliance Matrix",
      matrixDesc: "Every download adapter is capability-scoped and policy-gated.",
      workerCores: "Worker Cores",
      probeDone: "Worker RPC probe completed",
      probeFailed: "Worker probe failed",
      clientEngine: "In-browser yt-dlp engine",
      clientEngineUnsupported: "Not supported",
      clientEngineIdle: "Not initialized yet",
      clientEngineLoading: "Initializing worker...",
      clientEngineReady: "Loaded in worker",
      clientEngineFailed: "Initialization failed",
      managerTitle: "Offline WASM Runtime Cache",
      managerDesc:
        "Manage the local cache for self-hosted yt-dlp-wasm modules plus CORS-verified Pyodide & FFmpeg core binaries (~43 MB).",
      cacheStateLabel: "Runtime cache",
      engineStateLabel: "Worker engine",
      stateUnknown: "Unknown",
      stateChecking: "Checking...",
      stateNotPrepared: "Not prepared",
      statePartial: "Partially cached",
      stateDownloading: "Downloading assets...",
      stateVerifying: "Verifying integrity...",
      stateReady: "Ready & verified",
      stateOutdated: "Update available",
      stateRepairNeeded: "Needs repair",
      stateFailed: "Failed",
      stateUnsupported: "Unsupported",
      prepareBtn: "Prepare Download Engine",
      verifyBtn: "Check / Verify",
      updateBtn: "Update Runtime",
      repairBtn: "Repair Cache",
      cancelBtn: "Cancel",
      clearBtn: "Clear Runtime Cache",
      retryBtn: "Retry",
      copyDiagnosticsBtn: "Copy Diagnostics",
      diagnosticsCopied: "Sanitized runtime diagnostics copied",
      clearConfirmTitle: "Clear cached WASM runtime?",
      clearConfirmDesc:
        "This removes only cached yt-dlp-wasm, Pyodide, and FFmpeg runtime assets (~43 MB). Your downloaded OPFS media files, playlists, and listening history stay untouched.",
      clearConfirmAction: "Clear Runtime Cache",
      cancelAction: "Cancel",
      autoPrepareLabel: "Auto-prepare on supported networks",
      autoPrepareDesc:
        "Off by default to save mobile data. Skips automatically when Data Saver is enabled.",
      manifestVersionLabel: "Runtime / Manifest",
      assetsValidLabel: "Verified required assets",
      storageUsedLabel: "Cache footprint",
      originStrategyLabel: "Asset strategy",
      originStrategyValue: "Self-hosted vendor (SHA-256) + CORS CDN",
      downloadingPhase: "Downloading runtime",
      verifyingPhase: "Verifying & promoting cache",
      offlineScopeNote:
        "Preparing caches the JS/WASM runtime locally for faster startup and offline worker initialization. Downloading new online videos still requires network access.",
      lastPreparedLabel: "Last verified",
      browserCapGroupTitle: "Browser Capability",
      browserCapSupported: "JSPI Supported",
      browserCapUnsupported: "JSPI Not Supported",
      engineGroupTitle: "Engine Status",
      engineErrorCodeLabel: "Error code",
      networkGroupTitle: "Network Mode",
      networkModeClientOnly: "Client-only",
      networkModeServerAssisted: "Server-assisted",
      networkModeServerUnconfigured: "Server-assisted (not configured)",
      proxyStatusLabel: "CORS proxy",
      proxyStatusConfigured: "Configured",
      proxyStatusServerRoute: "Same-origin server route",
      proxyStatusNotConfigured: "Not configured",
      proxyStatusInvalid: "Invalid URL",
      proxyOptionalHint:
        "Engine initializes without a proxy for CORS-enabled origins; sites that block cross-origin browser reads still require a user-operated CORS proxy.",
      initEngineBtn: "Initialize Engine",
      retryEngineBtn: "Retry Engine Init",
      recheckRuntimeBtn: "Recheck runtime",
      viewDiagnosticsBtn: "View Diagnostics",
      diagnosticsDialogTitle: "Sanitized Runtime Diagnostics",
      diagnosticsDialogDesc:
        "Browser capability, engine initialization state, network mode, and asset metadata. Cookies, proxy keys, auth tokens, and signed query strings are never included.",
      closeBtn: "Close",
    },
    cookieVault: {
      title: "YouTube Authentication (Local Cookie Vault)",
      desc: "Import a Netscape cookies.txt exported from a browser where you are signed in to YouTube. Cookies are filtered to YouTube/Google domains, encrypted with a device key, and used only by the in-browser extractor.",
      statusNotConfigured: "Not configured",
      statusSessionOnly: "Session only",
      statusSavedLocked: "Saved & locked",
      statusSavedUnlocked: "Saved & unlocked",
      statusNeedsAttention: "Needs attention",
      modeLabel: "Persistence",
      modeSession: "This session only",
      modeDevice: "Encrypted on this device",
      rowsLabel: "Accepted cookie rows",
      domainsLabel: "Eligible domains",
      updatedLabel: "Last import",
      never: "Never",
      engineLabel: "Extractor engine",
      lastResultLabel: "Last extractor result",
      lastResultSuccess: "Success",
      lastResultAuth: "Sign-in required",
      lastResultBot: "Bot challenge",
      lastResultNetwork: "Network / proxy error",
      lastResultUnsupported: "Unsupported browser",
      lastResultUnknown: "Not run yet",
      proxyLabel: "Network trust boundary",
      proxyHost: "Proxy host",
      proxyTrustNotice:
        "The in-browser extractor sends requests through this same-origin proxy, so cookies leave this device on the way to YouTube. The proxy operator can see the session. Only import cookies on a device and network you trust.",
      persistenceLabel: "Save encrypted on this device",
      persistenceHint:
        "Off by default: cookies live in memory and disappear when this tab closes. Turning this on stores only AES-GCM ciphertext in IndexedDB, but you will still need to unlock it after a reload.",
      storageUnavailableNote:
        "This browser cannot store an encrypted vault here, so imports stay in memory for this session only.",
      importBtn: "Import cookies.txt",
      replaceBtn: "Replace cookies",
      unlockBtn: "Unlock",
      lockBtn: "Lock",
      clearSessionBtn: "Clear session cookies",
      deleteBtn: "Delete saved vault",
      privacyNote:
        "The vault is separate from your Google sign-in: signing out of Google does not delete it, and the vault never uses OAuth tokens. Delete removes the encrypted record and closes the in-memory engine. Support bundles and diagnostics never include cookie data.",
      consentTitle: "Save encrypted cookies on this device?",
      consentDesc:
        "Only the filtered YouTube/Google cookies are encrypted with a non-extractable AES-GCM key stored in this browser. Anyone with access to this browser profile, device malware, or a successful XSS on this origin could still use the session. You can delete it at any time.",
      consentConfirm: "Encrypt & save",
      cancelAction: "Cancel",
      deleteConfirmTitle: "Delete the saved cookie vault?",
      deleteConfirmDesc:
        "This removes the encrypted record and the device key, and closes the in-memory extractor. Downloads, playlists, listening history, and Google account data are not affected.",
      deleteConfirmAction: "Delete vault",
      importOk: "Cookies validated and encrypted on this device",
      importSessionOk: "Cookies validated for this session only",
      importDegraded:
        "This browser could not persist the encryption key, so the cookies were kept in memory for this session only",
      unlockOk: "Cookie vault unlocked",
      deleteOk: "Cookie vault deleted",
      errorInvalid: "That file is not a valid Netscape cookies.txt export.",
      errorNoDomains: "No YouTube or Google cookies were found in that file.",
      errorLocked: "The saved vault is locked. Unlock it before extracting.",
      errorDecrypt: "The saved vault could not be decrypted. Import the cookies again.",
      errorStorage: "The saved encryption key is unavailable. Import the cookies again.",
      errorQuota: "The browser is out of storage quota, so the encrypted vault was not saved.",
      errorAuthRequired: "YouTube asked for a sign-in. The cookies may be missing, expired, or invalid.",
      errorBotChallenge:
        "YouTube returned a bot challenge. This can happen even with valid cookies when the network or proxy IP is flagged.",
      errorProxy: "The extraction proxy is unreachable or untrusted.",
      errorUnsupported: "This browser cannot run the in-browser extractor.",
      errorGeneric: "The cookie vault operation failed.",
      apkManagedLabel: "Managed by Android",
      apkManagedNotice:
        "Inside the Android app the extractor uses the native AndroidKeyStore vault only. Import, unlock, lock and delete cookies in the Android companion card on this page. The browser vault stays separate and is not read here.",
    },
    storagePage: {
      estimatedTitle: "Estimated Browser Storage",
      estimatedDesc:
        "OPFS and IndexedDB share your browser’s origin storage quota.",
      persistentBadge: "Persistent Storage Granted",
      standardBadge: "Standard Evictable Quota",
      usageLabel: "Estimated usage / quota",
      opfsMediaLabel: "OPFS media files",
      requestPersistent: "Request Persistent Storage",
      clearTemp: "Clear Temporary Fragments",
      clearAll: "Clear All App Data",
      opfsFilesTitle: "OPFS Files",
      opfsFilesDesc: "Private files managed by the origin file system.",
      noFiles: "No OPFS files currently stored.",
      backupTitle: "Local Backup",
      backupDesc:
        "Export your library, playlists, history, bookmarks and settings as one JSON file. Media files and credentials are not included. Use it to move data between the web app and the Android APK, because each origin keeps its own storage.",
      exportBackup: "Export Backup",
      importBackup: "Import Backup",
      backupExportDone: "Backup file saved",
      backupImportDone: "Import finished: {count} row(s) written",
      backupImportFailed: "This file could not be imported",
      permissionGranted: "Persistent storage granted by browser",
      permissionStandard: "Browser kept standard quota management",
      tempCleared: "Cleared temporary OPFS fragments",
      clearAllTitle: "Clear all OPFS files and local metadata?",
      clearAllDesc:
        "This deletes all OPFS media files, download records, local tracks, playlists, and history stored inside tm-youtube. Files already exported to your device Downloads folder remain untouched.",
      clearAllConfirm: "Clear everything",
      allCleared: "Cleared all local app storage",
    },
    nativeCompanion: {
      title: "Android Native Companion & Media3",
      desc: "Detects the signed Android APK shell to offload permitted HTTP/HLS audio to AndroidX Media3 background playback and manage the AndroidKeyStore credential vault.",
      badgeNative: "Android APK Companion",
      badgeWeb: "PWA / Browser Mode",
      media3Label: "Background Audio Engine",
      media3Active: "AndroidX Media3 Foreground Service active",
      media3WebFallback: "Standard Web Audio engine",
      opfsNote:
        "Permitted HTTPS/HLS streams route through Media3; local OPFS files stay on the Web Audio layer, and YouTube Watch stays in the official IFrame player.",
      vaultTitle: "Native AndroidKeyStore Credential Vault",
      vaultStatusNotConfigured: "Not configured",
      vaultStatusLocked: "Encrypted & locked",
      vaultStatusReady: "Unlocked in memory",
      vaultStatusNeedsReimport: "Re-import required",
      rememberLabel: "Remember encrypted on device",
      biometricLabel: "Unlock with Fingerprint / Screen Lock",
      rowsLabel: "Imported rows",
      domainsLabel: "Matched domains",
      importBtn: "Import cookies.txt (Android SAF)",
      replaceBtn: "Replace cookies.txt",
      unlockBtn: "Unlock Vault",
      lockBtn: "Lock Vault",
      deleteBtn: "Delete Native Vault",
      webOnlyHint:
        "Native Media3 background controls and AndroidKeyStore hardware encryption activate automatically when running inside the TM-Youtube Android Companion APK.",
      privacyNote:
        "AES-256-GCM keys reside in AndroidKeyStore and ciphertext is excluded from cloud backups. Raw cookie strings never enter Web storage or logs.",
      credentialUseNote:
        "Extraction uses this vault only. A jar is released to the extractor after you unlock it here, and it is kept in the extractor memory only. JavaScript memory is not isolated hardware, and the proxy operator may see the cookies. Unlock is always your action; extraction never opens a biometric prompt.",
      openSettingsBtn: "Open Companion settings",
      openSettingsDesc:
        "App version, web shell status and a button to reload the bundled web page.",
    },
  },
  vi: {
    nav: {
      workspace: "Không gian chính",
      toolsSystem: "Công cụ & Hệ thống",
      dashboard: "Bảng điều khiển",
      mobileDashboard: "Tổng quan",
      home: "Trang chủ",
      youtube: "YouTube",
      downloads: "Tải xuống",
      library: "Thư viện",
      storage: "Lưu trữ",
      providers: "Nguồn cấp",
      settings: "Cài đặt",
    },
    common: {
      close: "Đóng",
      cancel: "Hủy",
      openDownloads: "Mở Tải xuống",
      browseYouTube: "Duyệt YouTube",
      exportedToDevice: "Đã xuất ra thiết bị",
      filesCount: "{count} tệp",
      removeNamed: "Xóa {name}",
      removedNamed: "Đã xóa {name}",
      toggleNamed: "Bật/tắt {name}",
      clipboardUnavailable: "Không dùng được bộ nhớ tạm",
      routingSharedLink: "Đang chuyển liên kết chia sẻ...",
      processingSharedLink: "Đang xử lý liên kết chia sẻ...",
    },
    a11y: {
      primaryNav: "Điều hướng thanh bên chính",
      mobileNav: "Điều hướng dưới cùng trên di động",
      playerControls: "Bảng điều khiển trình phát hợp nhất",
      volume: "Âm lượng",
      loadingYoutube: "Đang tải trình xem YouTube...",
      youtubeCategories: "Danh mục YouTube",
      clearSearch: "Xóa tìm kiếm",
      quickNavigation: "Điều hướng nhanh và lệnh",
    },
    header: {
      searchPlaceholder: "Tìm kiếm hoặc dán URL...",
      offline: "Ngoại tuyến",
      install: "Cài đặt App",
      quickSettings: "Cài đặt nhanh",
      switchTheme: "Đổi giao diện",
      collapseSidebar: "Thu gọn thành icon",
      hideSidebar: "Ẩn thanh bên (Ctrl+B)",
      showSidebar: "Hiện thanh điều hướng",
      account: "Tài khoản Google",
    },
    sidebarFooter: {
      privacy: "Bảo mật",
      terms: "Điều khoản",
      privacyTitle: "Bảo mật dữ liệu cục bộ",
      privacyBody:
        "Thư viện nhạc, playlist, file tải trong OPFS và link YouTube đã lưu đều nằm hoàn toàn trên thiết bị của bạn (IndexedDB và Origin Private File System). Ứng dụng không theo dõi hay thu thập dữ liệu cá nhân.",
      termsTitle: "Điều khoản sử dụng & Tuân thủ",
      termsBody:
        "Video YouTube chỉ phát qua Trình phát nhúng YouTube chính thức, không tải về hay tách âm thanh nền. Hàng đợi tải xuống chỉ hỗ trợ tệp được cấp phép trực tiếp, RSS Podcast và luồng HLS không DRM.",
    },
    settings: {
      title: "Cài đặt",
      subtitle:
        "Ngôn ngữ, màu sắc ứng dụng, chế độ sáng/tối, trạng thái PWA, OPFS và nguồn phát.",
      quickSettingsTitle: "Giao diện & Ngôn ngữ",
      quickSettingsDesc:
        "Tùy chỉnh ngôn ngữ hiển thị, chế độ màu và màu nhấn chủ đạo.",
      languageTitle: "Ngôn ngữ (i18n)",
      languageDesc:
        "Chuyển đổi ngôn ngữ giao diện giữa Tiếng Anh và Tiếng Việt.",
      appearanceTitle: "Chế độ hiển thị",
      appearanceDesc: "Chọn Sáng, Tối hoặc tự động theo hệ điều hành.",
      accentTitle: "Màu chủ đạo ứng dụng",
      accentDesc:
        "Cá nhân hóa màu nút chính, trạng thái đang chọn và đường viền focus.",
      sidebarModeTitle: "Thanh điều hướng bên (Ctrl+B)",
      sidebarModeDesc:
        "Hiển thị đầy đủ, thu gọn dạng icon hoặc ẩn hoàn toàn. Nhấn Ctrl+B hoặc nút thu gọn để xoay vòng 3 chế độ.",
      sidebarFull: "Đầy đủ",
      sidebarIcon: "Icon",
      sidebarHidden: "Ẩn hẳn",
      sidebarDesktopOnly: "Máy tính / Máy tính bảng",
      densityTitle: "Mật độ giao diện",
      densityDesc:
        "Thu gọn khoảng cách để hiển thị nhiều dữ liệu hơn trên màn hình.",
      compactDensity: "Chế độ hiển thị gọn",
      light: "Sáng",
      dark: "Tối",
      system: "Hệ thống",
      pwaTitle: "PWA & Chế độ độc lập",
      pwaDesc:
        "Cài đặt TM Youtube lên Android hoặc Desktop để chạy như ứng dụng riêng và hỗ trợ offline.",
      pwaStandalone: "Đang chạy ở chế độ PWA độc lập",
      pwaReady: "Sẵn sàng cài đặt trên thiết bị này",
      pwaManual:
        "Dùng menu trình duyệt → Thêm vào Màn hình chính nếu nút cài đặt không hiện",
      storageTitle: "Lưu trữ & Hạn mức OPFS",
      storageDesc:
        "Kiểm tra dung lượng OPFS riêng tư, quyền lưu trữ bền vững và dọn dẹp dữ liệu.",
      manageStorage: "Quản lý lưu trữ",
      providersTitle: "Nguồn cấp & Chính sách",
      providersDesc:
        "Xem các adapter tải xuống được bật và ranh giới tuân thủ YouTube.",
      viewProviders: "Xem nguồn cấp",
      openFullSettings: "Mở trang Cài đặt đầy đủ",
      backgroundAudioTitle: "Âm thanh nền",
      backgroundAudioSupported: "Trình duyệt này hỗ trợ",
      backgroundAudioLimited: "Hạn chế (điều khiển media chỉ một phần)",
      backgroundAudioUnsupported: "Không khả dụng trên trình duyệt này",
      mediaControlsAvailable: "Điều khiển media: khả dụng",
      mediaControlsUnavailable: "Điều khiển media: không khả dụng",
      backgroundAudioHint:
        "Bạn có thể chuyển ứng dụng hoặc khóa màn hình khi đang phát audio. Điều khiển media sẽ hiện khi trình duyệt hỗ trợ.",
    },
    pwa: {
      iosTitle: "Cài đặt TM Youtube trên iPhone / iPad",
      iosDesc:
        "Trên iOS, trình duyệt không hiện nút cài trực tiếp. Làm theo 2 bước nhanh dưới đây để thêm vào Màn hình chính:",
      iosStep1: "Nhấn vào biểu tượng Chia sẻ (Share) trên thanh công cụ trình duyệt.",
      iosStep2: "Cuộn xuống và chọn Thêm vào Màn hình chính (Add to Home Screen).",
      iosStep3: "Nhấn Thêm (Add) ở góc phải để hoàn tất.",
      done: "Đã hiểu",
      updateReady: "Đã có bản cập nhật mới",
      reload: "Tải lại",
    },
    google: {
      settingsCardTitle: "Tài khoản Google & YouTube (Chỉ đọc)",
      settingsCardDesc:
        "Đăng nhập tùy chọn để xem Kênh của bạn, Kênh đã đăng ký và Playlist trực tiếp trên thiết bị này.",
      privacyNotice:
        "Dữ liệu tài khoản và bản sao YouTube chỉ lưu cục bộ trong trình duyệt (IndexedDB). Access token chỉ giữ trong RAM và không bao giờ lưu xuống đĩa hoặc gửi lên máy chủ.",
      identityLabel: "Tài khoản Google",
      youtubeScopeLabel: "Quyền dữ liệu YouTube",
      statusDisconnected: "Chưa kết nối",
      statusIdentityOnly: "Đã đăng nhập (chỉ danh tính)",
      statusAuthorized: "Đang bật quyền chỉ đọc (RAM)",
      statusTokenExpired: "Phiên quyền đã hết hạn — kết nối lại để làm mới",
      statusPermissionDenied: "Quyền đọc YouTube đã bị từ chối",
      statusLoading: "Đang kết nối...",
      statusOfflineCache: "Ngoại tuyến / Đang dùng bản lưu",
      statusError: "Cần kiểm tra cấu hình",
      signInBtn: "Đăng nhập với Google",
      connectYoutubeBtn: "Kết nối YouTube (Chỉ đọc)",
      reconnectBtn: "Kết nối lại YouTube",
      refreshBtn: "Làm mới dữ liệu Google",
      disconnectBtn: "Ngắt kết nối",
      revokeBtn: "Ngắt kết nối & thu hồi quyền",
      clearCacheBtn: "Xóa dữ liệu Google trên máy",
      clearAllBtn: "Xóa toàn bộ tài khoản Google",
      exportJsonBtn: "Xuất bản sao JSON cục bộ",
      consentPreviewTitle: "Phạm vi quyền trước khi xác nhận",
      consentPreviewBody:
        "TM-Youtube chỉ xin quyền chỉ đọc (youtube.readonly) để xem Kênh, Đăng ký và Playlist của bạn. Ứng dụng không bao giờ thích, đăng ký, chỉnh sửa hay xóa dữ liệu trên YouTube.",
      lastRefreshed: "Làm mới lần cuối",
      neverRefreshed: "Chưa làm mới",
      cachedOnDevice: "Lưu cục bộ trên thiết bị này",
      offlineCopy: "Bản lưu ngoại tuyến",
      notConfiguredTitle: "Chưa cấu hình biến môi trường Firebase",
      notConfiguredDesc:
        "Hãy khai báo NEXT_PUBLIC_FIREBASE_PROJECT_ID, NEXT_PUBLIC_FIREBASE_API_KEY và NEXT_PUBLIC_FIREBASE_APP_ID trong .env.local (hoặc env triển khai), thêm tên miền vào Authorized domains và bật YouTube Data API v3.",
      authDomainNote: "Đường dẫn xác thực",
      clearConfirmTitle: "Xóa bản lưu dữ liệu Google trên thiết bị?",
      clearConfirmDesc:
        "Thao tác này chỉ xóa hồ sơ Google, kênh, danh sách đăng ký và playlist đã lưu trong IndexedDB. File OPFS, nhạc cục bộ, lịch sử phát cục bộ và bộ nhớ đệm WASM hoàn toàn không bị ảnh hưởng (không xóa gì trên tài khoản Google).",
      clearConfirmAction: "Xóa Cache Google",
      disconnectConfirmTitle: "Ngắt kết nối tài khoản Google?",
      disconnectConfirmDesc:
        "Xóa OAuth access token khỏi RAM và đăng xuất trên thiết bị này. Bạn có thể chọn giữ hoặc xóa bản sao dữ liệu đã lưu cục bộ.",
      disconnectOnly: "Đăng xuất (giữ bản lưu)",
      disconnectAndClear: "Đăng xuất & xóa bản lưu",
      homeSectionTitle: "Dữ liệu YouTube từ tài khoản Google",
      homeSectionDesc: "Bản sao chỉ đọc được lưu cục bộ trên thiết bị của bạn.",
      homeTeaserDesc:
        "Tùy chọn: kết nối tài khoản Google trong Cài đặt để xem Kênh, Đăng ký và Playlist ngay tại đây.",
      openSettingsBtn: "Cài đặt tài khoản",
      tabChannel: "Kênh của tôi",
      tabSubscriptions: "Đăng ký",
      tabPlaylists: "Playlist của tôi",
      tabUnsupported: "Giới hạn API",
      subscribersLabel: "người đăng ký",
      videosLabel: "video",
      viewsLabel: "lượt xem",
      noChannelFound: "Tài khoản Google này chưa có kênh YouTube công khai.",
      noSubscriptions: "Tài khoản này chưa đăng ký kênh nào.",
      noPlaylists: "Không tìm thấy playlist khả dụng nào.",
      noPlaylistItems: "Playlist này chưa có video hiển thị.",
      backToPlaylists: "Quay lại danh sách Playlist",
      openOnYoutube: "Mở trên YouTube",
      loadMore: "Tải thêm",
      loading: "Đang tải dữ liệu tài khoản YouTube...",
      unsupportedHistoryTitle: "Lịch sử xem riêng tư & Danh sách Xem sau",
      unsupportedHistoryBody:
        "YouTube không cung cấp lịch sử xem riêng tư hoặc danh sách Xem sau qua YouTube Data API chuẩn.",
      unsupportedFeedTitle: "Bảng tin Đề xuất cá nhân hóa",
      unsupportedFeedBody:
        "YouTube Data API không trả về thuật toán đề xuất Trang chủ riêng tư của youtube.com. Danh sách Khám phá bên dưới là video phổ biến công khai.",
      localPlaybackNote:
        "Lưu ý: Mục 'Xem tiếp' phía trên là lịch sử phát của riêng TM-Youtube lưu trên thiết bị này, không đồng bộ từ Google.",
      tokenExpiredBanner:
        "Đang hiển thị bản lưu cục bộ. Phiên cấp quyền tạm thời trong RAM đã hết sau khi tải lại trang — bấm Kết nối lại khi muốn đồng bộ mới.",
      exportSuccess: "Đã xuất tệp JSON bản lưu Google cục bộ",
      cacheCleared: "Đã xóa bản lưu dữ liệu Google trên thiết bị",
      disconnectedToast: "Đã đăng xuất tài khoản Google trên thiết bị",
      revokedToast: "Đã ngắt kết nối và gửi yêu cầu thu hồi quyền OAuth",
    },
    home: {
      title: "Trung tâm Media",
      subtitle:
        "Trình xem YouTube chính thức, trình phát nhạc độc lập và tải xuống OPFS tiếp tục được.",
      addAudio: "Thêm nhạc",
      newDownload: "Tải mới",
      launcherTitle: "Mở Video, Luồng phát hoặc URL Media",
      launcherDesc:
        "Link YouTube mở trong trình phát chính thức; dán link vào mục Tải xuống để lưu âm thanh hoặc video. File MP3/MP4, RSS Podcast và HLS không DRM mở trong mục Tải xuống.",
      launcherPlaceholder: "Tìm kiếm YouTube hoặc dán URL (https://...)",
      openAction: "Mở",
      quickJump: "Truy cập nhanh:",
      localLibrary: "Thư viện cục bộ",
      providerPolicy: "Chính sách nguồn",
      continueListening: "Tiếp tục nghe",
      continueWatching: "Xem tiếp",
      continueWatchingDesc: "Lịch sử cục bộ các video YouTube đã mở trong ứng dụng này.",
      savedLinks: "Link YouTube đã lưu",
      savedLinksDesc: "Bookmark được lưu trong ứng dụng này.",
      clearHistory: "Xóa lịch sử",
      openMusic: "Mở Âm nhạc",
      audioEngineDesc: "Trình phát nhạc & podcast độc lập",
      resume: "Tiếp tục",
      pause: "Tạm dừng",
      noActiveTrack: "Chưa có bài hát đang phát",
      noActiveTrackDesc:
        "Nhập file nhạc từ máy hoặc phát từ nguồn RSS Podcast.",
      browse: "Duyệt nhạc",
      recentAudio: "Âm thanh gần đây",
      viewAll: "Xem tất cả",
      noTracksYet: "Chưa có bài nhạc cục bộ nào",
      noTracksYetDesc: "Nhập file âm thanh hoặc tải nguồn nhạc hợp lệ về OPFS.",
      importAudio: "Nhập nhạc",
      recentDownloads: "Tải xuống gần đây",
      queue: "Hàng đợi",
      noDownloadsYet: "Chưa có lượt tải nào",
      noDownloadsYetDesc:
        "Kiểm tra URL file trực tiếp, RSS Podcast hoặc HLS không DRM.",
      inspectUrl: "Kiểm tra URL",
      storageAndBookmarks: "Lưu trữ & Đã lưu",
      manage: "Quản lý",
      browserQuota: "Dung lượng trình duyệt (ước tính)",
      opfsMedia: "Media OPFS",
      persistent: "Bền vững",
      standard: "Tiêu chuẩn",
      youtubeLinks: "Link xem YouTube đã lưu",
      noYoutubeLinks:
        "Các link YouTube bạn lưu sẽ hiển thị ở đây và chỉ mở bằng trình phát chính thức.",
    },
    youtube: {
      title: "YouTube",
      subtitle:
        "Tìm kiếm và xem video qua Trình phát nhúng YouTube chính thức, hoặc nghe âm thanh ngay trong ứng dụng.",
      isolatedBadge: "Tách biệt khỏi hàng đợi tải xuống",
      isolatedLabel: "Chính sách tách biệt",
      noticeLabel: "Thông báo nguồn dữ liệu",
      openOnYoutubeMusic: "Mở trong YouTube Music",
      searchPlaceholder:
        "Tìm video YouTube hoặc dán link youtube.com / youtu.be...",
      searchWatch: "Tìm / Xem",
      backToYoutube: "Quay lại YouTube",
      saveLink: "Lưu link",
      saved: "Đã lưu",
      openInYoutube: "Mở trên YouTube",
      moreVideos: "Video chính thức khác",
      moreActions: "Thao tác khác",
      policyNotice:
        "Đang phát trong Trình phát IFrame YouTube chính thức. Tính năng Nghe phát trực tiếp luồng âm thanh ngay trong trình duyệt mà không cần tải về OPFS hay IndexedDB; hàng đợi tải xuống không nhận link YouTube.",
      loading: "Đang tải trình xem YouTube...",
      emptyTitle: "Không tìm thấy video phù hợp",
      emptyDesc:
        "Thử từ khóa khác hoặc dán trực tiếp link video YouTube để xem ngay.",
      errorTitle: "Không thể tải danh sách YouTube",
      errorDesc:
        "Kiểm tra kết nối mạng hoặc dán trực tiếp link video YouTube ở trên.",
      watch: "Xem ngay",
      watchWithVideo: "Xem ngay (có hình ảnh)",
      listen: "Nghe",
      listenAudioOnly: "Nghe (nhạc không hình)",
      openTheater: "Mở trang video",
      listenPreparing: "Đang chuẩn bị luồng âm thanh...",
      listenDownloading: "Đang kết nối luồng phát trực tiếp...",
      listenError: "Không phát được âm thanh",
      exploreHeading: "Đang phổ biến tại khu vực của bạn",
      exploreDesc: "Video công khai từ YouTube Data API, không phải gợi ý cá nhân hóa.",
      resultsFor: "Kết quả cho",
      loadMore: "Tải thêm",
      loadingMore: "Đang tải...",
      recentSearches: "Tìm kiếm gần đây",
      searchSuggestions: "Gợi ý tìm kiếm",
      matchingVideos: "Video phù hợp",
      noSuggestions: "Không có gợi ý phù hợp",
      clearHistory: "Xóa lịch sử",
      clearHistoryTitle: "Xóa lịch sử tìm kiếm gần đây?",
      clearHistoryDesc:
        "Thao tác này sẽ xóa các từ khóa đã lưu trong trình duyệt này, không ảnh hưởng đến video đã lưu trong ứng dụng.",
      confirmClear: "Xóa",
      cancel: "Hủy",
      copyLink: "Sao chép link",
      share: "Chia sẻ",
      linkCopied: "Đã sao chép link",
      removed: "Đã bỏ lưu",
      views: "lượt xem",
      categoryAll: "Tất cả",
      unavailableTitle: "Video không khả dụng",
      unavailableDesc:
        "Video có thể ở chế độ riêng tư, đã bị xóa hoặc không cho phép nhúng. Hãy thử video khác.",
      noticeApiKeyMissing:
        "Tìm kiếm YouTube trực tuyến chưa được cấu hình trên máy chủ này. Đang hiển thị một số video YouTube chính thức cố định; bạn vẫn có thể dán link hoặc ID video YouTube để mở bằng trình phát chính thức.",
      noticeApiUnconfigured:
        "Bản ứng dụng này chưa cấu hình dịch vụ dữ liệu YouTube. Danh sách tìm kiếm và trang chủ sẽ trống; bạn vẫn có thể dán link hoặc ID video YouTube để mở bằng trình phát chính thức.",
      noticeCuratedFallback:
        "YouTube Data API hiện không khả dụng. Đang hiển thị một số video YouTube chính thức cố định; bạn vẫn có thể dán link hoặc ID video YouTube để mở bằng trình phát chính thức.",
      noticeVideoUnavailable:
        "Không tải được thông tin video này. Trình phát nhúng chính thức bên dưới vẫn có thể hoạt động.",
      madeForKidsNotice:
        "Video này được đánh dấu Dành cho trẻ em. Video phát bằng chế độ nhúng tăng cường quyền riêng tư và không được ghi vào lịch sử xem cục bộ.",
      notEmbeddableDesc:
        "Chủ sở hữu không cho phép nhúng video này. Hãy mở trên YouTube để xem.",
      closeTheater: "Đóng trình phát",
    },
    music: {
      title: "Âm nhạc & Podcast",
      subtitle:
        "Nhạc cục bộ bền vững, file trong OPFS, luồng phát hợp lệ và RSS Podcast.",
      importAudio: "Nhập file nhạc",
      addUrl: "Thêm URL",
      podcasts: "Podcast",
      newPlaylist: "Tạo Playlist",
      tracksHeading: "Danh sách bài hát",
      tracksDesc:
        "Nhạc vẫn tiếp tục phát khi chuyển trang và hỗ trợ điều khiển trên màn hình khóa.",
      filterPlaceholder: "Lọc bài hát...",
      emptyTitle: "Chưa có bài nhạc nào trong thư viện",
      emptyDesc:
        "Nhập file MP3/M4A/FLAC/WAV từ thiết bị, thêm URL nhạc hợp lệ hoặc đăng ký RSS Podcast.",
      importFiles: "Chọn file từ máy",
      explorePodcasts: "Khám phá Podcast",
      play: "Phát",
      pause: "Tạm dừng",
      playNext: "Phát kế tiếp",
      addToQueue: "Thêm vào hàng đợi",
      removeFromLibrary: "Xóa khỏi thư viện",
      allTracks: "Tất cả bài hát",
      playPlaylist: "Phát playlist",
      deletePlaylist: "Xóa playlist",
      removeFromPlaylist: "Bỏ khỏi playlist",
      playlistEmpty: "Playlist này chưa có bài hát nào.",
    },
    downloads: {
      title: "Tải xuống & Hàng đợi OPFS",
      subtitle:
        "Tải xuống từng phần trực tiếp vào bộ nhớ riêng OPFS và hỗ trợ tạm dừng / tiếp tục.",
      keepAwake: "Giữ màn hình luôn sáng",
      active: "Đang tải",
      queuedPaused: "Chờ / Tạm dừng",
      storedInApp: "Đã lưu trong app",
      needsAttention: "Cần kiểm tra",
      inspectTitle: "Kiểm tra URL Media hợp lệ",
      inspectDesc:
        "Link YouTube, file trực tiếp có CORS (MP3/MP4/WebM), RSS Podcast và luồng HLS công khai không DRM. Trích xuất YouTube cần trình duyệt có JSPI hoặc server Node 25+, và có thể cần Kho cookie khi mạng bị đánh dấu.",
      urlPlaceholder: "https://example.com/episode.mp3 hoặc URL .m3u8 / .xml trực tiếp",
      inspectBtn: "Kiểm tra URL",
      inspectingBtn: "Đang kiểm tra...",
      batchModeLabel: "Định dạng cho tất cả link",
      batchModeVideo: "Video tốt nhất",
      batchModeAudio: "Âm thanh tốt nhất",
      formatVideoHint: "Video + âm thanh, gộp thành một file.",
      formatAudioHint: "File chỉ có âm thanh.",
      concurrencyLabel: "Tải song song (1–10)",
      concurrencyHint: "File cùng lúc",
      detectedLinks: "link hợp lệ",
      clearInput: "Xóa ô nhập",
      activeSlots: "Luồng đang chạy",
      pauseAll: "Tạm dừng tất cả",
      resumeAll: "Tiếp tục tất cả",
      retryFailed: "Thử lại mục lỗi",
      clearFinished: "Dọn mục lỗi / hủy",
      filterAll: "Tất cả",
      filterActive: "Đang tải",
      filterQueued: "Chờ / Tạm dừng",
      filterCompleted: "Hoàn tất",
      filterFailed: "Lỗi / Hủy",
      queueAllBtn: "Kiểm tra & xếp hàng",
      queueingBtn: "Đang kiểm tra & xếp hàng...",
      batchEmpty: "Hãy nhập ít nhất một URL.",
      singleFormatsTitle: "Các định dạng có sẵn",
      singleInspectHint: "Chọn một định dạng trước khi xếp hàng",
      singleFormatQueueBtn: "Xếp hàng định dạng đã chọn",
      singleFormatInspectBtn: "Kiểm tra định dạng",
      singleFormatNoResults: "Không tìm thấy định dạng tải được cho link này.",
      singleFormatTypeVideo: "Video",
      singleFormatTypeAudio: "Âm thanh",
      singleFormatTypeMuxed: "Video + Âm thanh",
      startOpfsDownload: "Tải vào OPFS",
      queueTitle: "Hàng đợi truyền tải",
      queueDesc:
        "File trong OPFS nằm riêng trong ứng dụng cho đến khi bạn chọn Lưu về máy.",
      emptyTitle: "Chưa có tác vụ tải xuống nào",
      emptyDesc:
        "Dán một hoặc nhiều URL media hợp lệ ở trên (mỗi link một dòng) để kiểm tra và tải trực tiếp vào OPFS.",
      saveToDevice: "Lưu về máy",
      savedToDevice: "Đã lưu về máy",
      jobDetails: "Chi tiết tác vụ",
      cancelTransfer: "Hủy tải xuống",
      deleteLocalFile: "Xóa file cục bộ",
      largeFileNotice:
        "File có dung lượng lớn vượt ngưỡng xử lý WASM trên di động; vẫn tải trực tiếp vào OPFS và lưu về máy bình thường.",
      nativeHttpsOnly: "Chỉ tải được link https trên máy.",
      nativeHttpError: "Máy chủ trả về lỗi cho file này.",
      nativeNotMedia: "Đây là trang web, không phải file media.",
      nativeBlockedHost: "Link YouTube cần trình trích xuất, không tải trực tiếp được.",
      nativeStartFailed: "Không bắt đầu được lượt tải trên máy.",
      nativeSavedHint: "File nằm trong thư mục Tải xuống của máy.",
      networkModeLabel: "Chế độ mạng khi tải",
      networkModeClientOnly: "Chỉ trên máy",
      networkModeServerAssisted: "Có máy chủ hỗ trợ",
      networkModeClientOnlyHint:
        "Dữ liệu đi thẳng từ nguồn về máy này. Không gọi route máy chủ nào.",
      networkModeServerAssistedHint:
        "Route máy chủ có thể chuyển tiếp dữ liệu. Chỉ bật khi bạn đồng ý.",
      networkModeServerUnconfiguredHint:
        "Chế độ có máy chủ hỗ trợ chưa khả dụng trong bản build này vì chưa cấu hình API hoặc proxy.",
      networkModeConsentTitle: "Bật chế độ Có máy chủ hỗ trợ?",
      networkModeConsentDesc:
        "Khi bật, các lượt kiểm tra hoặc tải xuống không chạy được trên máy có thể đi qua máy chủ/proxy đã cấu hình. Lưu lượng này tốn băng thông máy chủ, bên vận hành có thể thấy thông tin yêu cầu (như URL đích và IP), và không nên gửi kèm cookie hoặc khóa xác thực riêng tư. Bạn có thể quay lại Chỉ trên máy bất kỳ lúc nào.",
      networkModeConsentCancel: "Giữ Chỉ trên máy",
      networkModeConsentConfirm: "Bật hỗ trợ máy chủ",
      corsNote:
        "Tải trực tiếp trên trình duyệt cần nguồn cho phép (CORS). Đổi nơi host web không mở khóa được nguồn bị chặn CORS.",
      methodLabel: "Cách tải",
      methodDirectBrowser: "Tải trực tiếp trên trình duyệt",
      methodClientExtractor: "Trình trích xuất trên máy",
      methodAndroidNative: "Tải bằng Android",
      methodServerAssisted: "Có máy chủ hỗ trợ",
      diagnosticsTitle: "Chẩn đoán",
      diagnosticsSourceHost: "Máy chủ nguồn",
      diagnosticsMethod: "Cách tải",
      diagnosticsContentType: "Content-Type",
      diagnosticsResume: "Tải tiếp (Range)",
      diagnosticsStorage: "Bộ nhớ cục bộ (OPFS)",
      diagnosticsErrorCode: "Mã lỗi gần nhất",
      diagnosticsNoValue: "Không có",
      statusDownloading: "Đang tải",
      statusMerging: "Đang ghép",
      statusInspecting: "Đang kiểm tra",
      statusPaused: "Tạm dừng",
      statusQueued: "Đang chờ",
      statusFailed: "Lỗi",
      statusCanceled: "Đã hủy",
      statusBlocked: "Bị chặn",
      detailTitle: "Chi tiết truyền tải",
      detailStatus: "Trạng thái",
      detailProvider: "Nguồn xử lý",
      detailTransferred: "Đã tải",
      detailUpdated: "Cập nhật",
      detailSourceUrl: "URL nguồn",
      detailOpfsKey: "Khóa OPFS",
      detailResumeValidators: "Dữ liệu tải tiếp",
      deleteTitle: "Xóa file cục bộ và bản ghi tác vụ?",
      deleteDesc:
        "Thao tác này xóa “{name}” khỏi bộ nhớ OPFS của app và xóa mục tải xuống. File đã lưu vào thư mục Tải xuống của máy không bị ảnh hưởng.",
      deleteCancel: "Hủy",
      deleteConfirm: "Xóa file",
      deleteDone: "Đã xóa file OPFS cục bộ",
      queueDoneToast: "Đã xếp hàng {count} lượt tải",
      queueFailedToast: "{count} link không xếp hàng được",
      exportMissingToast: "Không tìm thấy file OPFS trong bộ nhớ của app.",
      exportDoneToast: "Đã lưu “{name}” về máy",
      exportFailedToast: "Không lưu được file về máy",
      unableToQueue: "Không xếp hàng được lượt tải",
      loading: "Đang tải danh sách tải xuống...",
      moreActions: "Tác vụ khác cho {name}",
      decreaseConcurrency: "Giảm số file tải song song",
      increaseConcurrency: "Tăng số file tải song song",
    },
    library: {
      title: "Thư viện",
      subtitle:
        "Nhạc cục bộ, file OPFS, playlist, lịch sử nghe và danh sách link YouTube riêng biệt.",
      searchPlaceholder: "Tìm trong thư viện...",
      tabAudio: "Âm thanh",
      tabFiles: "File OPFS",
      tabPlaylists: "Playlist",
      tabHistory: "Lịch sử",
      tabYoutube: "Link YouTube đã lưu",
      updatedLabel: "Cập nhật",
      audioFallback: "Âm thanh",
      emptyAudioTitle: "Chưa có bài nhạc cục bộ",
      emptyAudioDesc: "Nhạc đã tải và bài YouTube đã nghe sẽ hiện ở đây.",
      addAudio: "Thêm nhạc",
      emptyFilesTitle: "Chưa có file OPFS nào hoàn tất",
      emptyFilesDesc:
        "Các lượt tải đã xong và lưu trong app sẽ hiện ở đây để phát hoặc lưu về máy.",
      emptyPlaylistsTitle: "Chưa có playlist nào",
      emptyPlaylistsDesc: "Playlist bạn tạo sẽ hiện ở đây.",
      deletePlaylistNamed: "Xóa playlist {name}",
      emptyHistoryTitle: "Chưa có lịch sử nghe",
      emptyHistoryDesc: "Bài bạn phát trong mục Nhạc hoặc Podcast sẽ hiện ở đây.",
      emptyYoutubeTitle: "Chưa lưu link YouTube nào",
      emptyYoutubeDesc:
        "Lưu video từ trang xem YouTube để mở lại trong trình phát chính thức.",
    },
    player: {
      nowPlaying: "Đang phát",
      minimize: "Thu nhỏ",
      fullscreen: "Toàn màn hình",
      exitFullscreen: "Thoát toàn màn hình",
      switchToVideo: "Chế độ Video",
      musicVisualizer: "Sóng âm nhạc",
      sleepTimer: "Hẹn giờ tắt",
      sleepTimerActive: "Đang hẹn giờ tắt",
      queue: "Hàng đợi",
      playbackQueue: "Danh sách phát",
      clearUpcoming: "Xóa danh sách chờ",
      playbackBlocked: "Trình duyệt đã chặn phát.",
      play: "Phát",
      pause: "Tạm dừng",
      close: "Đóng",
      retry: "Thử lại",
      loadingPlayer: "Đang chuẩn bị trình phát...",
      seekPosition: "Tua vị trí phát",
      youtubeEmbed: "Trình phát YouTube",
      localVideo: "Video cục bộ",
    },
    video: {
      playerTitle: "Trình phát Media dùng chung",
      playVideo: "Phát Video",
      isolatedNotice:
        "Phát video OPFS cục bộ & HLS không DRM (tách biệt hoàn toàn khỏi YouTube).",
      fullscreen: "Toàn màn hình",
      exitFullscreen: "Thoát toàn màn hình",
      listenAudioMode: "Nghe dạng nhạc",
      qualityAuto: "Tự động",
      decodingSmooth: "Giải mã mượt",
      decodingSupported: "Codec được hỗ trợ",
      decodingFallback: "Giải mã dự phòng",
    },
    providersRuntime: {
      runtimeTitle: "Worker RPC & Giới hạn JSPI / Bộ nhớ",
      runtimeDesc:
        "Kiểm tra tính năng trình duyệt cho Dedicated Worker cô lập và giới hạn bộ nhớ WASM trên thiết bị di động.",
      runProbe: "Kiểm tra Worker",
      probing: "Đang kiểm tra...",
      webWorker: "Dedicated Web Worker",
      jspiSupport: "WebAssembly JSPI (Suspending)",
      opfsSupport: "Lưu trữ OPFS trực tiếp",
      deviceMemory: "Dung lượng RAM thiết bị",
      wasmCeiling: "Giới hạn WASM an toàn",
      supported: "Hỗ trợ",
      unavailable: "Không hỗ trợ",
      complianceTitle: "Cổng kiểm soát bản quyền WASM & Cô lập",
      complianceDesc:
        "yt-dlp chạy trong Dedicated Worker ngay trên tab này (Pyodide + ffmpeg.wasm); route phía server chỉ là phương án dự phòng cho trình duyệt cũ.",
      matrixTitle: "Ma trận năng lực & tuân thủ",
      matrixDesc: "Mỗi bộ tải đều bị giới hạn theo năng lực và chính sách.",
      workerCores: "Số luồng worker",
      probeDone: "Đã chạy thử RPC của worker",
      probeFailed: "Chạy thử worker thất bại",
      clientEngine: "yt-dlp chạy trong trình duyệt",
      clientEngineUnsupported: "Không hỗ trợ",
      clientEngineIdle: "Chưa khởi tạo",
      clientEngineLoading: "Đang khởi tạo worker...",
      clientEngineReady: "Đã sẵn sàng trong worker",
      clientEngineFailed: "Khởi tạo thất bại",
      managerTitle: "Bộ nhớ đệm WASM Runtime ngoại tuyến",
      managerDesc:
        "Quản lý bộ nhớ đệm cho yt-dlp-wasm self-host và Pyodide / FFmpeg core từ CDN có kiểm CORS (~43 MB).",
      cacheStateLabel: "Trạng thái cache",
      engineStateLabel: "Trạng thái worker",
      stateUnknown: "Chưa rõ",
      stateChecking: "Đang kiểm tra...",
      stateNotPrepared: "Chưa chuẩn bị",
      statePartial: "Tải dở dang",
      stateDownloading: "Đang tải tệp...",
      stateVerifying: "Đang kiểm tra toàn vẹn...",
      stateReady: "Sẵn sàng & đã xác minh",
      stateOutdated: "Có bản cập nhật",
      stateRepairNeeded: "Cần sửa chữa",
      stateFailed: "Lỗi chuẩn bị",
      stateUnsupported: "Không hỗ trợ",
      prepareBtn: "Chuẩn bị bộ tải",
      verifyBtn: "Kiểm tra lại",
      updateBtn: "Cập nhật Runtime",
      repairBtn: "Sửa chữa Cache",
      cancelBtn: "Hủy tải",
      clearBtn: "Xóa Runtime Cache",
      retryBtn: "Thử lại",
      copyDiagnosticsBtn: "Sao chép chẩn đoán",
      diagnosticsCopied: "Đã sao chép thông tin chẩn đoán an toàn",
      clearConfirmTitle: "Xóa bộ nhớ đệm WASM Runtime?",
      clearConfirmDesc:
        "Thao tác này chỉ xóa các tệp thực thi yt-dlp-wasm, Pyodide và FFmpeg (~43 MB). Tệp media OPFS, playlist và lịch sử của bạn hoàn toàn không bị ảnh hưởng.",
      clearConfirmAction: "Xóa Runtime Cache",
      cancelAction: "Hủy",
      autoPrepareLabel: "Tự động chuẩn bị khi có mạng phù hợp",
      autoPrepareDesc:
        "Mặc định tắt để tiết kiệm dung lượng di động. Tự bỏ qua khi bật Tiết kiệm dữ liệu.",
      manifestVersionLabel: "Phiên bản Runtime",
      assetsValidLabel: "Tệp bắt buộc hợp lệ",
      storageUsedLabel: "Dung lượng đang chiếm",
      originStrategyLabel: "Chiến lược nguồn",
      originStrategyValue: "Self-host vendor (SHA-256) + CDN kiểm CORS",
      downloadingPhase: "Đang tải runtime",
      verifyingPhase: "Đang xác minh & kích hoạt",
      offlineScopeNote:
        "Chuẩn bị trước giúp khởi tạo worker JS/WASM nhanh và chạy được khi mất mạng. Tải video mới từ Internet vẫn cần kết nối mạng.",
      lastPreparedLabel: "Xác minh lần cuối",
      browserCapGroupTitle: "Khả năng trình duyệt",
      browserCapSupported: "Hỗ trợ JSPI",
      browserCapUnsupported: "Không hỗ trợ JSPI",
      engineGroupTitle: "Trạng thái engine",
      engineErrorCodeLabel: "Mã lỗi",
      networkGroupTitle: "Chế độ mạng",
      networkModeClientOnly: "Chỉ trên máy (Client-only)",
      networkModeServerAssisted: "Có máy chủ hỗ trợ (Server-assisted)",
      networkModeServerUnconfigured: "Server-assisted (chưa cấu hình)",
      proxyStatusLabel: "CORS proxy",
      proxyStatusConfigured: "Đã cấu hình",
      proxyStatusServerRoute: "Route máy chủ cùng origin",
      proxyStatusNotConfigured: "Chưa cấu hình",
      proxyStatusInvalid: "URL không hợp lệ",
      proxyOptionalHint:
        "Engine có thể khởi tạo không cần proxy cho nguồn cho phép CORS; các trang chặn truy cập chéo origin vẫn cần CORS proxy do bạn tự vận hành.",
      initEngineBtn: "Khởi tạo Engine",
      retryEngineBtn: "Thử khởi tạo lại",
      recheckRuntimeBtn: "Kiểm tra lại runtime",
      viewDiagnosticsBtn: "Xem chẩn đoán",
      diagnosticsDialogTitle: "Chẩn đoán Runtime (đã làm sạch)",
      diagnosticsDialogDesc:
        "Thông tin khả năng trình duyệt, trạng thái engine, chế độ mạng và metadata tài nguyên. Không bao giờ chứa cookie, khóa proxy, token xác thực hay query string đã ký.",
      closeBtn: "Đóng",
    },
    cookieVault: {
      title: "Xác thực YouTube (Kho cookie cục bộ)",
      desc: "Nhập tệp cookies.txt (Netscape) xuất từ trình duyệt đang đăng nhập YouTube. Cookie được lọc theo miền YouTube/Google, mã hóa bằng khóa thiết bị và chỉ dùng cho bộ trích xuất chạy trong trình duyệt.",
      statusNotConfigured: "Chưa cấu hình",
      statusSessionOnly: "Chỉ phiên hiện tại",
      statusSavedLocked: "Đã lưu & đang khóa",
      statusSavedUnlocked: "Đã lưu & đã mở khóa",
      statusNeedsAttention: "Cần xử lý",
      modeLabel: "Cách lưu",
      modeSession: "Chỉ phiên này",
      modeDevice: "Mã hóa trên thiết bị này",
      rowsLabel: "Số dòng cookie hợp lệ",
      domainsLabel: "Số miền phù hợp",
      updatedLabel: "Lần nhập gần nhất",
      never: "Chưa có",
      engineLabel: "Bộ trích xuất",
      lastResultLabel: "Kết quả trích xuất gần nhất",
      lastResultSuccess: "Thành công",
      lastResultAuth: "Cần đăng nhập",
      lastResultBot: "Bị chặn bot",
      lastResultNetwork: "Lỗi mạng / proxy",
      lastResultUnsupported: "Trình duyệt không hỗ trợ",
      lastResultUnknown: "Chưa chạy",
      proxyLabel: "Ranh giới tin cậy mạng",
      proxyHost: "Máy chủ proxy",
      proxyTrustNotice:
        "Bộ trích xuất trong trình duyệt gửi yêu cầu qua proxy cùng origin này, nên cookie sẽ rời khỏi thiết bị trên đường tới YouTube. Người vận hành proxy có thể thấy phiên đăng nhập. Chỉ nhập cookie trên thiết bị và mạng mà bạn tin cậy.",
      persistenceLabel: "Lưu mã hóa trên thiết bị này",
      persistenceHint:
        "Mặc định tắt: cookie chỉ nằm trong bộ nhớ và mất khi đóng tab. Bật lên thì chỉ bản mã AES-GCM được lưu trong IndexedDB, nhưng sau khi tải lại bạn vẫn phải mở khóa.",
      storageUnavailableNote:
        "Trình duyệt này không thể lưu kho mã hóa, nên cookie chỉ tồn tại trong phiên hiện tại.",
      importBtn: "Nhập cookies.txt",
      replaceBtn: "Thay cookie",
      unlockBtn: "Mở khóa",
      lockBtn: "Khóa",
      clearSessionBtn: "Xóa cookie phiên",
      deleteBtn: "Xóa kho đã lưu",
      privacyNote:
        "Kho cookie tách biệt với đăng nhập Google: đăng xuất Google không xóa kho, và kho không dùng token OAuth. Xóa kho sẽ gỡ bản ghi mã hóa và đóng bộ trích xuất trong bộ nhớ. Gói hỗ trợ và chẩn đoán không bao giờ chứa dữ liệu cookie.",
      consentTitle: "Lưu cookie đã mã hóa trên thiết bị này?",
      consentDesc:
        "Chỉ các cookie YouTube/Google đã lọc được mã hóa bằng khóa AES-GCM không thể trích xuất, lưu trong trình duyệt này. Ai truy cập được profile trình duyệt, mã độc trên thiết bị, hoặc XSS thành công trên origin này vẫn có thể dùng phiên đăng nhập. Bạn có thể xóa bất cứ lúc nào.",
      consentConfirm: "Mã hóa & lưu",
      cancelAction: "Hủy",
      deleteConfirmTitle: "Xóa kho cookie đã lưu?",
      deleteConfirmDesc:
        "Thao tác này gỡ bản ghi mã hóa và khóa thiết bị, đồng thời đóng bộ trích xuất trong bộ nhớ. Tệp tải xuống, playlist, lịch sử nghe và dữ liệu tài khoản Google không bị ảnh hưởng.",
      deleteConfirmAction: "Xóa kho",
      importOk: "Cookie đã được kiểm tra và mã hóa trên thiết bị",
      importSessionOk: "Cookie đã được kiểm tra cho phiên hiện tại",
      importDegraded:
        "Trình duyệt không lưu được khóa mã hóa, nên cookie chỉ được giữ trong bộ nhớ của phiên này",
      unlockOk: "Đã mở khóa kho cookie",
      deleteOk: "Đã xóa kho cookie",
      errorInvalid: "Tệp này không phải cookies.txt (Netscape) hợp lệ.",
      errorNoDomains: "Không tìm thấy cookie YouTube hoặc Google nào trong tệp.",
      errorLocked: "Kho đã lưu đang khóa. Hãy mở khóa trước khi trích xuất.",
      errorDecrypt: "Không giải mã được kho đã lưu. Hãy nhập lại cookie.",
      errorStorage: "Không tìm thấy khóa mã hóa đã lưu. Hãy nhập lại cookie.",
      errorQuota: "Trình duyệt hết hạn mức lưu trữ nên kho mã hóa chưa được lưu.",
      errorAuthRequired:
        "YouTube yêu cầu đăng nhập. Cookie có thể bị thiếu, hết hạn hoặc không hợp lệ.",
      errorBotChallenge:
        "YouTube trả về thử thách bot. Điều này có thể xảy ra ngay cả khi cookie hợp lệ nếu IP mạng hoặc proxy bị đánh dấu.",
      errorProxy: "Proxy trích xuất không truy cập được hoặc không đáng tin cậy.",
      errorUnsupported: "Trình duyệt này không chạy được bộ trích xuất trong trình duyệt.",
      errorGeneric: "Thao tác với kho cookie thất bại.",
      apkManagedLabel: "Do Android quản lý",
      apkManagedNotice:
        "Trong ứng dụng Android, bộ trích xuất chỉ dùng kho AndroidKeyStore gốc. Hãy nhập, mở khóa, khóa và xóa cookie trong thẻ Android Companion trên trang này. Kho của trình duyệt là riêng biệt và không được đọc ở đây.",
    },
    storagePage: {
      estimatedTitle: "Ước tính dung lượng trình duyệt",
      estimatedDesc:
        "OPFS và IndexedDB dùng chung hạn mức lưu trữ của trình duyệt.",
      persistentBadge: "Đã cấp quyền lưu trữ bền vững",
      standardBadge: "Hạn mức tiêu chuẩn có thể thu hồi",
      usageLabel: "Đã dùng / Hạn mức",
      opfsMediaLabel: "File media trong OPFS",
      requestPersistent: "Yêu cầu lưu trữ bền vững",
      clearTemp: "Xóa phân đoạn tạm",
      clearAll: "Xóa toàn bộ dữ liệu app",
      opfsFilesTitle: "Danh sách file OPFS",
      opfsFilesDesc:
        "Các file riêng tư nằm trong hệ thống tệp gốc của ứng dụng.",
      noFiles: "Hiện chưa có file nào trong OPFS.",
      backupTitle: "Sao lưu cục bộ",
      backupDesc:
        "Xuất thư viện, playlist, lịch sử, bookmark và cài đặt thành một tệp JSON. Tệp này không chứa file media và thông tin đăng nhập. Dùng nó để chuyển dữ liệu giữa bản web và bản APK Android, vì mỗi nguồn gốc lưu trữ riêng.",
      exportBackup: "Xuất bản sao lưu",
      importBackup: "Nhập bản sao lưu",
      backupExportDone: "Đã lưu tệp sao lưu",
      backupImportDone: "Đã nhập xong: ghi {count} dòng",
      backupImportFailed: "Không nhập được tệp này",
      permissionGranted: "Trình duyệt đã cấp lưu trữ bền vững",
      permissionStandard: "Trình duyệt giữ quản lý hạn mức tiêu chuẩn",
      tempCleared: "Đã xóa phân đoạn OPFS tạm",
      clearAllTitle: "Xóa toàn bộ file OPFS và siêu dữ liệu cục bộ?",
      clearAllDesc:
        "Thao tác này xóa mọi file media OPFS, bản ghi tải xuống, bài nhạc cục bộ, playlist và lịch sử lưu trong tm-youtube. Các file đã xuất ra thư mục Tải xuống của thiết bị vẫn giữ nguyên.",
      clearAllConfirm: "Xóa tất cả",
      allCleared: "Đã xóa toàn bộ dữ liệu cục bộ của app",
    },
    nativeCompanion: {
      title: "Ứng dụng Android Companion & Media3",
      desc: "Nhận diện vỏ APK Android để chạy âm thanh HTTP/HLS hợp lệ qua AndroidX Media3 nền và quản lý kho thông tin đăng nhập mã hóa bằng AndroidKeyStore.",
      badgeNative: "APK Android Companion",
      badgeWeb: "Chế độ Web / PWA",
      media3Label: "Bộ phát âm thanh nền",
      media3Active: "AndroidX Media3 Foreground Service đang bật",
      media3WebFallback: "Trình phát Web Audio tiêu chuẩn",
      opfsNote:
        "Luồng HTTPS/HLS được cấp phép sẽ chạy qua Media3; file OPFS cục bộ giữ nguyên phát trên Web và YouTube Watch luôn dùng IFrame chính thức.",
      vaultTitle: "Kho Credential mã hóa AndroidKeyStore",
      vaultStatusNotConfigured: "Chưa thiết lập",
      vaultStatusLocked: "Đã mã hóa & khóa",
      vaultStatusReady: "Đã mở khóa trong RAM",
      vaultStatusNeedsReimport: "Cần nhập lại tệp",
      rememberLabel: "Lưu bản mã hóa trên thiết bị",
      biometricLabel: "Mở khóa bằng Vân tay / Khóa màn hình",
      rowsLabel: "Dòng cookie hợp lệ",
      domainsLabel: "Miền phù hợp",
      importBtn: "Nhập cookies.txt (Android SAF)",
      replaceBtn: "Thay tệp cookies.txt",
      unlockBtn: "Mở khóa Kho",
      lockBtn: "Khóa Kho",
      deleteBtn: "Xóa Kho Native",
      webOnlyHint:
        "Điều khiển nền Media3 và mã hóa phần cứng AndroidKeyStore tự động kích hoạt khi mở trang này bên trong ứng dụng TM-Youtube Android Companion APK.",
      privacyNote:
        "Khóa AES-256-GCM nằm trong AndroidKeyStore và bản mã bị loại khỏi sao lưu đám mây. Chuỗi cookie thô không bao giờ đi vào bộ nhớ Web hay log.",
      credentialUseNote:
        "Bộ trích xuất chỉ dùng kho này. Sau khi bạn mở khóa tại đây, cookie được chuyển vào bộ nhớ của bộ trích xuất. Bộ nhớ JavaScript không phải vùng phần cứng tách biệt, và người vận hành proxy có thể thấy cookie. Việc mở khóa luôn do bạn thực hiện; trích xuất không tự mở hộp thoại sinh trắc học.",
      openSettingsBtn: "Mở cài đặt Companion",
      openSettingsDesc:
        "Phiên bản app, trạng thái vỏ web và nút tải lại trang web đóng gói.",
    },
  },
};
