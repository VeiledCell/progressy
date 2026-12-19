import { STARTER_SCHEDULES } from '../data/presets';
import { AppSettings, RunRecord, Schedule, SharedPayload } from '../types';
import { createSampleStarterRuns } from './analytics';

function userKey(userId: string, suffix: string): string {
  return `progressy.u.${userId || 'guest'}.${suffix}.v1`;
}

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'dark',
  masterMute: false,
  voiceEngine: 'natural_browser',
  voicePreset: 'warm_coach',
  speechRate: 0.98,
  speechPitch: 1.0,
  speechVoiceURI: '',
  openaiApiKey: '',
  openaiVoice: 'coral',
  elevenlabsApiKey: '',
  elevenlabsVoiceId: '21m00Tcm4TlvDq8ikWAM', // Rachel
  aiParseProvider: 'gemini',
  geminiApiKey: '',
  geminiModel: 'gemini-2.5-flash',
  openaiParseModel: 'gpt-4o-mini',
  voicePromptEnabled: true,
  voicePromptDelaySec: 300, // 5 minutes default
  voicePromptWindowSec: 10, // 10 seconds default
  vibrateEnabled: true,
  notificationsEnabled: false,
  keepScreenAwake: true,
  defaultDisplayName: 'Alex',
};

export function loadSchedules(userId = 'guest'): Schedule[] {
  try {
    const key = userKey(userId, 'schedules');
    const raw = localStorage.getItem(key);
    if (!raw) {
      const initial =
        userId === 'guest' ? STARTER_SCHEDULES.slice(0, 2) : STARTER_SCHEDULES;
      localStorage.setItem(key, JSON.stringify(initial));
      return initial;
    }
    const parsed = JSON.parse(raw) as Schedule[];
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return userId === 'guest' ? STARTER_SCHEDULES.slice(0, 2) : STARTER_SCHEDULES;
    }
    return parsed;
  } catch {
    return STARTER_SCHEDULES;
  }
}

export function saveSchedules(schedules: Schedule[], userId = 'guest'): void {
  try {
    localStorage.setItem(userKey(userId, 'schedules'), JSON.stringify(schedules));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadRuns(userId = 'guest'): RunRecord[] {
  try {
    const key = userKey(userId, 'runs');
    const initKey = userKey(userId, 'runsInit');
    const raw = localStorage.getItem(key);
    const initialized = localStorage.getItem(initKey);
    if (!raw && !initialized) {
      const sample = createSampleStarterRuns();
      localStorage.setItem(key, JSON.stringify(sample));
      localStorage.setItem(initKey, '1');
      return sample;
    }
    if (!raw) return [];
    const parsed = JSON.parse(raw) as RunRecord[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveRuns(runs: RunRecord[], userId = 'guest'): void {
  try {
    localStorage.setItem(userKey(userId, 'runs'), JSON.stringify(runs));
  } catch {
    // Ignore
  }
}

export function loadSettings(userId = 'guest'): AppSettings {
  try {
    const raw = localStorage.getItem(userKey(userId, 'settings'));
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<AppSettings>) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: AppSettings, userId = 'guest'): void {
  try {
    localStorage.setItem(userKey(userId, 'settings'), JSON.stringify(settings));
  } catch {
    // Ignore
  }
}

export function loadActiveScheduleId(fallbackId: string, userId = 'guest'): string {
  try {
    return localStorage.getItem(userKey(userId, 'activeScheduleId')) || fallbackId;
  } catch {
    return fallbackId;
  }
}

export function saveActiveScheduleId(id: string, userId = 'guest'): void {
  try {
    localStorage.setItem(userKey(userId, 'activeScheduleId'), id);
  } catch {
    // Ignore
  }
}

/** Merge guest schedules & runs into a newly authenticated account if the account has no saved data yet */
export function migrateGuestDataToUser(targetUserId: string): void {
  if (!targetUserId || targetUserId === 'guest') return;
  try {
    const targetSchedKey = userKey(targetUserId, 'schedules');
    if (!localStorage.getItem(targetSchedKey)) {
      const guestSchedules = loadSchedules('guest');
      // Include all starter schedules plus any custom guest schedules
      const merged = [...guestSchedules];
      STARTER_SCHEDULES.forEach((starter) => {
        if (!merged.some((m) => m.id === starter.id)) {
          merged.push(starter);
        }
      });
      localStorage.setItem(targetSchedKey, JSON.stringify(merged));
    }

    const targetRunsKey = userKey(targetUserId, 'runs');
    if (!localStorage.getItem(targetRunsKey)) {
      const guestRuns = loadRuns('guest');
      localStorage.setItem(targetRunsKey, JSON.stringify(guestRuns));
      localStorage.setItem(userKey(targetUserId, 'runsInit'), '1');
    }
  } catch {
    // Ignore migration issues
  }
}

// URL-safe UTF-8 Base64 encoding for sharing progress & schedules with friends
function encodeUtf8Base64Url(jsonStr: string): string {
  const bytes = new TextEncoder().encode(jsonStr);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function decodeUtf8Base64Url(b64Url: string): string {
  let b64 = b64Url.replace(/-/g, '+').replace(/_/g, '/');
  while (b64.length % 4) b64 += '=';
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

export function buildShareLink(payload: SharedPayload): string {
  const encoded = encodeUtf8Base64Url(JSON.stringify(payload));
  const base = `${window.location.origin}${window.location.pathname}`;
  return `${base}#share=${encoded}`;
}

export function parseShareLinkFromHash(hash: string): SharedPayload | null {
  if (!hash || !hash.includes('share=')) return null;
  try {
    const token = hash.split('share=')[1].split('&')[0];
    if (!token) return null;
    const json = decodeUtf8Base64Url(token);
    const parsed = JSON.parse(json) as SharedPayload;
    if (
      parsed &&
      parsed.version === 1 &&
      parsed.schedule &&
      Array.isArray(parsed.schedule.blocks)
    ) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}
