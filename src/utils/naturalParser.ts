import {
  AppSettings,
  BlockCategory,
  BlockColor,
  RingtoneId,
  Schedule,
  TimerBlock,
} from '../types';
import { createId, formatHumanDuration } from './format';

export const GEMINI_PARSE_MODELS = [
  { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash — Fast & smart (Recommended)' },
  { id: 'gemini-2.5-flash-lite', label: 'Gemini 2.5 Flash-Lite — Fastest & lowest cost' },
  { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro — Best reasoning for messy plans' },
  { id: 'gemini-2.0-flash', label: 'Gemini 2.0 Flash — Previous fast stable' },
];

export const OPENAI_PARSE_MODELS = [
  { id: 'gpt-4o-mini', label: 'GPT-4o mini — Fast & low cost (Recommended)' },
  { id: 'gpt-4.1-mini', label: 'GPT-4.1 mini — Crisp instruction following' },
  { id: 'gpt-4.1-nano', label: 'GPT-4.1 nano — Fastest lightweight' },
  { id: 'gpt-4o', label: 'GPT-4o — Highest capability' },
];

export interface ParsedScheduleResult {
  schedule: Schedule;
  detectedBudgetSec: number | null;
  source: 'local' | 'ai';
  summaryNote: string;
}

const NUMBER_WORDS: Record<string, number> = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  fifteen: 15,
  twenty: 20,
  'twenty-five': 25,
  'twenty five': 25,
  thirty: 30,
  'thirty-five': 35,
  'thirty five': 35,
  forty: 40,
  'forty-five': 45,
  'forty five': 45,
  fifty: 50,
  sixty: 60,
  ninety: 90,
  couple: 2,
  few: 5,
};

function normalizeWordNumbers(input: string): string {
  let out = input
    .replace(/\bhalf\s+an\s+hour\b/gi, '30 minutes')
    .replace(/\bhalf\s+hour\b/gi, '30 minutes')
    .replace(/\bquarter\s+(of\s+an\s+)?hour\b/gi, '15 minutes')
    .replace(/\ban\s+hour\s+and\s+(a\s+)?half\b/gi, '90 minutes')
    .replace(/\b1\s+hour\s+and\s+(a\s+)?half\b/gi, '90 minutes')
    .replace(/\btwo\s+and\s+a\s+half\s+hours\b/gi, '150 minutes')
    .replace(/\bone\s+and\s+a\s+half\s+hours\b/gi, '90 minutes')
    .replace(/\ban\s+hour\b/gi, '60 minutes')
    .replace(/\ba\s+minute\b/gi, '1 minute');

  // Replace word numbers ONLY when directly followed by a time unit
  const sortedWords = Object.keys(NUMBER_WORDS).sort((a, b) => b.length - a.length);
  const wordRegex = new RegExp(
    `\\b(${sortedWords.join('|')})\\s+(hours?|hrs?|hr|h|minutes?|mins?|min|m|seconds?|secs?|sec|s)\\b`,
    'gi'
  );
  out = out.replace(wordRegex, (_m, word: string, unit: string) => {
    const val = NUMBER_WORDS[word.toLowerCase()];
    return val !== undefined ? `${val} ${unit}` : _m;
  });

  return out;
}

function parseClockMinutes(timeStr: string, fallbackMeridiem?: 'am' | 'pm'): number | null {
  const m = timeStr.trim().match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i);
  if (!m) return null;
  let hr = parseInt(m[1], 10);
  const min = m[2] ? parseInt(m[2], 10) : 0;
  const meridiem = (m[3]?.toLowerCase() as 'am' | 'pm' | undefined) || fallbackMeridiem;

  if (hr > 23 || min > 59) return null;
  if (meridiem === 'pm' && hr < 12) hr += 12;
  if (meridiem === 'am' && hr === 12) hr = 0;
  return hr * 60 + min;
}

