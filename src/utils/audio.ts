import {
  AlertMode,
  AppSettings,
  RingtoneId,
  TimerBlock,
  VoicePresetId,
} from '../types';
import { formatSpokenDuration } from './format';

export interface VoicePresetMeta {
  id: VoicePresetId;
  label: string;
  description: string;
  rate: number;
  pitch: number;
  preferredKeywords: string[];
}

export const VOICE_PRESETS: VoicePresetMeta[] = [
  {
    id: 'warm_coach',
    label: 'Warm Coach',
    description: 'Natural, conversational & encouraging pacing',
    rate: 0.96,
    pitch: 1.02,
    preferredKeywords: ['ava', 'aria', 'samantha', 'google us english', 'jenny', 'natural'],
  },
  {
    id: 'calm_studio',
    label: 'Calm Studio',
    description: 'Smooth, grounded narration with relaxed cadence',
    rate: 0.91,
    pitch: 0.95,
    preferredKeywords: ['andrew', 'brian', 'guy', 'daniel', 'google uk english male', 'natural'],
  },
  {
    id: 'crisp_guide',
    label: 'Crisp Guide',
    description: 'Clear, upbeat transitions for energetic blocks',
    rate: 1.03,
    pitch: 1.03,
    preferredKeywords: ['emma', 'sonia', 'google uk english female', 'karen', 'neural'],
  },
  {
    id: 'gentle_companion',
    label: 'Gentle Companion',
    description: 'Soft, unhurried reminders for mindful sessions',
    rate: 0.88,
    pitch: 1.05,
    preferredKeywords: ['moira', 'libby', 'michelle', 'serena', 'enhanced', 'natural'],
  },
];

export const OPENAI_VOICES = [
  { id: 'coral', label: 'Coral — Warm & expressive (Recommended)' },
  { id: 'sage', label: 'Sage — Calm & thoughtful' },
  { id: 'nova', label: 'Nova — Bright & conversational' },
  { id: 'shimmer', label: 'Shimmer — Soft & clear' },
  { id: 'alloy', label: 'Alloy — Balanced studio' },
  { id: 'onyx', label: 'Onyx — Deep & grounded' },
];

export const ELEVENLABS_VOICES = [
  { id: '21m00Tcm4TlvDq8ikWAM', label: 'Rachel — Calm & human (Recommended)' },
  { id: 'EXAVITQu4vr4xnSDxMaL', label: 'Bella — Warm & friendly' },
  { id: 'ErXwobaYiN019PkySvjV', label: 'Antoni — Well-rounded & clear' },
  { id: 'pNInz6obpgDQGcFmaJgB', label: 'Adam — Deep studio narrator' },
  { id: 'MF3mGyEYCl7XYWbV9V6O', label: 'Elli — Youthful & upbeat' },
];

export interface RankedVoice {
  voice: SpeechSynthesisVoice;
  score: number;
  tier: 'neural' | 'enhanced' | 'standard';
  badge: string;
}

const NEURAL_KEYWORDS = [
  'natural',
  'neural',
  'online',
  'wavenet',
  'siri',
  'ava',
  'andrew',
  'aria',
  'brian',
  'emma',
  'jenny',
  'guy',
  'sonia',
  'ryan',
  'libby',
];

const ENHANCED_KEYWORDS = [
  'google',
  'enhanced',
  'premium',
  'samantha',
  'karen',
  'daniel',
  'moira',
  'tessa',
  'serena',
];

const ROBOTIC_PENALTY_KEYWORDS = [
  'microsoft david',
  'microsoft zira',
  'microsoft mark',
  'espeak',
  'fred',
  'albert',
  'bad news',
  'bahh',
  'bells',
  'boing',
  'bubbles',
  'cellos',
  'trinoids',
  'whisper',
  'zarvox',
];

