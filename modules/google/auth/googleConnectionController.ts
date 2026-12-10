'use client';

import {
  GoogleAuthProvider,
  getRedirectResult,
  onAuthStateChanged,
  reauthenticateWithPopup,
  reauthenticateWithRedirect,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
  type UserCredential,
} from 'firebase/auth';
import { getPlatformInfo } from '@/lib/platform';
import {
  getFirebaseAuthInstance,
  getGoogleAuthRuntimeConfig,
} from '@/modules/google/auth/firebaseClient';
import {
  TOKEN_DEFAULT_TTL_MS,
  YOUTUBE_READONLY_SCOPE,
  type GoogleConnectionError,
  type GoogleConnectionStatus,
  type GoogleErrorCode,
  type GoogleIdentityProfile,
  type InMemoryYouTubeToken,
} from '@/modules/google/auth/googleConnection.types';
import { sanitizeHttpsImageUrl } from '@/modules/google/youtube-data/youtubeMappers';
import { googleLocalRepository } from '@/modules/google/storage/googleLocalRepository';

const REDIRECT_INTENT_KEY = 'tm_google_auth_intent';

interface RedirectIntentPayload {
  step: 'identity' | 'youtube-readonly';
  expectedSub?: string;
  startedAt: number;
}

// STRICT IN-MEMORY TOKEN STORAGE ONLY: never persisted to localStorage, IndexedDB, OPFS, CacheStorage, cookies, or logs.
let inMemoryToken: InMemoryYouTubeToken | null = null;

export function extractGoogleSub(user: User): string {
  const googleProvider = user.providerData?.find((p) => p.providerId === 'google.com');
  return googleProvider?.uid || user.uid;
}

export function userToIdentityProfile(
  user: User,
  youtubeAuthorizationState: GoogleIdentityProfile['youtubeAuthorizationState'] = 'not-authorized'
): GoogleIdentityProfile {
  const now = Date.now();
  return {
    id: extractGoogleSub(user),
    firebaseUid: user.uid,
    email: user.email ?? undefined,
    name: user.displayName ?? undefined,
    pictureUrl: sanitizeHttpsImageUrl(user.photoURL ?? undefined),
    connectedAt: now,
    lastIdentitySeenAt: now,
    youtubeAuthorizationState,
  };
}

export function storeInMemoryYouTubeToken(
  accessToken: string,
  accountSub: string,
  scopes: string[] = [YOUTUBE_READONLY_SCOPE],
  ttlMs = TOKEN_DEFAULT_TTL_MS
): InMemoryYouTubeToken {
  const now = Date.now();
  inMemoryToken = {
    accessToken,
    accountSub,
    grantedScopes: [...scopes],
    acquiredAt: now,
    expiresAt: now + ttlMs,
  };
  return inMemoryToken;
}

export function clearInMemoryYouTubeToken(): void {
  inMemoryToken = null;
}

export function hasValidInMemoryYouTubeToken(expectedSub?: string, now = Date.now()): boolean {
  if (!inMemoryToken) return false;
  if (expectedSub && inMemoryToken.accountSub !== expectedSub) return false;
  return now < inMemoryToken.expiresAt;
}

export function getInMemoryYouTubeAccessToken(expectedSub?: string): string | null {
  if (!hasValidInMemoryYouTubeToken(expectedSub)) {
    if (inMemoryToken && Date.now() >= inMemoryToken.expiresAt) {
      inMemoryToken = null;
    }
    return null;
  }
  return inMemoryToken?.accessToken ?? null;
}

export function getInMemoryTokenExpiry(expectedSub?: string): number | null {
  if (!hasValidInMemoryYouTubeToken(expectedSub)) return null;
  return inMemoryToken?.expiresAt ?? null;
}

function classifyFirebaseAuthError(error: unknown): GoogleConnectionError {
  const code = (error as { code?: string })?.code ?? '';
  const message =
    error instanceof Error ? error.message : 'Authentication request failed.';

  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return {
      code: 'popup-closed',
      message: 'Sign-in was canceled before completion.',
      recoverable: true,
    };
  }
  if (code === 'auth/popup-blocked') {
    return {
      code: 'popup-blocked',
      message: 'Pop-up was blocked by the browser. Allow pop-ups or continue in mobile/standalone mode.',
      recoverable: true,
    };
  }
  if (code === 'auth/unauthorized-domain') {
    const cfg = getGoogleAuthRuntimeConfig();
    return {
      code: 'unauthorized-domain',
      message: `Domain "${cfg.authDomain}" is not listed in Firebase Authorized domains (redirect handler: ${cfg.redirectHandlerUri}).`,
      recoverable: true,
    };
  }
  if (
    code === 'auth/access_denied' ||
    code === 'auth/user-cancelled' ||
    message.toLowerCase().includes('access_denied')
  ) {
    return {
      code: 'permission-denied',
      message: 'Google or YouTube permission was declined.',
      recoverable: true,
    };
  }
  if (code === 'auth/network-request-failed') {
    return {
      code: 'network-error',
      message: 'Network connection error while contacting Google.',
      recoverable: true,
    };
  }

  return {
    code: 'unknown',
    message,
    recoverable: true,
  };
}