function extractClockRangeSeconds(segment: string): {
  durationSec: number | null;
  cleaned: string;
} {
  // Matches: "from 2:00 to 2:45", "2pm - 3:15pm", "9:30am to 10am"
  const rangeRegex =
    /\b(?:from\s+)?(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)\s*(?:to|-|–|—|until|til)\s*(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)\b/i;
  const match = segment.match(rangeRegex);
  if (!match) return { durationSec: null, cleaned: segment };

  const rawStart = match[1];
  const rawEnd = match[2];
  // Require either a colon or am/pm on at least one side so "2 to 3 tasks" isn't treated as a clock range
  if (!/[:]|am|pm/i.test(rawStart) && !/[:]|am|pm/i.test(rawEnd)) {
    return { durationSec: null, cleaned: segment };
  }

  const endMeridiem = rawEnd.match(/(am|pm)/i)?.[1]?.toLowerCase() as
    | 'am'
    | 'pm'
    | undefined;
  const startMeridiem = rawStart.match(/(am|pm)/i)?.[1]?.toLowerCase() as
    | 'am'
    | 'pm'
    | undefined;

  const startMin = parseClockMinutes(rawStart, startMeridiem || endMeridiem);
  const endMin = parseClockMinutes(rawEnd, endMeridiem || startMeridiem);
  if (startMin === null || endMin === null) {
    return { durationSec: null, cleaned: segment };
  }

  let diffMin = endMin - startMin;
  if (diffMin <= 0 && !startMeridiem && !endMeridiem) {
    // e.g. "11:30 to 1:00"
    diffMin += 12 * 60;
  }
  if (diffMin <= 0 || diffMin > 12 * 60) {
    return { durationSec: null, cleaned: segment };
  }

  const cleaned = segment.replace(match[0], ' ').replace(/\s+/g, ' ').trim();
  return { durationSec: diffMin * 60, cleaned };
}

function extractDurationSeconds(segment: string): {
  durationSec: number | null;
  cleaned: string;
} {
  // First check clock ranges ("2:00 to 2:45")
  const range = extractClockRangeSeconds(segment);
  if (range.durationSec !== null) return range;

  // Compound: "1h 30m" or "1 hour and 15 minutes"
  const compoundRegex =
    /\b(?:for\s+)?(\d+(?:\.\d+)?)\s*(?:hours?|hrs?|hr|h)\s*(?:and\s+)?(\d+)\s*(?:minutes?|mins?|min|m)\b/i;
  const comp = segment.match(compoundRegex);
  if (comp) {
    const sec = Math.round(parseFloat(comp[1]) * 3600 + parseInt(comp[2], 10) * 60);
    return {
      durationSec: Math.max(10, sec),
      cleaned: segment.replace(comp[0], ' ').replace(/\s+/g, ' ').trim(),
    };
  }

  // Single unit: "45m", "45 minutes", "1.5 hours", "30s"
  const singleRegex =
    /\b(?:for\s+)?(\d+(?:\.\d+)?)\s*(hours?|hrs?|hr|h|minutes?|mins?|min|m|seconds?|secs?|sec|s)\b/i;
  const single = segment.match(singleRegex);
  if (single) {
    const num = parseFloat(single[1]);
    const unit = single[2].toLowerCase();
    let sec = 0;
    if (unit.startsWith('h')) sec = Math.round(num * 3600);
    else if (unit.startsWith('m')) sec = Math.round(num * 60);
    else sec = Math.round(num);

    return {
      durationSec: Math.max(5, sec),
      cleaned: segment.replace(single[0], ' ').replace(/\s+/g, ' ').trim(),
    };
  }

  return { durationSec: null, cleaned: segment };
}

