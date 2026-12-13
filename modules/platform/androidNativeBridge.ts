import type { PlayableItem } from '@/modules/player/domain/playableItem';
import {
  BRIDGE_PROTOCOL_VERSION,
  type BridgeErrorCode,
  type BridgeRequestEnvelope,
  type BridgeRequestType,
  type BridgeResponseEnvelope,
  type NativeBridgeEventEnvelope,
  type NativeBridgeEventType,
  type NativeCredentialRelease,
  type NativeCredentialVaultStatus,
  type NativeMediaProbe,
  type NativePlaybackStateSnapshot,
  type NativeRepeatMode,
  type PlatformCapabilities,
} from './platformTypes';

export interface AndroidWebMessagePort {
  postMessage(message: string): void;
  addEventListener?: (type: 'message', listener: (event: MessageEvent<string> | { data: string; origin?: string }) => void) => void;
  removeEventListener?: (type: 'message', listener: (event: MessageEvent<string> | { data: string; origin?: string }) => void) => void;
  onmessage?: ((event: MessageEvent<string> | { data: string; origin?: string }) => void) | null;
}

declare global {
  interface Window {
    tmYoutubeAndroidBridge?: AndroidWebMessagePort;
  }
}

export class BridgeProtocolError extends Error {
  readonly code: BridgeErrorCode;

  constructor(code: BridgeErrorCode, message: string) {
    super(`${code}: ${message}`);
    this.name = 'BridgeProtocolError';
    this.code = code;
  }
}

const REQUEST_TIMEOUT_MS = 6000;
/** Outbound (web -> native) requests stay small: never a cookie jar. */
export const MAX_BRIDGE_REQUEST_CHARS = 256 * 1024;
/** Inbound (native -> web) messages may carry one released jar, so the cap is larger. */
export const MAX_BRIDGE_INBOUND_CHARS = 4 * 1024 * 1024;

const DEFAULT_WEB_CAPABILITIES: PlatformCapabilities = {
  platform: 'web',
  nativePlayback: false,
  nativeCredentialVault: false,
  nativeCredentialUse: 'none',
  mediaSession: typeof navigator !== 'undefined' && 'mediaSession' in navigator,
  backgroundAudio: false,
  protocolVersion: BRIDGE_PROTOCOL_VERSION,
};

function createRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `req_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

class AndroidNativeBridgeClient {
  private port: AndroidWebMessagePort | null = null;
  private initialized = false;
  private capabilities: PlatformCapabilities = DEFAULT_WEB_CAPABILITIES;
  private pending = new Map<
    string,
    {
      resolve: (value: unknown) => void;
      reject: (reason: unknown) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  private capabilityListeners = new Set<(caps: PlatformCapabilities) => void>();
  private eventListeners = new Map<NativeBridgeEventType, Set<(payload: unknown) => void>>();
  private boundOnMessage = (event: MessageEvent<string> | { data: string; origin?: string }) => {
    this.handleRawMessage(event);
  };

  private resolvePort(): AndroidWebMessagePort | null {
    if (this.port) return this.port;
    if (typeof window === 'undefined') return null;
    const candidate = window.tmYoutubeAndroidBridge;
    if (candidate && typeof candidate.postMessage === 'function') {
      return candidate;
    }
    return null;
  }

  hasNativeBridgeTransport(): boolean {
    return this.resolvePort() !== null;
  }

  getCapabilities(): PlatformCapabilities {
    return this.capabilities;
  }

  subscribeCapabilities(listener: (caps: PlatformCapabilities) => void): () => void {
    this.capabilityListeners.add(listener);
    return () => {
      this.capabilityListeners.delete(listener);
    };
  }

  subscribeEvent<TPayload = unknown>(
    eventType: NativeBridgeEventType,
    listener: (payload: TPayload) => void
  ): () => void {
    let set = this.eventListeners.get(eventType);
    if (!set) {
      set = new Set();
      this.eventListeners.set(eventType, set);
    }
    const wrapped = listener as (payload: unknown) => void;
    set.add(wrapped);
    return () => {
      set?.delete(wrapped);
    };
  }

  private attachListener(port: AndroidWebMessagePort): void {
    if (typeof port.addEventListener === 'function') {
      port.addEventListener('message', this.boundOnMessage);
    } else {
      port.onmessage = this.boundOnMessage;
    }
  }

  private detachListener(port: AndroidWebMessagePort): void {
    if (typeof port.removeEventListener === 'function') {
      port.removeEventListener('message', this.boundOnMessage);
    } else if (port.onmessage === this.boundOnMessage) {
      port.onmessage = null;
    }
  }

  async initialize(): Promise<PlatformCapabilities> {
    const port = this.resolvePort();
    if (!port) {
      this.capabilities = {
        ...DEFAULT_WEB_CAPABILITIES,
        mediaSession: typeof navigator !== 'undefined' && 'mediaSession' in navigator,
      };
      return this.capabilities;
    }

    if (!this.initialized) {
      this.port = port;
      this.attachListener(port);
      this.initialized = true;
    }

    try {
      const remote = await this.request<PlatformCapabilities>('GET_PLATFORM_CAPABILITIES', {});
      this.capabilities = {
        platform: remote.platform === 'android-native' ? 'android-native' : 'web',
        nativePlayback: Boolean(remote.nativePlayback),
        nativeCredentialVault: Boolean(remote.nativeCredentialVault),
        nativeCredentialUse:
          remote.nativeCredentialUse === 'one-shot-js-memory' ? 'one-shot-js-memory' : 'none',
        mediaSession: Boolean(remote.mediaSession),
        backgroundAudio: Boolean(remote.backgroundAudio),
        protocolVersion: Number(remote.protocolVersion) || BRIDGE_PROTOCOL_VERSION,
        appVersion: typeof remote.appVersion === 'string' ? remote.appVersion : undefined,
        packageName: typeof remote.packageName === 'string' ? remote.packageName : undefined,
      };
    } catch {
      this.capabilities = DEFAULT_WEB_CAPABILITIES;
    }

    for (const listener of this.capabilityListeners) {
      listener(this.capabilities);
    }
    return this.capabilities;
  }

  private handleRawMessage(event: MessageEvent<string> | { data: string; origin?: string }): void {
    // Reject cross-origin messages when an origin is attached to the MessageEvent.
    if (
      typeof window !== 'undefined' &&
      event.origin &&
      event.origin !== 'null' &&
      event.origin !== window.location.origin
    ) {
      return;
    }

    if (typeof event.data !== 'string' || event.data.length > MAX_BRIDGE_INBOUND_CHARS) {
      return;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(event.data);
    } catch {
      return;
    }
    if (!isRecord(parsed) || parsed.protocolVersion !== BRIDGE_PROTOCOL_VERSION) {
      return;
    }

    // Response envelope
    if (typeof parsed.requestId === 'string' && typeof parsed.ok === 'boolean') {
      const response = parsed as unknown as BridgeResponseEnvelope;
      const entry = this.pending.get(response.requestId);
      if (!entry) return;
      this.pending.delete(response.requestId);
      clearTimeout(entry.timer);
      if (response.ok) {
        entry.resolve(response.payload ?? {});
      } else {
        entry.reject(
          new BridgeProtocolError(
            response.errorCode ?? 'UNSUPPORTED',
            response.errorMessage ?? 'Android native bridge rejected request'
          )
        );
      }
      return;
    }

    // Event envelope
    if (typeof parsed.event === 'string' && 'payload' in parsed) {
      const evt = parsed as unknown as NativeBridgeEventEnvelope;
      if (evt.event === 'NATIVE_CAPABILITIES_CHANGED' && isRecord(evt.payload)) {
        this.capabilities = {
          ...this.capabilities,
          ...(evt.payload as Partial<PlatformCapabilities>),
        };
        for (const listener of this.capabilityListeners) {
          listener(this.capabilities);
        }
      }
      const listeners = this.eventListeners.get(evt.event);
      if (listeners) {
        for (const listener of listeners) {
          listener(evt.payload);
        }
      }
    }
  }

  async request<TResponse = Record<string, unknown>, TPayload = Record<string, unknown>>(
    type: BridgeRequestType,
    payload: TPayload
  ): Promise<TResponse> {
    const port = this.resolvePort();
    if (!port) {
      throw new BridgeProtocolError('UNSUPPORTED', 'Android native bridge is unavailable.');
    }

    if (!this.initialized) {
      this.port = port;
      this.attachListener(port);
      this.initialized = true;
    }

    const requestId = createRequestId();
    const envelope: BridgeRequestEnvelope<TPayload> = {
      protocolVersion: BRIDGE_PROTOCOL_VERSION,
      requestId,
      type,
      payload,
    };

    const serialized = JSON.stringify(envelope);
    if (serialized.length > MAX_BRIDGE_REQUEST_CHARS) {
      throw new BridgeProtocolError('INVALID_PAYLOAD', 'Bridge request exceeds payload limit.');
    }

    return new Promise<TResponse>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(requestId);
        reject(new BridgeProtocolError('TIMEOUT', `Native bridge request "${type}" timed out.`));
      }, REQUEST_TIMEOUT_MS);

      this.pending.set(requestId, {
        resolve: resolve as (v: unknown) => void,
        reject,
        timer,
      });

      try {
        port.postMessage(serialized);
      } catch (err) {
        this.pending.delete(requestId);
        clearTimeout(timer);
        reject(
          new BridgeProtocolError(
            'NOT_READY',
            err instanceof Error ? err.message : 'Unable to dispatch bridge message.'
          )
        );
      }
    });
  }

  playAuthorizedMedia(
    item: PlayableItem,
    startAtSeconds = 0,
    generation = 1
  ): Promise<NativePlaybackStateSnapshot> {
    if (!item.allowedNativePlayback || !item.allowedBackgroundPlayback) {
      return Promise.reject(
        new BridgeProtocolError(
          'PERMISSION_DENIED',
          'Source is not authorized for native background playback.'
        )
      );
    }
    return this.request<NativePlaybackStateSnapshot>('PLAY_AUTHORIZED_MEDIA', {
      item,
      startAtSeconds,
      generation,
    });
  }

  setNativeQueue(
    items: PlayableItem[],
    startIndex: number,
    generation = 1,
    startItemId?: string
  ): Promise<NativePlaybackStateSnapshot> {
    const authorized = items.filter(
      (item) => item.allowedNativePlayback && item.allowedBackgroundPlayback
    );
    return this.request<NativePlaybackStateSnapshot>('SET_NATIVE_QUEUE', {
      items: authorized,
      startIndex,
      startItemId: startItemId ?? authorized[startIndex]?.id,
      generation,
    });
  }

  setNativePlaybackOptions(
    options: { repeatMode?: NativeRepeatMode; shuffle?: boolean }
  ): Promise<NativePlaybackStateSnapshot> {
    return this.request<NativePlaybackStateSnapshot>('SET_NATIVE_PLAYBACK_OPTIONS', options);
  }

  skipNativePlayback(
    direction: 'next' | 'previous',
    generation = 0
  ): Promise<NativePlaybackStateSnapshot> {
    return this.request<NativePlaybackStateSnapshot>('SKIP_NATIVE_PLAYBACK', {
      direction,
      generation,
    });
  }

  pauseNativePlayback(generation: number): Promise<NativePlaybackStateSnapshot> {
    return this.request<NativePlaybackStateSnapshot>('PAUSE_NATIVE_PLAYBACK', { generation });
  }

  resumeNativePlayback(generation: number): Promise<NativePlaybackStateSnapshot> {
    return this.request<NativePlaybackStateSnapshot>('RESUME_NATIVE_PLAYBACK', { generation });
  }

  stopNativePlayback(generation: number): Promise<NativePlaybackStateSnapshot> {
    return this.request<NativePlaybackStateSnapshot>('STOP_NATIVE_PLAYBACK', { generation });
  }

  seekNativePlayback(seconds: number, generation: number): Promise<NativePlaybackStateSnapshot> {
    return this.request<NativePlaybackStateSnapshot>('SEEK_NATIVE_PLAYBACK', {
      seconds,
      generation,
    });
  }

  setNativeVolume(volume: number, muted: boolean): Promise<NativePlaybackStateSnapshot> {
    return this.request<NativePlaybackStateSnapshot>('SET_NATIVE_VOLUME', { volume, muted });
  }

  getNativePlaybackState(): Promise<NativePlaybackStateSnapshot> {
    return this.request<NativePlaybackStateSnapshot>('GET_NATIVE_PLAYBACK_STATE', {});
  }

  /**
   * Releases the unlocked native jar into extractor memory only.
   * Never unlocks the vault and never prompts the user.
   */
  releaseLocalCredentialForEngine(): Promise<NativeCredentialRelease> {
    return this.request<NativeCredentialRelease>('RELEASE_LOCAL_CREDENTIAL_FOR_ENGINE', {});
  }

  getLocalCredentialStatus(): Promise<NativeCredentialVaultStatus> {
    return this.request<NativeCredentialVaultStatus>('GET_LOCAL_CREDENTIAL_STATUS', {});
  }

  importLocalCredential(providerScope: string[] = ['youtube.com']): Promise<NativeCredentialVaultStatus> {
    return this.request<NativeCredentialVaultStatus>('IMPORT_LOCAL_CREDENTIAL', { providerScope });
  }

  unlockLocalCredential(): Promise<NativeCredentialVaultStatus> {
    return this.request<NativeCredentialVaultStatus>('UNLOCK_LOCAL_CREDENTIAL', {});
  }

  lockLocalCredential(): Promise<NativeCredentialVaultStatus> {
    return this.request<NativeCredentialVaultStatus>('LOCK_LOCAL_CREDENTIAL', {});
  }

  setLocalCredentialOptions(options: {
    rememberOnDevice?: boolean;
    biometricEnabled?: boolean;
  }): Promise<NativeCredentialVaultStatus> {
    return this.request<NativeCredentialVaultStatus>('SET_LOCAL_CREDENTIAL_OPTIONS', options);
  }

  deleteLocalCredential(): Promise<NativeCredentialVaultStatus> {
    return this.request<NativeCredentialVaultStatus>('DELETE_LOCAL_CREDENTIAL', {});
  }

  /** Reads headers of a direct media URL with the app's network stack (no CORS). */
  probeMediaUrl(url: string): Promise<NativeMediaProbe> {
    return this.request<NativeMediaProbe>('PROBE_MEDIA_URL', { url });
  }

  /** Starts a device download into the Downloads folder; progress arrives as events. */
  async downloadMediaUrl(input: {
    url: string;
    fileName: string;
    jobId: string;
  }): Promise<void> {
    await this.request('DOWNLOAD_MEDIA_URL', input);
  }

  /** Asks the Android shell to show its own settings sheet (native-only screens). */
  async openNativeSettings(): Promise<void> {
    await this.request('OPEN_NATIVE_SETTINGS', {});
  }

  /** Test seam for unit-testing WebMessage bridge handshake, validation, and events. */
  __setTransportForTest(port: AndroidWebMessagePort | null): void {
    if (this.port) {
      this.detachListener(this.port);
    }
    for (const [, entry] of this.pending) {
      clearTimeout(entry.timer);
    }
    this.pending.clear();
    this.port = port;
    this.initialized = false;
    this.capabilities = DEFAULT_WEB_CAPABILITIES;
    if (port) {
      this.attachListener(port);
      this.initialized = true;
    }
  }
}

export const androidNativeBridge = new AndroidNativeBridgeClient();
