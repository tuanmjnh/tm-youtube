export type GoogleConnectionStatus =
  | 'disconnected'
  | 'google-signed-in'
  | 'youtube-authorized'
  | 'token-expired'
  | 'permission-denied'
  | 'loading'
  | 'offline-with-cache'
  | 'error';

export type GoogleErrorCode =
  | 'not-configured'
  | 'popup-closed'
  | 'popup-blocked'
  | 'unauthorized-domain'
  | 'permission-denied'
  | 'token-expired'
  | 'unauthorized'
  | 'insufficient-permission'
  | 'quota-exceeded'
  | 'not-found'
  | 'rate-limited'
  | 'offline'
  | 'network-error'
  | 'account-switched'
  | 'unknown';

export interface GoogleConnectionError {
  code: GoogleErrorCode;
  message: string;
  recoverable: boolean;
}

export interface GoogleIdentityProfile {
  id: string; // Google OIDC sub (or stable provider uid)
  firebaseUid?: string;
  email?: string;
  name?: string;
  pictureUrl?: string;
  connectedAt: number;
  lastIdentitySeenAt: number;
  youtubeAuthorizationState: 'not-authorized' | 'authorized-before' | 'revoked' | 'unknown';
}

export interface InMemoryYouTubeToken {
  accessToken: string;
  accountSub: string;
  grantedScopes: string[];
  acquiredAt: number;
  expiresAt: number;
}

export interface GoogleAuthRuntimeConfig {
  configured: boolean;
  projectId: string;
  authDomain: string;
  redirectHandlerUri: string;
  hasPublicYouTubeApiKey: boolean;
  oAuthClientId?: string;
}

export const YOUTUBE_READONLY_SCOPE = 'https://www.googleapis.com/auth/youtube.readonly';
export const TOKEN_DEFAULT_TTL_MS = 55 * 60 * 1000; // proactive refresh warning before 60m expiry
