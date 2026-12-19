import type { User } from '@supabase/supabase-js';
import { AuthProvider, UserSession } from '../types';
import { isSupabaseConfigured, supabase } from './supabaseClient';

const SESSION_KEY = 'progressy.session.v1';
const ONBOARDED_KEY = 'progressy.authOnboarded.v1';

export const GUEST_LIMITS = {
  maxSchedules: 2,
  maxRuns: 3,
  allowSharing: false,
  allowStudioVoices: false,
};

export function createGuestSession(): UserSession {
  return {
    id: 'guest',
    name: 'Guest',
    email: '',
    provider: 'guest',
    createdAt: Date.now(),
  };
}

export function supabaseUserToSession(user: User): UserSession {
  const providerRaw = user.app_metadata?.provider;
  const provider: AuthProvider = providerRaw === 'google' ? 'google' : 'local';
  const meta = user.user_metadata || {};
  const email = user.email || '';
  const name =
    (typeof meta.full_name === 'string' && meta.full_name.trim()) ||
    (typeof meta.name === 'string' && meta.name.trim()) ||
    (email ? email.split('@')[0] : 'progressy User');
  const avatarUrl =
    (typeof meta.avatar_url === 'string' && meta.avatar_url) ||
    (typeof meta.picture === 'string' && meta.picture) ||
    undefined;

  return {
    id: user.id,
    name,
    email,
    provider,
    avatarUrl,
    createdAt: user.created_at ? new Date(user.created_at).getTime() : Date.now(),
  };
}

export function loadCachedSession(): UserSession | null {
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

export function saveCachedSession(session: UserSession): void {
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    localStorage.setItem(ONBOARDED_KEY, '1');
  } catch {
    // Ignore storage errors
  }
}

export function hasCompletedAuthChoice(): boolean {
  try {
    return (
      localStorage.getItem(ONBOARDED_KEY) === '1' ||
      Boolean(localStorage.getItem(SESSION_KEY))
    );
  } catch {
    return false;
  }
}

export async function getActiveSupabaseSession(): Promise<UserSession | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.auth.getSession();
  if (error || !data.session?.user) return null;
  const session = supabaseUserToSession(data.session.user);
  saveCachedSession(session);
  return session;
}

export async function signUpWithEmail(
  name: string,
  email: string,
  password: string
): Promise<{
  session?: UserSession;
  needsEmailConfirmation?: boolean;
  error?: string;
}> {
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
  if (!supabase || !isSupabaseConfigured) {
    return { error: 'Cloud authentication is not configured for this build.' };
  }

  const { data, error } = await supabase.auth.signUp({
    email: cleanEmail,
    password,
    options: {
      data: { full_name: cleanName },
      emailRedirectTo: window.location.origin,
    },
  });

  if (error) {
    return { error: error.message };
  }

  if (data.session?.user) {
    const session = supabaseUserToSession(data.session.user);
    saveCachedSession(session);
    return { session };
  }

  if (data.user) {
    // Supabase returns an obfuscated user with empty identities[] when email already exists (e.g. via Google)
    if (Array.isArray(data.user.identities) && data.user.identities.length === 0) {
      return {
        error:
          'An account with this email already exists (possibly via Google). Sign in with Google, or use "Forgot password?" to add a local password to that account.',
      };
    }
    // Supabase created the user and sent a confirmation email
    return { needsEmailConfirmation: true };
  }

  return { error: 'Could not create account. Please try again.' };
}

export async function signInWithEmail(
  email: string,
  password: string
): Promise<{ session?: UserSession; error?: string }> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !password) {
    return { error: 'Enter your email and password.' };
  }
  if (!supabase || !isSupabaseConfigured) {
    return { error: 'Cloud authentication is not configured for this build.' };
  }

  const { data, error } = await supabase.auth.signInWithPassword({
    email: cleanEmail,
    password,
  });

  if (error) {
    return { error: error.message };
  }
  if (!data.user) {
    return { error: 'Sign in failed. Please check your credentials.' };
  }

  const session = supabaseUserToSession(data.user);
  saveCachedSession(session);
  return { session };
}

export function getGoogleClientId(): string {
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
  return env?.VITE_GOOGLE_CLIENT_ID?.trim() || '';
}