function writeRedirectIntent(intent: RedirectIntentPayload): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(REDIRECT_INTENT_KEY, JSON.stringify(intent));
  } catch {
    // Ignore storage quota errors in restricted webviews
  }
}

function readAndClearRedirectIntent(): RedirectIntentPayload | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(REDIRECT_INTENT_KEY);
    window.sessionStorage.removeItem(REDIRECT_INTENT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<RedirectIntentPayload>;
    if (parsed.step === 'identity' || parsed.step === 'youtube-readonly') {
      return {
        step: parsed.step,
        expectedSub: parsed.expectedSub,
        startedAt: typeof parsed.startedAt === 'number' ? parsed.startedAt : Date.now(),
      };
    }
    return null;
  } catch {
    return null;
  }
}

function buildIdentityProvider(): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  return provider;
}

function buildYouTubeReadOnlyProvider(loginHint?: string): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  provider.addScope(YOUTUBE_READONLY_SCOPE);
  const customParams: Record<string, string> = {
    prompt: 'consent select_account',
    include_granted_scopes: 'false',
  };
  if (loginHint) {
    customParams.login_hint = loginHint;
  }
  provider.setCustomParameters(customParams);
  return provider;
}

export interface AuthFlowResolution {
  status: GoogleConnectionStatus;
  profile: GoogleIdentityProfile | null;
  accessTokenGranted: boolean;
  error?: GoogleConnectionError | null;
  redirectStarted?: boolean;
}

async function processCredentialResult(
  result: UserCredential,
  step: 'identity' | 'youtube-readonly'
): Promise<AuthFlowResolution> {
  const sub = extractGoogleSub(result.user);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  const token = credential?.accessToken;

  if (step === 'youtube-readonly' && token) {
    storeInMemoryYouTubeToken(token, sub, [YOUTUBE_READONLY_SCOPE]);
    const saved = await googleLocalRepository.upsertAccountSnapshot({
      sub,
      firebaseUid: result.user.uid,
      email: result.user.email ?? undefined,
      name: result.user.displayName ?? undefined,
      pictureUrl: sanitizeHttpsImageUrl(result.user.photoURL ?? undefined),
      youtubeAuthorizationState: 'authorized-before',
    });
    return {
      status: 'youtube-authorized',
      profile: saved,
      accessTokenGranted: true,
      error: null,
    };
  }

  if (step === 'youtube-readonly' && !token) {
    const saved = await googleLocalRepository.upsertAccountSnapshot({
      sub,
      firebaseUid: result.user.uid,
      email: result.user.email ?? undefined,
      name: result.user.displayName ?? undefined,
      pictureUrl: sanitizeHttpsImageUrl(result.user.photoURL ?? undefined),
      youtubeAuthorizationState: 'not-authorized',
    });
    return {
      status: 'permission-denied',
      profile: saved,
      accessTokenGranted: false,
      error: {
        code: 'permission-denied',
        message: 'YouTube read-only access was not granted by Google.',
        recoverable: true,
      },
    };
  }

  // Identity sign-in step only (never assumes YouTube API permission)
  clearInMemoryYouTubeToken();
  const saved = await googleLocalRepository.upsertAccountSnapshot({
    sub,
    firebaseUid: result.user.uid,
    email: result.user.email ?? undefined,
    name: result.user.displayName ?? undefined,
    pictureUrl: sanitizeHttpsImageUrl(result.user.photoURL ?? undefined),
  });
  return {
    status: 'google-signed-in',
    profile: saved,
    accessTokenGranted: false,
    error: null,
  };
}

export async function signInGoogleIdentity(): Promise<AuthFlowResolution> {
  const auth = getFirebaseAuthInstance();
  if (!auth) {
    return {
      status: 'error',
      profile: null,
      accessTokenGranted: false,
      error: {
        code: 'not-configured',
        message: 'Firebase Authentication is not configured in this environment.',
        recoverable: false,
      },
    };
  }

  const provider = buildIdentityProvider();
  const { shouldUseRedirectAuth } = getPlatformInfo();

  if (shouldUseRedirectAuth) {
    writeRedirectIntent({ step: 'identity', startedAt: Date.now() });
    await signInWithRedirect(auth, provider);
    return {
      status: 'loading',
      profile: null,
      accessTokenGranted: false,
      redirectStarted: true,
    };
  }

  try {
    const result = await signInWithPopup(auth, provider);
    return await processCredentialResult(result, 'identity');
  } catch (err) {
    const classified = classifyFirebaseAuthError(err);
    if (classified.code === 'popup-closed') {
      return {
        status: 'disconnected',
        profile: null,
        accessTokenGranted: false,
        error: null,
      };
    }
    return {
      status: classified.code === 'permission-denied' ? 'permission-denied' : 'error',
      profile: null,
      accessTokenGranted: false,
      error: classified,
    };
  }
}