export function scoreVoiceNaturalness(voice: SpeechSynthesisVoice): RankedVoice {
  const lower = `${voice.name} ${voice.voiceURI}`.toLowerCase();
  let score = 20;
  let tier: RankedVoice['tier'] = 'standard';
  let badge = 'System';

  if (voice.lang.toLowerCase().startsWith('en')) score += 15;
  if (!voice.localService) score += 20; // Cloud/Online voices are typically neural

  if (NEURAL_KEYWORDS.some((kw) => lower.includes(kw))) {
    score += 100;
    tier = 'neural';
    badge = 'Neural Natural';
  } else if (ENHANCED_KEYWORDS.some((kw) => lower.includes(kw))) {
    score += 65;
    tier = 'enhanced';
    badge = 'Enhanced';
  }

  if (ROBOTIC_PENALTY_KEYWORDS.some((kw) => lower.includes(kw))) {
    score -= 60;
    tier = 'standard';
    badge = 'Legacy';
  }

  return { voice, score, tier, badge };
}

export function getRankedVoices(): RankedVoice[] {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return [];
  const raw = window.speechSynthesis.getVoices();
  return raw
    .map(scoreVoiceNaturalness)
    .sort((a, b) => b.score - a.score || a.voice.name.localeCompare(b.voice.name));
}

export function pickBestNaturalVoice(
  settings: AppSettings
): SpeechSynthesisVoice | null {
  const ranked = getRankedVoices();
  if (ranked.length === 0) return null;

  if (settings.speechVoiceURI) {
    const exact = ranked.find((r) => r.voice.voiceURI === settings.speechVoiceURI);
    if (exact) return exact.voice;
  }

  const preset = VOICE_PRESETS.find((p) => p.id === settings.voicePreset);
  if (preset) {
    const englishTop = ranked.filter(
      (r) => r.voice.lang.toLowerCase().startsWith('en') && r.score > 40
    );
    for (const kw of preset.preferredKeywords) {
      const hit = englishTop.find((r) =>
        r.voice.name.toLowerCase().includes(kw)
      );
      if (hit) return hit.voice;
    }
  }

  return ranked[0].voice;
}

let sharedAudioCtx: AudioContext | null = null;
const studioAudioCache = new Map<string, string>();
let activeHtmlAudio: HTMLAudioElement | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctx();
  }
  if (sharedAudioCtx.state === 'suspended') {
    sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

export function unlockAudioEngine(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    gain.gain.value = 0.0001;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.02);
  } catch {
    // Ignore autoplay restrictions until next user gesture
  }
}

export function playRingtone(ringtone: RingtoneId): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime + 0.02;

  const scheduleTone = (
    freq: number,
    startOffset: number,
    duration: number,
    type: OscillatorType = 'sine',
    peakGain = 0.22
  ) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now + startOffset);

    gain.gain.setValueAtTime(0.0001, now + startOffset);
    gain.gain.exponentialRampToValueAtTime(peakGain, now + startOffset + 0.018);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now + startOffset);
    osc.stop(now + startOffset + duration + 0.04);
  };

  switch (ringtone) {
    case 'chime':
      scheduleTone(523.25, 0, 0.35, 'sine', 0.22);
      scheduleTone(659.25, 0.14, 0.4, 'sine', 0.22);
      scheduleTone(783.99, 0.28, 0.55, 'triangle', 0.2);
      break;

    case 'zenBell':
      scheduleTone(432, 0, 1.4, 'sine', 0.25);
      scheduleTone(864, 0, 1.1, 'sine', 0.09);
      scheduleTone(1296, 0.02, 0.7, 'sine', 0.04);
      break;

    case 'digitalPulse':
      scheduleTone(880, 0, 0.12, 'square', 0.11);
      scheduleTone(880, 0.18, 0.12, 'square', 0.11);
      scheduleTone(1174.66, 0.36, 0.24, 'triangle', 0.18);
      break;

    case 'fanfare':
      scheduleTone(523.25, 0, 0.2, 'triangle', 0.2);
      scheduleTone(659.25, 0.13, 0.2, 'triangle', 0.2);
      scheduleTone(783.99, 0.26, 0.2, 'triangle', 0.22);
      scheduleTone(1046.5, 0.39, 0.65, 'sine', 0.25);
      break;

    case 'softTap':
      scheduleTone(392.0, 0, 0.18, 'sine', 0.22);
      scheduleTone(587.33, 0.15, 0.32, 'sine', 0.2);
      break;
  }
}

