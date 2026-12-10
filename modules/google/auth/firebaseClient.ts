'use client';

import { initializeApp, getApps, getApp, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  setPersistence,
  browserLocalPersistence,
  type Auth,
} from 'firebase/auth';
import { getPlatformInfo } from '@/lib/platform';
import type { GoogleAuthRuntimeConfig } from '@/modules/google/auth/googleConnection.types';

let cachedApp: FirebaseApp | null = null;
let cachedAuth: Auth | null = null;
let persistenceInitialized = false;

interface EnvFirebaseConfig {
  projectId: string;
  authDomain: string;
  apiKey: string;
  appId: string;
  storageBucket: string;
  messagingSenderId: string;
  oAuthClientId: string;
}

function readEnvFirebaseConfig(): EnvFirebaseConfig {
  // Static property access is required so Next.js inlines NEXT_PUBLIC_* vars at build time.
  const projectId = (process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || '').trim();
  const explicitAuthDomain = (process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN || '').trim();
  const authDomain =
    explicitAuthDomain || (projectId ? `${projectId}.firebaseapp.com` : '');
  const apiKey = (process.env.NEXT_PUBLIC_FIREBASE_API_KEY || '').trim();
  const appId = (process.env.NEXT_PUBLIC_FIREBASE_APP_ID || '').trim();
  const storageBucket = (process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET || '').trim();
  const messagingSenderId = (process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID || '').trim();
  const oAuthClientId = (process.env.NEXT_PUBLIC_FIREBASE_OAUTH_CLIENT_ID || '').trim();

  return {
    projectId,
    authDomain,
    apiKey,
    appId,
    storageBucket,
    messagingSenderId,
    oAuthClientId,
  };
}

export function isEphemeralPreviewHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return (
    lower === 'localhost' ||
    lower === '127.0.0.1' ||
    lower.endsWith('.run.app') ||
    lower.endsWith('.googleusercontent.com') ||
    lower.endsWith('.firebaseapp.com') ||
    lower.endsWith('.web.app')
  );
}

export function resolveEffectiveAuthDomain(): string {
  const env = readEnvFirebaseConfig();
  const explicitAuthDomain = (process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN || '').trim();

  if (typeof window !== 'undefined' && window.location.protocol === 'https:') {
    const hostname = window.location.hostname || '';
    const { shouldUseRedirectAuth } = getPlatformInfo();
    // Use first-party /__/auth/* proxy domain on custom production HTTPS domains during
    // mobile/iOS/PWA redirect auth to bypass Safari ITP. On AI Studio *.run.app previews
    // and Desktop pop-up flows, keep firebaseapp.com so Google OAuth redirect_uri matches.
    if (hostname && !isEphemeralPreviewHost(hostname) && shouldUseRedirectAuth) {
      return explicitAuthDomain || window.location.host;
    }
  }

  return env.authDomain;
}

export function getGoogleAuthRuntimeConfig(): GoogleAuthRuntimeConfig {
  const env = readEnvFirebaseConfig();
  const authDomain = resolveEffectiveAuthDomain();
  const configured = Boolean(
    env.projectId &&
      env.apiKey &&
      env.appId &&
      env.projectId !== 'remixed-project-id' &&
      !env.apiKey.includes('MY_')
  );

  const origin =
    typeof window !== 'undefined'
      ? window.location.origin
      : authDomain
        ? `https://${authDomain}`
        : '';

  return {
    configured,
    projectId: env.projectId,
    authDomain,
    redirectHandlerUri: origin ? `${origin}/__/auth/handler` : '/__/auth/handler',
    hasPublicYouTubeApiKey: Boolean(process.env.NEXT_PUBLIC_YOUTUBE_API_KEY?.trim()),
    oAuthClientId: env.oAuthClientId || undefined,
  };
}

export function getFirebaseAuthInstance(): Auth | null {
  if (typeof window === 'undefined') return null;

  const env = readEnvFirebaseConfig();
  const runtimeCfg = getGoogleAuthRuntimeConfig();
  if (!runtimeCfg.configured) return null;

  if (!cachedApp) {
    const effectiveConfig = {
      apiKey: env.apiKey,
      authDomain: runtimeCfg.authDomain || env.authDomain,
      projectId: runtimeCfg.projectId,
      appId: env.appId,
      ...(env.storageBucket ? { storageBucket: env.storageBucket } : {}),
      ...(env.messagingSenderId ? { messagingSenderId: env.messagingSenderId } : {}),
    };
    cachedApp = getApps().length ? getApp() : initializeApp(effectiveConfig);
  }

  if (!cachedAuth) {
    cachedAuth = getAuth(cachedApp);
  }

  if (!persistenceInitialized && cachedAuth) {
    persistenceInitialized = true;
    void setPersistence(cachedAuth, browserLocalPersistence).catch(() => undefined);
  }

  return cachedAuth;
}
