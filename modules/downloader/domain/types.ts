import type { DownloadUrlKind } from './urlClassifier';

export type PolicyStatus = 'allowed' | 'restricted' | 'blocked' | 'needs-review';

export type PolicyCode =
  | 'ALLOWED'
  | 'YOUTUBE_OFFICIAL_PLAYER_ONLY'
  | 'SOURCE_DOWNLOAD_NOT_PERMITTED'
  | 'SOURCE_TERMS_UNKNOWN'
  | 'DRM_OR_PROTECTED_MEDIA'
  | 'AUTH_REQUIRED_NOT_SUPPORTED'
  | 'CORS_BLOCKED'
  | 'FORMAT_UNSUPPORTED'
  | 'EXTRACTOR_UNAVAILABLE'
  | 'INVALID_URL'
  | 'INSECURE_HTTP_WARNING';

export type DownloadSupportStatus =
  | 'supported'
  | 'needs-native'
  | 'needs-server-assisted'
  | 'blocked-by-cors'
  | 'unsupported'
  | 'invalid';

export type DownloadErrorCode =
  | 'INVALID_URL'
  | 'UNSUPPORTED_PROTOCOL'
  | 'YOUTUBE_OFFICIAL_PLAYER_ONLY'
  | 'SOURCE_DOWNLOAD_NOT_PERMITTED'
  | 'SOURCE_TERMS_UNKNOWN'
  | 'CORS_OR_NETWORK_RESTRICTION'
  | 'HTTP_STATUS_ERROR'
  | 'ACCESS_DENIED'
  | 'SOURCE_NOT_FOUND'
  | 'RANGE_NOT_SUPPORTED'
  | 'UNSUPPORTED_MEDIA_TYPE'
  | 'DRM_OR_PROTECTED_MEDIA'
  | 'EXTRACTOR_UNAVAILABLE'
  | 'CLIENT_ENGINE_UNSUPPORTED'
  | 'ENGINE_INITIALIZATION_FAILED'
  | 'ENGINE_ASSET_LOAD_FAILED'
  | 'WORKER_INITIALIZATION_FAILED'
  | 'WASM_INITIALIZATION_FAILED'
  | 'PYODIDE_INITIALIZATION_FAILED'
  | 'FFMPEG_INITIALIZATION_FAILED'
  | 'EXTRACTION_PROXY_NOT_CONFIGURED'
  | 'EXTRACTION_PROXY_INVALID'
  | 'EXTRACTION_PROXY_UNAVAILABLE'
  | 'SOURCE_CORS_RESTRICTED'
  | 'SOURCE_NETWORK_ERROR'
  | 'SOURCE_AUTH_REQUIRED'
  | 'SOURCE_ACCESS_DENIED'
  | 'SOURCE_UNSUPPORTED'
  | 'CLIENT_MEMORY_LIMIT'
  | 'INSUFFICIENT_STORAGE'
  | 'OPFS_UNSUPPORTED'
  | 'SERVER_ASSISTED_DISABLED'
  | 'SERVER_ASSISTED_UNCONFIGURED'
  | 'NATIVE_BRIDGE_UNAVAILABLE'
  | 'TRANSFER_CANCELLED'
  | 'TRANSFER_TIMEOUT'
  | 'INTEGRITY_MISMATCH'
  | 'UNKNOWN_ERROR';

export interface DownloadInspectionDiagnostics {
  probeMethod?: 'HEAD' | 'RANGE_GET' | 'GET' | 'EXTRACTOR' | 'NATIVE_PROBE' | 'NONE';
  corsReadable?: boolean;
  httpStatus?: number;
  contentType?: string;
  acceptRanges?: boolean;
  redirectCount?: number;
  reasonCode?: DownloadErrorCode;
  reasonMessage?: string;
}

export interface DownloadInspectionResult {
  status: DownloadSupportStatus;
  urlKind: DownloadUrlKind;
  providerId: string;
  transport: 'progressive' | 'hls' | 'dash' | 'extractor' | 'unknown';
  downloadPath: 'browser-direct' | 'browser-extractor' | 'android-native' | 'server-assisted' | 'none';
  canPlay: boolean;
  canDownload: boolean;
  canResume: boolean;
  requiresServerAssisted: boolean;
  diagnostics: DownloadInspectionDiagnostics;
  warnings: string[];
}

export interface MediaFormatDescriptor {
  id: string;
  label: string;
  container?: string;
  videoCodec?: string;
  audioCodec?: string;
  width?: number;
  height?: number;
  bitrate?: number;
  fileSizeBytes?: number;
  isMuxed: boolean;
  directUrl?: string;
  protocol?: string;
  requiresMux: boolean;
  mimeType?: string;
  segmentUrls?: string[];
  /** Suggested sanitized filename from Content-Disposition when exposed via CORS. */
  suggestedFilename?: string;
}

export interface MediaSourceDescriptor {
  id: string;
  providerId: string;
  /** yt-dlp only: where the extraction and download run. */
  engine?: 'client' | 'server';
  canonicalUrl: string;
  title: string;
  creator?: string;
  thumbnailUrl?: string;
  durationSeconds?: number;
  mediaType: 'audio' | 'video' | 'audio-video' | 'unknown';
  transport: 'progressive' | 'hls' | 'dash' | 'segments' | 'unknown';
  formats: MediaFormatDescriptor[];
  capabilities: {
    canPlay: boolean;
    canDownload: boolean;
    canResume: boolean;
    requiresMux: boolean;
    requiresProxy: boolean;
    requiresHelper: boolean;
  };
  policy: {
    status: PolicyStatus;
    code: PolicyCode;
    reasonMessage?: string;
    termsUrl?: string;
  };
  warnings?: string[];
  expiresAt?: number;
  /** Standardized inspection summary and probe diagnostics per Spec v2. */
  inspection?: DownloadInspectionResult;
}

export interface ProviderCapabilities {
  inspect: boolean;
  playAudio: boolean;
  playVideo: boolean;
  download: boolean;
  resume: boolean;
  playlist: boolean;
  requiresCors: boolean;
  requiresWorker: boolean;
  requiresServerHelper: boolean;
  maxRecommendedBrowserFileBytes?: number;
}

export interface DownloadJobCapabilities {
  canPause: boolean;
  canResume: boolean;
  canCancel: boolean;
  canRetry: boolean;
  canExport: boolean;
  canDeleteFile: boolean;
}

export interface PolicyEvaluation {
  allowed: boolean;
  status: PolicyStatus;
  code: PolicyCode;
  message: string;
  warnings: string[];
  parsedUrl?: URL;
}

export interface SourceProvider {
  id: string;
  displayName: string;
  description: string;
  match(input: URL): boolean;
  inspect(input: URL, signal: AbortSignal): Promise<MediaSourceDescriptor>;
  getCapabilities(): ProviderCapabilities;
}
