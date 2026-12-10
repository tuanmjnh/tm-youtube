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