function extractOverallBudget(text: string): {
  budgetSec: number | null;
  bodyText: string;
} {
  // Pattern 1: "Over the next 2 hours: ..." / "Next 90 minutes: ..." / "I have 2 hours to ..."
  const leadBudgetRegex =
    /^\s*(?:okay[, ]*|ok[, ]*|so[, ]*)?(?:i\s+have|over\s+the\s+next|for\s+the\s+next|next|in\s+the\s+next|got)\s+(\d+(?:\.\d+)?)\s*(hours?|hrs?|hr|h|minutes?|mins?|min|m)(?:\s+(?:left|available|free|before\s+[^,.:;\n]+|to\s+get\s+done|to\s+do|to))?\s*[:,.\-–]?\s*/i;
  const lead = text.match(leadBudgetRegex);
  if (lead) {
    const val = parseFloat(lead[1]);
    const unit = lead[2].toLowerCase();
    const budgetSec = unit.startsWith('h')
      ? Math.round(val * 3600)
      : Math.round(val * 60);
    return {
      budgetSec: Math.max(60, budgetSec),
      bodyText: text.slice(lead[0].length).trim(),
    };
  }

  // Pattern 2: "until 4pm:" / "I have until 5:30pm to ..."
  const untilRegex =
    /^\s*(?:okay[, ]*|ok[, ]*)?(?:i\s+have\s+)?(?:until|by|before)\s+(\d{1,2}(?::\d{2})?\s*(?:am|pm))\s*(?:to\s+do|to)?\s*[:,.\-–]?\s*/i;
  const until = text.match(untilRegex);
  if (until) {
    const targetMin = parseClockMinutes(until[1]);
    if (targetMin !== null) {
      const now = new Date();
      const nowMin = now.getHours() * 60 + now.getMinutes();
      let diff = targetMin - nowMin;
      if (diff <= 10) diff += 12 * 60;
      if (diff > 10 && diff <= 12 * 60) {
        return {
          budgetSec: diff * 60,
          bodyText: text.slice(until[0].length).trim(),
        };
      }
    }
  }

  return { budgetSec: null, bodyText: text };
}

function classifyBlock(
  label: string,
  index: number,
  total: number
): { category: BlockCategory; color: BlockColor; ringtone: RingtoneId } {
  const lower = label.toLowerCase();

  if (
    /\b(break|stretch|coffee|tea|snack|lunch|rest|walk|breathe|hydrate|water|chill|relax|decompress|nap|breather)\b/.test(
      lower
    )
  ) {
    return { category: 'break', color: 'emerald', ringtone: 'softTap' };
  }

  if (
    /\b(workout|exercise|gym|run|jog|cardio|yoga|lift|weights|pushup|mobility|swim|bike|pilates)\b/.test(
      lower
    )
  ) {
    return { category: 'exercise', color: 'rose', ringtone: 'digitalPulse' };
  }

  if (
    /\b(wrap|wrap-up|review|recap|reflect|submit|finalize|check-in|checkin|summary|debrief|notes|retro)\b/.test(
      lower
    ) ||
    (index === total - 1 && total >= 3 && /\b(finish|close|end|clean up)\b/.test(lower))
  ) {
    return { category: 'review', color: 'amber', ringtone: 'fanfare' };
  }

  if (
    /\b(prep|setup|set up|plan|planning|inbox|email|emails|slack|messages|organize|warm-up|warmup|kickoff|prioritize|pack|desk)\b/.test(
      lower
    )
  ) {
    return { category: 'prep', color: 'cyan', ringtone: 'chime' };
  }

  if (
    /\b(shower|breakfast|dinner|cook|clean|cleaning|dishes|laundry|tidy|chores|commute|drive|dress|get ready|errands)\b/.test(
      lower
    )
  ) {
    return { category: 'routine', color: 'orange', ringtone: 'chime' };
  }

  const focusColors: BlockColor[] = ['indigo', 'violet', 'indigo', 'cyan'];
  return {
    category: 'focus',
    color: focusColors[index % focusColors.length],
    ringtone: 'zenBell',
  };
}