export function playPromptReadyTone(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  const now = ctx.currentTime + 0.01;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(660, now);
  osc.frequency.exponentialRampToValueAtTime(880, now + 0.11);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(0.14, now + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + 0.18);
}

export function playCompletionChord(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  const now = ctx.currentTime + 0.02;
  const notes = [523.25, 659.25, 783.99, 1046.5];
  notes.forEach((freq, idx) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, now + idx * 0.12);
    gain.gain.setValueAtTime(0.0001, now + idx * 0.12);
    gain.gain.exponentialRampToValueAtTime(0.2, now + idx * 0.12 + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.12 + 0.8);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now + idx * 0.12);
    osc.stop(now + idx * 0.12 + 0.85);
  });
}

export function stopAllSpeech(): void {
  if (activeHtmlAudio) {
    activeHtmlAudio.pause();
    activeHtmlAudio.currentTime = 0;
    activeHtmlAudio = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore
    }
  }
}

async function playBlobUrl(url: string): Promise<void> {
  return new Promise((resolve) => {
    stopAllSpeech();
    const audio = new Audio(url);
    activeHtmlAudio = audio;
    const finish = () => {
      if (activeHtmlAudio === audio) activeHtmlAudio = null;
      resolve();
    };
    audio.onended = finish;
    audio.onerror = finish;
    audio.play().catch(finish);
  });
}

async function speakWithOpenAI(text: string, settings: AppSettings): Promise<boolean> {
  if (!settings.openaiApiKey.trim()) return false;
  const voice = settings.openaiVoice || 'coral';
  const cacheKey = `openai:${voice}:${text}`;
  const cached = studioAudioCache.get(cacheKey);
  if (cached) {
    await playBlobUrl(cached);
    return true;
  }

  try {
    const res = await fetch('https://api.openai.com/v1/audio/speech', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${settings.openaiApiKey.trim()}`,
      },
      body: JSON.stringify({
        model: 'gpt-4o-mini-tts',
        voice,
        input: text,
        instructions: 'Speak in a warm, natural, human coaching tone.',
      }),
    });
    if (!res.ok) return false;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    studioAudioCache.set(cacheKey, url);
    await playBlobUrl(url);
    return true;
  } catch {
    return false;
  }
}

async function speakWithElevenLabs(text: string, settings: AppSettings): Promise<boolean> {
  if (!settings.elevenlabsApiKey.trim()) return false;
  const voiceId = settings.elevenlabsVoiceId || '21m00Tcm4TlvDq8ikWAM';
  const cacheKey = `11labs:${voiceId}:${text}`;
  const cached = studioAudioCache.get(cacheKey);
  if (cached) {
    await playBlobUrl(cached);
    return true;
  }

  try {
    const res = await fetch(
      `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'xi-api-key': settings.elevenlabsApiKey.trim(),
          Accept: 'audio/mpeg',
        },
        body: JSON.stringify({
          text,
          model_id: 'eleven_turbo_v2_5',
          voice_settings: { stability: 0.45, similarity_boost: 0.78 },
        }),
      }
    );
    if (!res.ok) return false;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    studioAudioCache.set(cacheKey, url);
    await playBlobUrl(url);
    return true;
  } catch {
    return false;
  }
}

function speakWithNaturalBrowserVoice(
  text: string,
  settings: AppSettings
): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      resolve();
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      const preset = VOICE_PRESETS.find((p) => p.id === settings.voicePreset);
      utter.rate = settings.speechRate || preset?.rate || 0.96;
      utter.pitch = settings.speechPitch || preset?.pitch || 1.0;
      utter.volume = 1.0;

      const bestVoice = pickBestNaturalVoice(settings);
      if (bestVoice) utter.voice = bestVoice;

      let settled = false;
      const done = () => {
        if (!settled) {
          settled = true;
          resolve();
        }
      };

      utter.onend = done;
      utter.onerror = done;
      window.speechSynthesis.speak(utter);

      // Safety fallback timeout so voice prompt countdown always starts even if browser misses onend
      const estMs = Math.min(9000, Math.max(2200, text.length * 75));
      window.setTimeout(done, estMs);
    } catch {
      resolve();
    }
  });
}

