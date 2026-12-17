import { UserSession } from '../types';
import { createId } from './format';

const ACCOUNTS_KEY = 'progressy.accounts.v1';
const SESSION_KEY = 'progressy.session.v1';
const ONBOARDED_KEY = 'progressy.authOnboarded.v1';

export const GUEST_LIMITS = {
  maxSchedules: 2,
  maxRuns: 3,
  allowSharing: false,
  allowStudioVoices: false,
};

interface StoredLocalAccount {
  id: string;
  name: string;
  email: string;
  salt: string;
  passwordHash: string;
  createdAt: number;
}

export function createGuestSession(): UserSession {
  return {
    id: 'guest',
    name: 'Guest',
    email: '',
    provider: 'guest',
    createdAt: Date.now(),
  };
}

export function loadSession(): UserSession | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as UserSession;
    if (parsed && parsed.id && parsed.provider) return parsed;
    return null;
  } catch {
    return null;
  }
}

export function saveSession(session: UserSession): void {
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    localStorage.setItem(ONBOARDED_KEY, '1');
  } catch {
    // Ignore storage errors
  }
}

export function hasCompletedAuthChoice(): boolean {
  try {
    return localStorage.getItem(ONBOARDED_KEY) === '1' || !!localStorage.getItem(SESSION_KEY);
  } catch {
    return false;
  }
}

export function signOutToGuest(): UserSession {
  const guest = createGuestSession();
  saveSession(guest);
  return guest;
}

async function hashPassword(password: string, salt: string): Promise<string> {
  const input = `${salt}:${password}`;
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const buf = new TextEncoder().encode(input);
    const digest = await crypto.subtle.digest('SHA-256', buf);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Fallback deterministic hash for non-secure contexts
  let hash = 0;
  for (let i = 0; i < input.length; i++) {
    hash = (hash << 5) - hash + input.charCodeAt(i);
    hash |= 0;
  }
  return `fb-${Math.abs(hash).toString(16)}`;
}

function loadAccounts(): StoredLocalAccount[] {
  try {
    const raw = localStorage.getItem(ACCOUNTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as StoredLocalAccount[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveAccounts(accounts: StoredLocalAccount[]): void {
  try {
    localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(accounts));
  } catch {
    // Ignore
  }
}

export async function registerLocalAccount(
  name: string,
  email: string,
  password: string
): Promise<{ session?: UserSession; error?: string }> {
  const cleanName = name.trim();
  const cleanEmail = email.trim().toLowerCase();

  if (cleanName.length < 2) {
    return { error: 'Please enter your name (at least 2 characters).' };
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return { error: 'Please enter a valid email address.' };
  }
  if (password.length < 6) {
    return { error: 'Password must be at least 6 characters.' };
  }

  const accounts = loadAccounts();
  if (accounts.some((a) => a.email === cleanEmail)) {
    return { error: 'An account with this email already exists. Try signing in instead.' };
  }

  const salt = createId('salt');
  const passwordHash = await hashPassword(password, salt);
  const account: StoredLocalAccount = {
    id: createId('usr'),
    name: cleanName,
    email: cleanEmail,
    salt,
    passwordHash,
    createdAt: Date.now(),
  };

  saveAccounts([...accounts, account]);
  const session: UserSession = {
    id: account.id,
    name: account.name,
    email: account.email,
    provider: 'local',
    createdAt: account.createdAt,
  };
  saveSession(session);
  return { session };
}

export async function loginLocalAccount(
  email: string,
  password: string
): Promise<{ session?: UserSession; error?: string }> {
  const cleanEmail = email.trim().toLowerCase();
  const accounts = loadAccounts();
  const found = accounts.find((a) => a.email === cleanEmail);
  if (!found) {
    return { error: 'No account found with that email. Create a new account instead.' };
  }

  const hash = await hashPassword(password, found.salt);
  if (hash !== found.passwordHash) {
    return { error: 'Incorrect password. Please try again.' };
  }

  const session: UserSession = {
    id: found.id,
    name: found.name,
    email: found.email,
    provider: 'local',
    createdAt: found.createdAt,
  };
  saveSession(session);
  return { session };
}

export function getGoogleClientId(): string {
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
  return env?.VITE_GOOGLE_CLIENT_ID?.trim() || '';
}

export function decodeGoogleJwtPayload(credential: string): {
  sub?: string;
  name?: string;
  email?: string;
  picture?: string;
} | null {
  try {
    const parts = credential.split('.');
    if (parts.length < 2) return null;
    let b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4) b64 += '=';
    const json = atob(b64);
    return JSON.parse(json);
  } catch {
    return null;
  }
}

export function loginWithGoogleProfile(profile: {
  id?: string;
  name: string;
  email: string;
  avatarUrl?: string;
}): UserSession {
  const cleanEmail = profile.email.trim().toLowerCase();
  const stableId = profile.id || `google-${cleanEmail.replace(/[^a-z0-9]/g, '_')}`;
  const session: UserSession = {
    id: stableId,
    name: profile.name.trim() || cleanEmail.split('@')[0] || 'Google User',
    email: cleanEmail,
    provider: 'google',
    avatarUrl: profile.avatarUrl,
    createdAt: Date.now(),
  };
  saveSession(session);
  return session;
}