function cleanLabelText(raw: string): string {
  let label = raw
    .replace(/^[\s\-•*·\d.)]+/, '')
    .replace(
      /^(?:then|and then|after that|next|followed by|finally|lastly|also|plus|spend|spent|do|work on|working on|take a|take|have a|need to|i need to|gotta|have to|start with|begin with|of|on|for)\s+/i,
      ''
    )
    .replace(
      /^(?:need to|i need to|work on|take a|take|spend|do|of|for)\s+/i,
      ''
    )
    .replace(/\b(?:for|of|in|about|around)\s*$/i, '')
    .replace(/^[:,.\-–—\s]+|[:,.\-–—\s]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!label) return '';
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function splitIntoTaskSegments(bodyText: string): string[] {
  // Normalize spoken/typed delimiters into newlines without breaking "1 hour and 30 min"
  let prepared = bodyText
    .replace(/\r\n/g, '\n')
    .replace(/[;•]+/g, '\n')
    .replace(
      /,?\s+\b(?:and\s+then|after\s+that|followed\s+by|then|finally|lastly)\b\s*/gi,
      '\n'
    )
    .replace(/,\s+/g, '\n');

  // Split on " and " only when the right side looks like a distinct task (not a time fragment)
  prepared = prepared.replace(
    /\s+\band\b\s+(?=(?:a\s+|an\s+)?(?:\d+|take|do|work|review|wrap|finish|write|read|study|clean|email|answer|make|cook|shower|pack|walk|stretch|break|prep|plan|call|check|send|outline|code|build|practice|exercise|rest))/gi,
    '\n'
  );

  // Also split on sentences (". ") if user dictated paragraphs
  prepared = prepared.replace(/\.\s+(?=[A-Za-z0-9])/g, '\n');

  return prepared
    .split('\n')
    .map((s) => s.trim())
    .filter((s) => s.length >= 2);
}

function defaultDurationForCategory(cat: BlockCategory): number {
  switch (cat) {
    case 'break':
      return 10 * 60;
    case 'prep':
    case 'review':
      return 10 * 60;
    case 'exercise':
      return 20 * 60;
    case 'routine':
      return 15 * 60;
    default:
      return 25 * 60;
  }
}

export function parseUnstructuredSchedule(rawInput: string): ParsedScheduleResult | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  const normalized = normalizeWordNumbers(trimmed);
  const { budgetSec, bodyText } = extractOverallBudget(normalized);
  const segments = splitIntoTaskSegments(bodyText || normalized);

  interface RawParsedItem {
    label: string;
    durationSec: number | null;
    category: BlockCategory;
    color: BlockColor;
    ringtone: RingtoneId;
  }

  const rawItems: RawParsedItem[] = [];
  segments.forEach((seg, idx) => {
    const { durationSec, cleaned } = extractDurationSeconds(seg);
    const label = cleanLabelText(cleaned);
    // Skip pure filler segments that had neither a label nor a duration
    if (!label && !durationSec) return;
    const finalLabel = label || `Timer Block ${rawItems.length + 1}`;
    const cls = classifyBlock(finalLabel, idx, segments.length);
    rawItems.push({
      label: finalLabel,
      durationSec,
      ...cls,
    });
  });

  if (rawItems.length === 0) return null;

  // Allocate durations for any untimed blocks
  const explicitTotalSec = rawItems.reduce((sum, item) => sum + (item.durationSec || 0), 0);
  const untimedItems = rawItems.filter((item) => item.durationSec === null);

  if (untimedItems.length > 0) {
    if (budgetSec && budgetSec > explicitTotalSec + 60) {
      let remainingSec = budgetSec - explicitTotalSec;
      // Assign smart weights (breaks/prep/review get smaller share than focus/exercise)
      const weights = untimedItems.map((item) => {
        if (item.category === 'break') return 0.45;
        if (item.category === 'prep' || item.category === 'review') return 0.55;
        if (item.category === 'routine') return 0.75;
        return 1.25;
      });
      const totalWeight = weights.reduce((a, b) => a + b, 0);

      untimedItems.forEach((item, idx) => {
        if (idx === untimedItems.length - 1) {
          item.durationSec = Math.max(60, Math.round(remainingSec / 60) * 60);
        } else {
          const share = (weights[idx] / totalWeight) * (budgetSec - explicitTotalSec);
          const rounded = Math.max(60, Math.round(share / 300) * 300 || Math.round(share / 60) * 60);
          item.durationSec = Math.min(rounded, Math.max(60, remainingSec - 60));
          remainingSec = Math.max(60, remainingSec - item.durationSec);
        }
      });
    } else {
      untimedItems.forEach((item) => {
        item.durationSec = defaultDurationForCategory(item.category);
      });
    }
  }

  const blocks: TimerBlock[] = rawItems.map((item) => ({
    id: createId('b'),
    label: item.label,
    durationSec: Math.max(10, item.durationSec || 15 * 60),
    category: item.category,
    color: item.color,
    alertMode: 'both',
    ringtone: item.ringtone,
    notes: '',
    autoAdvance: true,
    voicePromptOverride: 'inherit',
  }));

  const totalSec = blocks.reduce((sum, b) => sum + b.durationSec, 0);
  const now = Date.now();
  const titlePrefix = formatHumanDuration(totalSec);
  const leadLabel = blocks[0]?.label.split(/\s+/).slice(0, 3).join(' ') || 'Plan';
  const scheduleName = `${titlePrefix} Structure — ${leadLabel}`;

  const schedule: Schedule = {
    id: createId('sched'),
    name: scheduleName.length > 48 ? `${titlePrefix} Custom Plan` : scheduleName,
    description: `Generated from Quick Capture (${blocks.length} blocks, ${titlePrefix} total).`,
    tags: ['Quick Capture', titlePrefix],
    blocks,
    createdAt: now,
    updatedAt: now,
  };

  const summaryNote = budgetSec
    ? `Detected a ${formatHumanDuration(budgetSec)} time window and structured ${blocks.length} blocks.`
    : `Structured ${blocks.length} timer blocks totaling ${titlePrefix}.`;

  return {
    schedule,
    detectedBudgetSec: budgetSec,
    source: 'local',
    summaryNote,
  };
}

