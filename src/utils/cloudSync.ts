import { STARTER_SCHEDULES } from '../data/presets';
import { AppSettings, RunRecord, Schedule } from '../types';
import { DEFAULT_SETTINGS, loadRuns, loadSchedules, loadSettings } from './storage';
import { supabase } from './supabaseClient';

interface ScheduleRow {
  user_id: string;
  id: string;
  name: string;
  description: string;
  tags: string[];
  blocks: Schedule['blocks'];
  is_template: boolean;
  created_at: string;
  updated_at: string;
}

interface RunRecordRow {
  user_id: string;
  id: string;
  schedule_id: string;
  schedule_name: string;
  started_at: string;
  ended_at: string;
  completed_blocks: number;
  total_blocks: number;
  planned_total_sec: number;
  actual_active_sec: number;
  total_pauses: number;
  total_paused_sec: number;
  total_restarts: number;
  total_jumps: number;
  total_delays: number;
  adherence_score: number;
  block_stats: RunRecord['blockStats'];
  status: 'completed' | 'ended_early';
}

interface UserSettingsRow {
  user_id: string;
  active_schedule_id: string | null;
  settings: Partial<AppSettings>;
  updated_at: string;
}

function scheduleToRow(userId: string, s: Schedule): ScheduleRow {
  return {
    user_id: userId,
    id: s.id,
    name: s.name,
    description: s.description || '',
    tags: s.tags || [],
    blocks: s.blocks || [],
    is_template: Boolean(s.isTemplate),
    created_at: new Date(s.createdAt || Date.now()).toISOString(),
    updated_at: new Date(s.updatedAt || Date.now()).toISOString(),
  };
}

function rowToSchedule(row: ScheduleRow): Schedule {
  return {
    id: row.id,
    name: row.name,
    description: row.description || '',
    tags: Array.isArray(row.tags) ? row.tags : [],
    blocks: Array.isArray(row.blocks) ? row.blocks : [],
    isTemplate: Boolean(row.is_template),
    createdAt: new Date(row.created_at).getTime(),
    updatedAt: new Date(row.updated_at).getTime(),
  };
}

function runToRow(userId: string, r: RunRecord): RunRecordRow {
  return {
    user_id: userId,
    id: r.id,
    schedule_id: r.scheduleId,
    schedule_name: r.scheduleName,
    started_at: new Date(r.startedAt).toISOString(),
    ended_at: new Date(r.endedAt).toISOString(),
    completed_blocks: r.completedBlocks,
    total_blocks: r.totalBlocks,
    planned_total_sec: r.plannedTotalSec,
    actual_active_sec: r.actualActiveSec,
    total_pauses: r.totalPauses,
    total_paused_sec: r.totalPausedSec,
    total_restarts: r.totalRestarts,
    total_jumps: r.totalJumps,
    total_delays: r.totalDelays || 0,
    adherence_score: r.adherenceScore,
    block_stats: r.blockStats || [],
    status: r.status,
  };
}

function rowToRun(row: RunRecordRow): RunRecord {
  return {
    id: row.id,
    scheduleId: row.schedule_id,
    scheduleName: row.schedule_name,
    startedAt: new Date(row.started_at).getTime(),
    endedAt: new Date(row.ended_at).getTime(),
    completedBlocks: row.completed_blocks,
    totalBlocks: row.total_blocks,
    plannedTotalSec: row.planned_total_sec,
    actualActiveSec: row.actual_active_sec,
    totalPauses: row.total_pauses,
    totalPausedSec: row.total_paused_sec,
    totalRestarts: row.total_restarts,
    totalJumps: row.total_jumps,
    totalDelays: row.total_delays || 0,
    adherenceScore: row.adherence_score,
    blockStats: Array.isArray(row.block_stats) ? row.block_stats : [],
    status: row.status,
  };
}

/** Keep OpenAI/ElevenLabs voice keys local; sync Gemini API key & preferences to the user's RLS-protected account */
function sanitizeSettingsForCloud(settings: AppSettings): Partial<AppSettings> {
  const {
    openaiApiKey: _o,
    elevenlabsApiKey: _e,
    ...safe
  } = settings;
  return safe;
}