export async function speakAnnouncement(
  text: string,
  settings: AppSettings
): Promise<void> {
  if (settings.masterMute) return;

  if (settings.voiceEngine === 'openai' && settings.openaiApiKey.trim()) {
    const ok = await speakWithOpenAI(text, settings);
    if (ok) return;
  }

  if (settings.voiceEngine === 'elevenlabs' && settings.elevenlabsApiKey.trim()) {
    const ok = await speakWithElevenLabs(text, settings);
    if (ok) return;
  }

  await speakWithNaturalBrowserVoice(text, settings);
}

export function buildTransitionSpeech(
  finishedBlock: TimerBlock,
  nextBlock: TimerBlock | null
): string {
  if (finishedBlock.customAnnouncement?.trim()) {
    return finishedBlock.customAnnouncement.trim();
  }
  if (!nextBlock) {
    return `Nice work. ${finishedBlock.label} is complete, and your entire schedule is finished.`;
  }
  const dur = formatSpokenDuration(nextBlock.durationSec);
  return `${finishedBlock.label} is complete. Moving into ${nextBlock.label}, for ${dur}.`;
}

export function buildVoicePromptSpeech(
  finishedBlock: TimerBlock,
  nextBlock: TimerBlock,
  delaySec: number
): string {
  const delayText = formatSpokenDuration(delaySec);
  if (finishedBlock.customAnnouncement?.trim()) {
    return `${finishedBlock.customAnnouncement.trim()} Say okay to start ${nextBlock.label}, or say hold on for ${delayText} more.`;
  }
  return `${finishedBlock.label} is up. Next is ${nextBlock.label}. Say okay to continue, or say hold on for ${delayText} more.`;
}

export function triggerBlockAlert(
  finishedBlock: TimerBlock,
  nextBlock: TimerBlock | null,
  settings: AppSettings,
  customSpokenOverride?: string
): { message: string; speechDone: Promise<void> } {
  const message =
    customSpokenOverride || buildTransitionSpeech(finishedBlock, nextBlock);
  const mode: AlertMode = finishedBlock.alertMode;

  let speechDone: Promise<void> = Promise.resolve();

  if (!settings.masterMute) {
    if (mode === 'ringtone' || mode === 'both') {
      if (!nextBlock) {
        playCompletionChord();
      } else {
        playRingtone(finishedBlock.ringtone);
      }
    }

    if (mode === 'tts' || mode === 'both') {
      const delayMs = mode === 'both' ? 480 : 0;
      speechDone = new Promise((resolve) => {
        window.setTimeout(() => {
          speakAnnouncement(message, settings).then(resolve);
        }, delayMs);
      });
    }
  }

  if (settings.vibrateEnabled && typeof navigator !== 'undefined' && 'vibrate' in navigator) {
    try {
      navigator.vibrate(nextBlock ? [180, 90, 180] : [220, 90, 220, 90, 320]);
    } catch {
      // Ignore unsupported vibrate
    }
  }

  if (
    settings.notificationsEnabled &&
    typeof Notification !== 'undefined' &&
    Notification.permission === 'granted'
  ) {
    try {
      new Notification(
        nextBlock ? `Up Next: ${nextBlock.label}` : 'Schedule Complete!',
        {
          body: message,
          icon: '/icon.svg',
          silent: mode === 'silent',
        }
      );
    } catch {
      // Ignore notification failure
    }
  }

  return { message, speechDone };
}

export async function requestNotificationPermission(): Promise<
  NotificationPermission | 'unsupported'
> {
  if (typeof Notification === 'undefined') return 'unsupported';
  if (Notification.permission === 'granted') return 'granted';
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

export interface WakeLockController {
  acquire: () => Promise<boolean>;
  release: () => Promise<void>;
}

export function createWakeLockController(): WakeLockController {
  let sentinel: WakeLockSentinel | null = null;
  return {
    async acquire() {
      try {
        if ('wakeLock' in navigator && navigator.wakeLock) {
          sentinel = await navigator.wakeLock.request('screen');
          return true;
        }
      } catch {
        return false;
      }
      return false;
    },
    async release() {
      try {
        if (sentinel) {
          await sentinel.release();
          sentinel = null;
        }
      } catch {
        sentinel = null;
      }
    },
  };
}