interface RawAiSchedulePayload {
  name?: string;
  description?: string;
  blocks?: {
    label?: string;
    durationSec?: number;
    category?: BlockCategory;
    notes?: string;
  }[];
}

function buildAiSystemPrompt(): string {
  const nowStr = new Date().toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit',
  });
  return `You turn unstructured spoken or typed user plans into a structured alarmed timer schedule for an app called progressy.
Current local time is ${nowStr}.
Return STRICT JSON with this schema:
{
  "name": "Short descriptive schedule title",
  "description": "1 sentence summary",
  "blocks": [
    {
      "label": "Clear concise timer name",
      "durationSec": 900,
      "category": "focus" | "break" | "prep" | "exercise" | "routine" | "review",
      "notes": "Optional brief actionable cue"
    }
  ]
}
Rules:
- Respect every task and explicit duration or deadline mentioned.
- If the user gives a total time window (e.g. 'next 2 hours' or 'until 4pm') and un-timed tasks, allocate realistic durations summing cleanly to that window and include a brief break if over 75 minutes.
- Keep durations in integer seconds (>= 30).`;
}

function normalizeAiJsonToSchedule(
  content: string,
  providerLabel: string,
  modelId: string
): { result?: ParsedScheduleResult; error?: string } {
  // Strip optional markdown code fences if a model wraps JSON
  const cleaned = content
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  let parsed: RawAiSchedulePayload;
  try {
    parsed = JSON.parse(cleaned) as RawAiSchedulePayload;
  } catch {
    return { error: `${providerLabel} returned invalid JSON. Try again or pick another model.` };
  }

  if (!Array.isArray(parsed.blocks) || parsed.blocks.length === 0) {
    return { error: `${providerLabel} did not detect any tasks in that text.` };
  }

  const now = Date.now();
  const validCats: BlockCategory[] = [
    'focus',
    'break',
    'prep',
    'exercise',
    'routine',
    'review',
  ];

  const blocks: TimerBlock[] = parsed.blocks.map((b, idx) => {
    const label = (b.label || `Block ${idx + 1}`).trim();
    const cls = classifyBlock(label, idx, parsed.blocks!.length);
    const cat = b.category && validCats.includes(b.category) ? b.category : cls.category;
    return {
      id: createId('b'),
      label,
      durationSec: Math.max(30, Math.round(Number(b.durationSec) || 900)),
      category: cat,
      color: cls.color,
      alertMode: 'both',
      ringtone: cls.ringtone,
      notes: b.notes?.trim() || '',
      autoAdvance: true,
      voicePromptOverride: 'inherit',
    };
  });

  const totalSec = blocks.reduce((s, b) => s + b.durationSec, 0);
  const schedule: Schedule = {
    id: createId('sched'),
    name: parsed.name?.trim() || `${formatHumanDuration(totalSec)} AI Plan`,
    description:
      parsed.description?.trim() ||
      `AI-structured schedule via ${modelId} (${blocks.length} blocks, ${formatHumanDuration(
        totalSec
      )}).`,
    tags: ['AI Capture', formatHumanDuration(totalSec)],
    blocks,
    createdAt: now,
    updatedAt: now,
  };

  return {
    result: {
      schedule,
      detectedBudgetSec: totalSec,
      source: 'ai',
      summaryNote: `${providerLabel} (${modelId}) structured ${blocks.length} blocks totaling ${formatHumanDuration(
        totalSec
      )}.`,
    },
  };
}