export async function fetchCloudUserData(
  userId: string,
  displayName?: string
): Promise<{
  schedules: Schedule[];
  runs: RunRecord[];
  settings: AppSettings;
  activeScheduleId: string;
} | null> {
  if (!supabase || !userId || userId === 'guest') return null;

  const [schedRes, runRes, settingsRes] = await Promise.all([
    supabase
      .from('schedules')
      .select('*')
      .eq('user_id', userId)
      .order('updated_at', { ascending: false }),
    supabase
      .from('run_records')
      .select('*')
      .eq('user_id', userId)
      .order('ended_at', { ascending: false })
      .limit(200),
    supabase
      .from('user_settings')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle(),
  ]);

  if (schedRes.error) {
    console.error('Failed to fetch cloud schedules:', schedRes.error);
    return null;
  }

  let schedules = ((schedRes.data || []) as ScheduleRow[]).map(rowToSchedule);
  let runs = ((runRes.data || []) as RunRecordRow[]).map(rowToRun);

  // First time this user signs in to cloud: seed with guest schedules + starter templates
  if (schedules.length === 0) {
    const guestSchedules = loadSchedules('guest');
    const merged = [...guestSchedules];
    STARTER_SCHEDULES.forEach((starter) => {
      if (!merged.some((m) => m.id === starter.id)) {
        merged.push(starter);
      }
    });
    schedules = merged;
    await upsertCloudSchedulesBatch(userId, schedules);
  }

  // Migrate local guest runs if cloud has none yet
  if (runs.length === 0) {
    const guestRuns = loadRuns('guest');
    if (guestRuns.length > 0) {
      runs = guestRuns;
      await supabase
        .from('run_records')
        .upsert(
          guestRuns.map((r) => runToRow(userId, r)),
          { onConflict: 'user_id,id' }
        );
    }
  }

  const localSettings = loadSettings(userId);
  const cloudSettingsRow = settingsRes.data as UserSettingsRow | null;
  const mergedSettings: AppSettings = {
    ...DEFAULT_SETTINGS,
    ...localSettings,
    ...(cloudSettingsRow?.settings || {}),
    // Keep OpenAI/ElevenLabs keys local; hydrate Gemini API key from cloud account if present
    openaiApiKey: localSettings.openaiApiKey || '',
    elevenlabsApiKey: localSettings.elevenlabsApiKey || '',
    geminiApiKey:
      cloudSettingsRow?.settings?.geminiApiKey ?? localSettings.geminiApiKey ?? '',
    defaultDisplayName:
      cloudSettingsRow?.settings?.defaultDisplayName ||
      displayName ||
      localSettings.defaultDisplayName,
  };

  const activeScheduleId =
    cloudSettingsRow?.active_schedule_id &&
    schedules.some((s) => s.id === cloudSettingsRow.active_schedule_id)
      ? cloudSettingsRow.active_schedule_id
      : schedules[0]?.id || '';

  if (!cloudSettingsRow) {
    await upsertCloudSettings(userId, mergedSettings, activeScheduleId);
  }

  return {
    schedules,
    runs,
    settings: mergedSettings,
    activeScheduleId,
  };
}

export async function upsertCloudSchedule(
  userId: string,
  schedule: Schedule
): Promise<boolean> {
  if (!supabase || !userId || userId === 'guest') return false;
  const { error } = await supabase
    .from('schedules')
    .upsert(scheduleToRow(userId, schedule), { onConflict: 'user_id,id' });
  if (error) {
    console.error('Cloud schedule upsert failed:', error);
    return false;
  }
  return true;
}

export async function upsertCloudSchedulesBatch(
  userId: string,
  schedules: Schedule[]
): Promise<boolean> {
  if (!supabase || !userId || userId === 'guest' || schedules.length === 0) return false;
  const { error } = await supabase
    .from('schedules')
    .upsert(
      schedules.map((s) => scheduleToRow(userId, s)),
      { onConflict: 'user_id,id' }
    );
  if (error) {
    console.error('Cloud schedule batch upsert failed:', error);
    return false;
  }
  return true;
}

export async function deleteCloudSchedule(
  userId: string,
  scheduleId: string
): Promise<boolean> {
  if (!supabase || !userId || userId === 'guest') return false;
  const { error } = await supabase
    .from('schedules')
    .delete()
    .eq('user_id', userId)
    .eq('id', scheduleId);
  if (error) {
    console.error('Cloud schedule delete failed:', error);
    return false;
  }
  return true;
}

export async function insertCloudRun(
  userId: string,
  run: RunRecord
): Promise<boolean> {
  if (!supabase || !userId || userId === 'guest') return false;
  const { error } = await supabase
    .from('run_records')
    .upsert(runToRow(userId, run), { onConflict: 'user_id,id' });
  if (error) {
    console.error('Cloud run save failed:', error);
    return false;
  }
  return true;
}

export async function clearCloudRuns(userId: string): Promise<boolean> {
  if (!supabase || !userId || userId === 'guest') return false;
  const { error } = await supabase
    .from('run_records')
    .delete()
    .eq('user_id', userId);
  if (error) {
    console.error('Cloud run clear failed:', error);
    return false;
  }
  return true;
}

export async function upsertCloudSettings(
  userId: string,
  settings: AppSettings,
  activeScheduleId?: string
): Promise<boolean> {
  if (!supabase || !userId || userId === 'guest') return false;
  const { error } = await supabase.from('user_settings').upsert(
    {
      user_id: userId,
      active_schedule_id: activeScheduleId || null,
      settings: sanitizeSettingsForCloud(settings),
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'user_id' }
  );
  if (error) {
    console.error('Cloud settings upsert failed:', error);
    return false;
  }
  return true;
}
