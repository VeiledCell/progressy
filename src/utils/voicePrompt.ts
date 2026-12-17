export type VoiceCommandIntent = 'proceed' | 'delay' | null;

const DELAY_PHRASES = [
  'not yet',
  'hold on',
  'hang on',
  'wait',
  'more time',
  'snooze',
  'delay',
  'five more',
  'few more',
  'give me',
  'not ready',
  'extend',
  'pause',
  'stop',
  'no',
];

const PROCEED_PHRASES = [
  'okay',
  'ok',
  'o k',
  'k',
  'yes',
  'yeah',
  'yep',
  'go',
  'next',
  'continue',
  'ready',
  'start',
  'proceed',
  'done',
  'move on',
  'sounds good',
  'sure',
];

/** Match delay commands BEFORE proceed commands so phrases like "ok hold on" delay safely */
export function matchVoiceCommand(transcript: string): VoiceCommandIntent {
  const clean = transcript
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!clean) return null;

  for (const phrase of DELAY_PHRASES) {
    const pattern = new RegExp(`(^|\\s)${phrase}(\\s|$)`);
    if (pattern.test(clean)) return 'delay';
  }

  for (const phrase of PROCEED_PHRASES) {
    const pattern = new RegExp(`(^|\\s)${phrase}(\\s|$)`);
    if (pattern.test(clean)) return 'proceed';
  }

  return null;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onstart: (() => void) | null;
  onresult: ((event: {
    results: ArrayLike<{
      isFinal: boolean;
      0: { transcript: string };
    }>;
  }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

export function isVoiceRecognitionSupported(): boolean {
  return getSpeechRecognitionCtor() !== null;
}

export interface VoiceListenerHandle {
  stop: () => void;
}

export function startVoiceCommandListener(callbacks: {
  onStatus: (status: 'listening' | 'denied' | 'unsupported' | 'ended') => void;
  onTranscript: (text: string) => void;
  onCommand: (intent: 'proceed' | 'delay', heardText: string) => void;
}): VoiceListenerHandle {
  const Ctor = getSpeechRecognitionCtor();
  if (!Ctor) {
    callbacks.onStatus('unsupported');
    return { stop: () => {} };
  }

  let stopped = false;
  let firedCommand = false;
  const recognition = new Ctor();
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.lang = 'en-US';

  recognition.onstart = () => {
    if (!stopped) callbacks.onStatus('listening');
  };

  recognition.onresult = (event) => {
    if (stopped || firedCommand) return;
    let combined = '';
    for (let i = 0; i < event.results.length; i++) {
      combined += `${event.results[i][0]?.transcript || ''} `;
    }
    const text = combined.trim();
    if (!text) return;
    callbacks.onTranscript(text);

    const intent = matchVoiceCommand(text);
    if (intent) {
      firedCommand = true;
      stopped = true;
      try {
        recognition.stop();
      } catch {
        // Ignore
      }
      callbacks.onCommand(intent, text);
    }
  };

  recognition.onerror = (event) => {
    if (stopped) return;
    if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
      callbacks.onStatus('denied');
    }
  };

  recognition.onend = () => {
    if (!stopped && !firedCommand) {
      callbacks.onStatus('ended');
    }
  };

  try {
    recognition.start();
  } catch {
    callbacks.onStatus('denied');
  }

  return {
    stop: () => {
      stopped = true;
      try {
        recognition.abort();
      } catch {
        // Ignore
      }
    },
  };
}