export async function authorizeYouTubeReadOnly(
  loginHint?: string,
  expectedSub?: string
): Promise<AuthFlowResolution> {
  const auth = getFirebaseAuthInstance();
  if (!auth) {
    return {
      status: 'error',
      profile: null,
      accessTokenGranted: false,
      error: {
        code: 'not-configured',
        message: 'Firebase Authentication is not configured in this environment.',
        recoverable: false,
      },
    };
  }

  const provider = buildYouTubeReadOnlyProvider(loginHint);
  const { shouldUseRedirectAuth } = getPlatformInfo();
  const currentUser = auth.currentUser;

  if (shouldUseRedirectAuth) {
    writeRedirectIntent({
      step: 'youtube-readonly',
      expectedSub,
      startedAt: Date.now(),
    });
    if (currentUser) {
      await reauthenticateWithRedirect(currentUser, provider);
    } else {
      await signInWithRedirect(auth, provider);
    }
    return {
      status: 'loading',
      profile: null,
      accessTokenGranted: false,
      redirectStarted: true,
    };
  }

  try {
    const result = currentUser
      ? await reauthenticateWithPopup(currentUser, provider)
      : await signInWithPopup(auth, provider);
    return await processCredentialResult(result, 'youtube-readonly');
  } catch (err) {
    const classified = classifyFirebaseAuthError(err);
    const existingProfile = expectedSub
      ? (await googleLocalRepository.getAccountDataset(expectedSub)).account
      : await googleLocalRepository.getLatestAccount();

    if (classified.code === 'popup-closed') {
      return {
        status: existingProfile ? 'google-signed-in' : 'disconnected',
        profile: existingProfile,
        accessTokenGranted: false,
        error: null,
      };
    }
    if (classified.code === 'permission-denied' && existingProfile) {
      await googleLocalRepository.setYouTubeAuthorizationState(existingProfile.id, 'revoked');
    }
    return {
      status: classified.code === 'permission-denied' ? 'permission-denied' : 'error',
      profile: existingProfile,
      accessTokenGranted: false,
      error: classified,
    };
  }
}

export async function resolveRedirectAuthOnStartup(): Promise<AuthFlowResolution | null> {
  const auth = getFirebaseAuthInstance();
  if (!auth) return null;

  const intent = readAndClearRedirectIntent();
  try {
    const result = await getRedirectResult(auth);
    if (!result) return null;
    const step = intent?.step ?? (GoogleAuthProvider.credentialFromResult(result)?.accessToken ? 'youtube-readonly' : 'identity');
    return await processCredentialResult(result, step);
  } catch (err) {
    const classified = classifyFirebaseAuthError(err);
    const existing = await googleLocalRepository.getLatestAccount();
    return {
      status: classified.code === 'permission-denied' ? 'permission-denied' : 'error',
      profile: existing,
      accessTokenGranted: false,
      error: classified,
    };
  }
}

export function subscribeFirebaseIdentity(
  onUserChange: (profile: GoogleIdentityProfile | null) => void
): () => void {
  const auth = getFirebaseAuthInstance();
  if (!auth) return () => {};

  return onAuthStateChanged(auth, async (user) => {
    if (!user) {
      onUserChange(null);
      return;
    }
    const sub = extractGoogleSub(user);
    const saved = await googleLocalRepository.upsertAccountSnapshot({
      sub,
      firebaseUid: user.uid,
      email: user.email ?? undefined,
      name: user.displayName ?? undefined,
      pictureUrl: sanitizeHttpsImageUrl(user.photoURL ?? undefined),
    });
    onUserChange(saved);
  });
}

export async function revokeTokenBestEffort(token: string): Promise<boolean> {
  if (!token) return false;
  try {
    const res = await fetch('https://oauth2.googleapis.com/revoke', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({ token }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function disconnectGoogleSession(opts?: {
  sub?: string;
  revokeRemotePermission?: boolean;
  clearCachedData?: boolean;
}): Promise<{ revoked: boolean }> {
  const activeToken = inMemoryToken?.accessToken ?? null;
  clearInMemoryYouTubeToken();

  let revoked = false;
  if (opts?.revokeRemotePermission && activeToken) {
    revoked = await revokeTokenBestEffort(activeToken);
  }

  const auth = getFirebaseAuthInstance();
  if (auth) {
    await signOut(auth).catch(() => undefined);
  }

  if (opts?.sub) {
    if (opts.clearCachedData) {
      await googleLocalRepository.clearAccountCache(opts.sub);
    } else if (opts.revokeRemotePermission) {
      await googleLocalRepository.setYouTubeAuthorizationState(opts.sub, 'revoked');
    }
  }

  return { revoked };
}

export function mapApiErrorCodeToStatus(
  code: GoogleErrorCode,
  hasCachedData: boolean
): GoogleConnectionStatus {
  if (code === 'offline') {
    return hasCachedData ? 'offline-with-cache' : 'error';
  }
  if (code === 'unauthorized' || code === 'token-expired') {
    return 'token-expired';
  }
  if (code === 'insufficient-permission' || code === 'permission-denied') {
    return 'permission-denied';
  }
  return 'error';
}