export async function parseWithGeminiBoost(
  rawInput: string,
  apiKey: string,
  model = 'gemini-2.5-flash'
): Promise<{ result?: ParsedScheduleResult; error?: string }> {
  if (!apiKey.trim()) {
    return {
      error:
        'Add your Gemini API key in Settings → AI Boost Parse (Quick Capture) to use Gemini parsing.',
    };
  }

  const chosenModel = model.trim() || 'gemini-2.5-flash';

  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      chosenModel
    )}:generateContent?key=${encodeURIComponent(apiKey.trim())}`;

    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: buildAiSystemPrompt() }],
        },
        contents: [
          {
            role: 'user',
            parts: [{ text: rawInput }],
          },
        ],
        generationConfig: {
          responseMimeType: 'application/json',
          temperature: 0.3,
        },
      }),
    });

    if (!res.ok) {
      let detail = '';
      try {
        const errJson = (await res.json()) as { error?: { message?: string } };
        detail = errJson.error?.message ? ` — ${errJson.error.message}` : '';
      } catch {
        // Ignore parse error
      }
      return {
        error: `Gemini API failed (HTTP ${res.status})${detail}. Check your API key or model name in Settings.`,
      };
    }

    const data = (await res.json()) as {
      candidates?: { content?: { parts?: { text?: string }[] } }[];
    };
    const text = data.candidates?.[0]?.content?.parts
      ?.map((p) => p.text || '')
      .join('')
      .trim();

    if (!text) return { error: 'Gemini returned an empty response.' };
    return normalizeAiJsonToSchedule(text, 'Gemini', chosenModel);
  } catch {
    return { error: 'Could not reach Gemini API. Falling back to instant local parser.' };
  }
}

export async function parseWithOpenAIBoost(
  rawInput: string,
  apiKey: string,
  model = 'gpt-4o-mini'
): Promise<{ result?: ParsedScheduleResult; error?: string }> {
  if (!apiKey.trim()) {
    return {
      error:
        'Add your OpenAI API key in Settings → AI Boost Parse (Quick Capture) to use OpenAI parsing.',
    };
  }

  const chosenModel = model.trim() || 'gpt-4o-mini';

  try {
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey.trim()}`,
      },
      body: JSON.stringify({
        model: chosenModel,
        response_format: { type: 'json_object' },
        temperature: 0.3,
        messages: [
          { role: 'system', content: buildAiSystemPrompt() },
          { role: 'user', content: rawInput },
        ],
      }),
    });

    if (!res.ok) {
      return {
        error: `OpenAI API failed (HTTP ${res.status}). Check your OpenAI API key or model name in Settings.`,
      };
    }

    const data = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const content = data.choices?.[0]?.message?.content;
    if (!content) return { error: 'OpenAI returned an empty response.' };

    return normalizeAiJsonToSchedule(content, 'OpenAI', chosenModel);
  } catch {
    return { error: 'Could not reach OpenAI API. Falling back to instant local parser.' };
  }
}

export async function parseWithAIBoost(
  rawInput: string,
  settings: AppSettings
): Promise<{ result?: ParsedScheduleResult; error?: string }> {
  if (settings.aiParseProvider === 'openai') {
    return parseWithOpenAIBoost(
      rawInput,
      settings.openaiApiKey,
      settings.openaiParseModel
    );
  }
  return parseWithGeminiBoost(
    rawInput,
    settings.geminiApiKey,
    settings.geminiModel
  );
}
