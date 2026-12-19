export type AlertMode = 'both' | 'tts' | 'ringtone' | 'silent';

export type RingtoneId =
  | 'chime'
  | 'zenBell'
  | 'digitalPulse'
  | 'fanfare'
  | 'softTap';

export type BlockCategory =
  | 'focus'
  | 'break'
  | 'prep'
  | 'exercise'
  | 'routine'
  | 'review';

export type BlockColor =
  | 'indigo'
  | 'cyan'
  | 'emerald'
  | 'amber'
  | 'rose'
  | 'violet'
  | 'orange'
  | 'slate';

export type AuthProvider = 'guest' | 'local' | 'google';

export interface UserSession {
  id: string;
  name: string;
  email: string;
  provider: AuthProvider;
  avatarUrl?: string;
  createdAt: number;
}

export type VoiceEngine = 'natural_browser' | 'openai' | 'elevenlabs';

export type AIParseProvider = 'gemini' | 'openai';

export type VoicePresetId =
  | 'warm_coach'
  | 'calm_studio'
  | 'crisp_guide'
  | 'gentle_companion';

export interface TimerBlock {
  id: string;
  label: string;
  durationSec: number;
  category: BlockCategory;
  color: BlockColor;
  alertMode: AlertMode;
  ringtone: RingtoneId;
  customAnnouncement?: string;
  notes?: string;
  autoAdvance: boolean;
  /** Optional per-block override for voice prompting upon ring ('inherit' | 'on' | 'off') */
  voicePromptOverride?: 'inherit' | 'on' | 'off';
}

export interface Schedule {
  id: string;
  name: string;
  description: string;
  tags: string[];
  blocks: TimerBlock[];
  createdAt: number;
  updatedAt: number;
  isTemplate?: boolean;
}

export interface BlockRunStat {
  blockId: string;
  label: string;
  color: BlockColor;
  category: BlockCategory;
  plannedSec: number;
  actualElapsedSec: number;
  pauseCount: number;
  pausedSec: number;
  restartCount: number;
  delayCount?: number;
  delayedSec?: number;
  skipped: boolean;
  completed: boolean;
  jumpedIntoCount: number;
}

export interface RunRecord {
  id: string;
  scheduleId: string;
  scheduleName: string;
  startedAt: number;
  endedAt: number;
  completedBlocks: number;
  totalBlocks: number;
  plannedTotalSec: number;
  actualActiveSec: number;
  totalPauses: number;
  totalPausedSec: number;
  totalRestarts: number;
  totalJumps: number;
  totalDelays?: number;
  adherenceScore: number; // 0-100
  blockStats: BlockRunStat[];
  status: 'completed' | 'ended_early';
}

export type RecommendationActionType =
  | 'split_block'
  | 'add_break_after'
  | 'shorten_block'
  | 'extend_block'
  | 'add_warmup'
  | 'info_only';

export interface Recommendation {
  id: string;
  scheduleId?: string;
  blockId?: string;
  severity: 'high' | 'medium' | 'positive';
  title: string;
  description: string;
  metricLabel: string;
  actionType: RecommendationActionType;
  actionLabel?: string;
  suggestedValueSec?: number;
}

export interface AppSettings {
  theme: 'dark' | 'light';
  masterMute: boolean;
  voiceEngine: VoiceEngine;
  voicePreset: VoicePresetId;
  speechRate: number; // 0.7 - 1.4
  speechPitch: number; // 0.8 - 1.2
  speechVoiceURI: string;
  openaiApiKey: string;
  openaiVoice: string;
  elevenlabsApiKey: string;
  elevenlabsVoiceId: string;
  aiParseProvider: AIParseProvider;
  geminiApiKey: string;
  geminiModel: string;
  openaiParseModel: string;
  voicePromptEnabled: boolean;
  voicePromptDelaySec: number; // Default 300 (5 min)
  voicePromptWindowSec: number; // Default 10s
  vibrateEnabled: boolean;
  notificationsEnabled: boolean;
  keepScreenAwake: boolean;
  defaultDisplayName: string;
}

export interface SharedPayload {
  version: 1;
  type: 'progress' | 'schedule';
  senderName: string;
  sharedAt: number;
  schedule: Schedule;
  run?: RunRecord;
}

export type NavTab = 'runner' | 'schedules' | 'analytics' | 'share';
