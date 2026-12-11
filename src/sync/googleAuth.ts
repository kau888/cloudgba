import type { GoogleUserInfo } from '../types';

const CLIENT_ID_STORAGE_KEY = 'cloudgba-google-client-id';
const TOKEN_STORAGE_KEY = 'cloudgba-google-token';
const USER_STORAGE_KEY = 'cloudgba-google-user';
const OAUTH_STATE_KEY = 'cloudgba-oauth-state';

const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';

interface StoredToken {
  accessToken: string;
  expiresAt: number;
}

export function getGoogleClientId(): string {
  const fromLocal = localStorage.getItem(CLIENT_ID_STORAGE_KEY)?.trim() ?? '';
  if (fromLocal) return fromLocal;
  const fromEnv = (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined)?.trim() ?? '';
  return fromEnv;
}

export function setGoogleClientId(clientId: string): void {
  const trimmed = clientId.trim();
  if (!trimmed) {
    localStorage.removeItem(CLIENT_ID_STORAGE_KEY);
  } else {
    localStorage.setItem(CLIENT_ID_STORAGE_KEY, trimmed);
  }
}

export function getRedirectUri(): string {
  return window.location.origin + window.location.pathname;
}

export function getStoredToken(): StoredToken | null {
  try {
    const raw = localStorage.getItem(TOKEN_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredToken;
    if (!parsed.accessToken || !parsed.expiresAt) return null;
    if (Date.now() >= parsed.expiresAt - 30_000) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function getStoredUser(): GoogleUserInfo | null {
  try {
    const raw = localStorage.getItem(USER_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as GoogleUserInfo) : null;
  } catch {
    return null;
  }
}

export function signOutGoogle(): void {
  const token = getStoredToken();
  localStorage.removeItem(TOKEN_STORAGE_KEY);
  localStorage.removeItem(USER_STORAGE_KEY);
  if (token) {
    fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token.accessToken)}`, {
      method: 'POST',
    }).catch(() => undefined);
  }
}

/**
 * Initiates Google OAuth 2.0 implicit redirect flow (no client_secret required,
 * compatible with COOP: same-origin on both Windows and Android).
 */
export function startGoogleSignIn(clientId = getGoogleClientId()): void {
  if (!clientId) {
    throw new Error('Please enter your Google OAuth Client ID first.');
  }
  const state = crypto.randomUUID();
  sessionStorage.setItem(OAUTH_STATE_KEY, state);

  const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  authUrl.searchParams.set('client_id', clientId);
  authUrl.searchParams.set('redirect_uri', getRedirectUri());
  authUrl.searchParams.set('response_type', 'token');
  authUrl.searchParams.set('scope', DRIVE_SCOPE);
  authUrl.searchParams.set('include_granted_scopes', 'true');
  authUrl.searchParams.set('prompt', 'consent select_account');
  authUrl.searchParams.set('state', state);

  window.location.assign(authUrl.toString());
}

/**
 * Processes an OAuth redirect hash fragment on startup, cleans the URL bar,
 * and stores the access token if valid.
 */
export async function handleOAuthRedirectCallback(): Promise<{
  signedIn: boolean;
  error?: string;
}> {
  const hash = window.location.hash;
  if (!hash || (!hash.includes('access_token=') && !hash.includes('error='))) {
    return { signedIn: getStoredToken() !== null };
  }

  const params = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash);
  const error = params.get('error');
  const accessToken = params.get('access_token');
  const expiresIn = Number(params.get('expires_in') ?? '3600');
  const returnedState = params.get('state');
  const expectedState = sessionStorage.getItem(OAUTH_STATE_KEY);
  sessionStorage.removeItem(OAUTH_STATE_KEY);

  // Clean token from URL immediately
  window.history.replaceState(null, document.title, getRedirectUri() + window.location.search);

  if (error) {
    return { signedIn: false, error: `Google sign-in failed: ${error}` };
  }

  if (expectedState && returnedState !== expectedState) {
    return { signedIn: false, error: 'Google sign-in state mismatch. Please try again.' };
  }

  if (!accessToken) {
    return { signedIn: false, error: 'Missing Google access token.' };
  }

  const expiresAt = Date.now() + expiresIn * 1000;
  localStorage.setItem(
    TOKEN_STORAGE_KEY,
    JSON.stringify({ accessToken, expiresAt } satisfies StoredToken),
  );

  try {
    const user = await fetchGoogleUserInfo(accessToken);
    if (user) {
      localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(user));
    }
  } catch {
    // Non-fatal; Drive calls still work with the token
  }

  return { signedIn: true };
}

export async function fetchGoogleUserInfo(accessToken: string): Promise<GoogleUserInfo | null> {
  const res = await fetch(
    'https://www.googleapis.com/drive/v3/about?fields=user(displayName,emailAddress,photoLink)',
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    },
  );
  if (!res.ok) return null;
  const data = (await res.json()) as { user?: GoogleUserInfo };
  return data.user ?? null;
}

export function getValidGoogleToken(): string | null {
  return getStoredToken()?.accessToken ?? null;
}
