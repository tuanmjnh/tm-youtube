export const BRIDGE_PROTOCOL_VERSION = 1 as const;

export type RuntimePlatform = 'web' | 'android-native';

/**
 * How the extractor can get credentials in this runtime.
 * `one-shot-js-memory` means the native vault can release the jar into extractor memory
 * on request; it does not mean credentials are loaded right now.
 */
export type NativeCredentialUse = 'one-shot-js-memory' | 'none';

export interface PlatformCapabilities {
  platform: RuntimePlatform;
  nativePlayback: boolean;
  nativeCredentialVault: boolean;
  nativeCredentialUse: NativeCredentialUse;
  mediaSession: boolean;
  backgroundAudio: boolean;
  protocolVersion: number;
  appVersion?: string;
  packageName?: string;
}

export type BridgeErrorCode =
  | 'UNSUPPORTED'
  | 'NOT_READY'
  | 'INVALID_ORIGIN'
  | 'INVALID_PAYLOAD'
  | 'PERMISSION_DENIED'
  | 'NOT_CONFIGURED'
  | 'CREDENTIAL_LOCKED'
  | 'NEEDS_REIMPORT'
  | 'TIMEOUT';

export type BridgeRequestType =
  | 'GET_PLATFORM_CAPABILITIES'
  | 'PLAY_AUTHORIZED_MEDIA'
  | 'SET_NATIVE_QUEUE'
  | 'PAUSE_NATIVE_PLAYBACK'
  | 'RESUME_NATIVE_PLAYBACK'
  | 'STOP_NATIVE_PLAYBACK'
  | 'SEEK_NATIVE_PLAYBACK'
  | 'SET_NATIVE_VOLUME'
  | 'SET_NATIVE_PLAYBACK_OPTIONS'
  | 'SKIP_NATIVE_PLAYBACK'
  | 'GET_NATIVE_PLAYBACK_STATE'
  | 'RELEASE_LOCAL_CREDENTIAL_FOR_ENGINE'
  | 'IMPORT_LOCAL_CREDENTIAL'
  | 'UNLOCK_LOCAL_CREDENTIAL'
  | 'LOCK_LOCAL_CREDENTIAL'
  | 'GET_LOCAL_CREDENTIAL_STATUS'
  | 'SET_LOCAL_CREDENTIAL_OPTIONS'
  | 'DELETE_LOCAL_CREDENTIAL'
  | 'OPEN_NATIVE_SETTINGS'
  | 'PROBE_MEDIA_URL'
  | 'DOWNLOAD_MEDIA_URL';

export interface BridgeRequestEnvelope<TPayload = Record<string, unknown>> {
  protocolVersion: number;
  requestId: string;
  type: BridgeRequestType;
  payload: TPayload;
}

export interface BridgeResponseEnvelope<TPayload = Record<string, unknown>> {
  protocolVersion: number;
  requestId: string;
  ok: boolean;
  errorCode?: BridgeErrorCode;
  errorMessage?: string;
  payload?: TPayload;
}

export type NativeBridgeEventType =
  | 'NATIVE_PLAYBACK_STATE'
  | 'NATIVE_CAPABILITIES_CHANGED'
  | 'NATIVE_VAULT_STATUS_CHANGED'
  | 'NATIVE_DOWNLOAD_PROGRESS';

export interface NativeBridgeEventEnvelope<TPayload = Record<string, unknown>> {
  protocolVersion: number;
  event: NativeBridgeEventType;
  payload: TPayload;
}

export type NativePlaybackStatus =
  | 'idle'
  | 'loading'
  | 'buffering'
  | 'playing'
  | 'paused'
  | 'ended'
  | 'error';

export interface NativePlaybackStateSnapshot {
  generation: number;
  status: NativePlaybackStatus;
  activeItemId: string | null;
  activeTitle?: string;
  activeArtist?: string;
  activeArtworkUrl?: string;
  queueIds: string[];
  queueIndex: number;
  positionSeconds: number;
  durationSeconds: number;
  volume: number;
  muted: boolean;
  repeatMode: NativeRepeatMode;
  shuffle: boolean;
  errorCode?: string;
  errorMessage?: string;
}

export type NativeRepeatMode = 'off' | 'one' | 'all';

export interface NativeMediaProbe {
  status: number;
  contentType?: string | null;
  contentLength?: number | null;
  acceptRanges?: boolean;
}

export type NativeDownloadStatus = 'downloading' | 'completed' | 'failed';

/** Progress of one device download started by `DOWNLOAD_MEDIA_URL`. */
export interface NativeDownloadEvent {
  jobId: string;
  status: NativeDownloadStatus;
  bytesDownloaded?: number;
  totalBytes?: number | null;
  savedPath?: string;
  errorCode?: string;
  errorMessage?: string;
  httpStatus?: number;
}

export interface NativeCredentialRelease {
  /** Filtered Netscape jar. Lives only in extractor memory; never persisted. */
  jar: string;
  revision: number;
}

export type NativeVaultValidationStatus =
  | 'not-configured'
  | 'locked'
  | 'ready'
  | 'needs-reimport';

export interface NativeCredentialVaultStatus {
  configured: boolean;
  locked: boolean;
  rememberOnDevice: boolean;
  biometricAvailable: boolean;
  biometricEnabled: boolean;
  importedRowCount: number;
  relevantDomainCount: number;
  lastImportedAt: number | null;
  providerScope: string[];
  validationStatus: NativeVaultValidationStatus;
  /** Bumped on every import, replace, unlock, lock, auto-lock and delete. */
  revision: number;
  /** True when the Keystore key requires authentication for each use. */
  biometricKeyBound: boolean;
}
