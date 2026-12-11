export const BRIDGE_PROTOCOL_VERSION = 1 as const;

export type RuntimePlatform = 'web' | 'android-native';

export interface PlatformCapabilities {
  platform: RuntimePlatform;
  nativePlayback: boolean;
  nativeCredentialVault: boolean;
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
  | 'GET_NATIVE_PLAYBACK_STATE'
  | 'IMPORT_LOCAL_CREDENTIAL'
  | 'UNLOCK_LOCAL_CREDENTIAL'
  | 'LOCK_LOCAL_CREDENTIAL'
  | 'GET_LOCAL_CREDENTIAL_STATUS'
  | 'SET_LOCAL_CREDENTIAL_OPTIONS'
  | 'DELETE_LOCAL_CREDENTIAL';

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
  | 'NATIVE_VAULT_STATUS_CHANGED';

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
  errorCode?: string;
  errorMessage?: string;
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
}