export async function createGoogleNonce(): Promise<{ rawNonce: string; hashedNonce: string }> {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  const rawNonce = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(rawNonce));
  const hashedNonce = Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, '0')
  ).join('');
  return { rawNonce, hashedNonce };
}

export async function signInWithGoogleIdToken(
  idToken: string,
  nonce?: string
): Promise<{ session?: UserSession; error?: string }> {
  if (!supabase || !isSupabaseConfigured) {
    return { error: 'Cloud authentication is not configured for this build.' };
  }
  const { data, error } = await supabase.auth.signInWithIdToken({
    provider: 'google',
    token: idToken,
    nonce,
  });
  if (error) {
    if (
      error.message.toLowerCase().includes('provider') ||
      error.message.toLowerCase().includes('client')
    ) {
      return {
        error: `${error.message}. Make sure Google is enabled in Supabase Auth → Providers with your Google Client ID.`,
      };
    }
    return { error: error.message };
  }
  if (!data.user) {
    return { error: 'Google sign-in did not return a user session.' };
  }
  const session = supabaseUserToSession(data.user);
  saveCachedSession(session);
  return { session };
}

export async function signInWithGoogleOAuth(): Promise<{ error?: string }> {
  if (!supabase || !isSupabaseConfigured) {
    return { error: 'Cloud authentication is not configured for this build.' };
  }

  const { error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: window.location.origin,
    },
  });

  if (error) {
    if (error.message.toLowerCase().includes('provider')) {
      return {
        error:
          'Google Sign-In is not yet enabled in your Supabase dashboard (Auth → Providers → Google). You can sign in with Email & Password right now!',
      };
    }
    return { error: error.message };
  }
  return {};
}

export async function sendPasswordResetEmail(
  email: string
): Promise<{ error?: string }> {
  const cleanEmail = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return { error: 'Please enter a valid email address.' };
  }
  if (!supabase || !isSupabaseConfigured) {
    return { error: 'Cloud authentication is not configured for this build.' };
  }

  const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
    redirectTo: window.location.origin,
  });
  if (error) return { error: error.message };
  return {};
}

export async function updateAccountPassword(
  newPassword: string
): Promise<{ session?: UserSession; error?: string }> {
  if (newPassword.length < 6) {
    return { error: 'Password must be at least 6 characters.' };
  }
  if (!supabase || !isSupabaseConfigured) {
    return { error: 'Cloud authentication is not configured for this build.' };
  }

  const { data, error } = await supabase.auth.updateUser({
    password: newPassword,
  });
  if (error) return { error: error.message };
  if (data.user) {
    const session = supabaseUserToSession(data.user);
    saveCachedSession(session);
    return { session };
  }
  return {};
}

export async function updateAccountDisplayName(
  displayName: string
): Promise<{ session?: UserSession; error?: string }> {
  const clean = displayName.trim();
  if (clean.length < 2) {
    return { error: 'Display name must be at least 2 characters.' };
  }
  if (!supabase || !isSupabaseConfigured) {
    return { error: 'Cloud authentication is not configured for this build.' };
  }

  const { data, error } = await supabase.auth.updateUser({
    data: { full_name: clean },
  });
  if (error) return { error: error.message };
  if (data.user) {
    const session = supabaseUserToSession(data.user);
    saveCachedSession(session);
    return { session };
  }
  return {};
}

export interface LinkedIdentityInfo {
  id: string;
  provider: string;
  email?: string;
}

export async function getLinkedIdentities(): Promise<LinkedIdentityInfo[]> {
  if (!supabase || !isSupabaseConfigured) return [];
  const { data, error } = await supabase.auth.getUserIdentities();
  if (error || !data?.identities) return [];
  return data.identities.map((ident) => ({
    id: ident.identity_id || ident.id,
    provider: ident.provider,
    email:
      typeof ident.identity_data?.email === 'string'
        ? ident.identity_data.email
        : undefined,
  }));
}

export async function signOutAccount(): Promise<UserSession> {
  if (supabase) {
    await supabase.auth.signOut().catch(() => {});
  }
  const guest = createGuestSession();
  saveCachedSession(guest);
  return guest;
}
