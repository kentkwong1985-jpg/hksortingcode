export type ScanSoundMode = 'do' | 'tts';

let audioCtx: AudioContext | null = null;

function ensureAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (Ctx) audioCtx = new Ctx();
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

/**
 * Unlocks Web Audio API & SpeechSynthesis on user gesture so continuous hands-free
 * camera scans reliably emit audio on mobile browsers (iOS Safari / Android Chrome).
 */
export function unlockAudioContext(): void {
  const ctx = ensureAudioContext();
  if (ctx) {
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    try {
      const buffer = ctx.createBuffer(1, 1, 22050);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);
      source.start(0);
    } catch {
      // Ignore if browser restricts playback
    }
  }

  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.getVoices();
    } catch {
      // Ignore
    }
  }
}

function playTone(
  ctx: AudioContext,
  freq: number,
  startOffset: number,
  duration: number,
  type: OscillatorType = 'sine',
  gainPeak = 0.35
) {
  const startAt = ctx.currentTime + startOffset;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, startAt);

  gain.gain.setValueAtTime(0.0001, startAt);
  gain.gain.exponentialRampToValueAtTime(gainPeak, startAt + 0.01);
  gain.gain.setValueAtTime(gainPeak, startAt + Math.max(0.015, duration - 0.035));
  gain.gain.exponentialRampToValueAtTime(0.0001, startAt + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(startAt);
  osc.stop(startAt + duration + 0.02);
}

/**
 * Plays a clear warehouse PDA "DO" (嘟) beep on successful scan.
 */
export function playDoSuccessBeep(): void {
  const ctx = ensureAudioContext();
  if (!ctx) return;
  playTone(ctx, 1046.5, 0, 0.14, 'triangle', 0.42);
  playTone(ctx, 2093.0, 0, 0.12, 'sine', 0.16);
}

/**
 * Formats dispatch codes (e.g. "KT-002", "CA1") so TTS pronounces each letter/digit distinctly.
 */
export function formatCodeForSpeech(code: string): string {
  const clean = (code || '').trim();
  if (!clean) return '';

  return clean
    .replace(/[-_]+/g, ' ')
    .replace(/([A-Za-z0-9])/g, ' $1 ')
    .replace(/\s+/g, ' ')
    .trim();
}

function pickPreferredSpeechVoice(): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;

  const preferredLangs = ['zh-HK', 'yue-Hant-HK', 'zh-TW', 'zh-CN', 'en-HK', 'en-US'];
  for (const lang of preferredLangs) {
    const match = voices.find((v) => v.lang.toLowerCase() === lang.toLowerCase());
    if (match) return match;
  }
  return voices.find((v) => v.lang.toLowerCase().startsWith('zh')) || voices[0];
}

export function speakDispatchCode(text: string, fallbackToDo = true): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    if (fallbackToDo) playDoSuccessBeep();
    return;
  }

  try {
    const synth = window.speechSynthesis;
    synth.cancel();

    const utterance = new SpeechSynthesisUtterance(text);
    const voice = pickPreferredSpeechVoice();
    if (voice) {
      utterance.voice = voice;
      utterance.lang = voice.lang;
    } else {
      utterance.lang = 'zh-HK';
    }
    utterance.rate = 1.05;
    utterance.pitch = 1.0;
    utterance.volume = 1.0;

    synth.speak(utterance);
  } catch {
    if (fallbackToDo) playDoSuccessBeep();
  }
}

export function playScanFeedback(
  kind: 'SUCCESS' | 'DUPLICATE' | 'EXCEPTION' | 'NOT_FOUND',
  enabled: boolean,
  options?: { soundMode?: ScanSoundMode; dispatchCode?: string }
) {
  if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
    if (kind === 'SUCCESS') navigator.vibrate(60);
    else if (kind === 'DUPLICATE') navigator.vibrate([50, 40, 50]);
    else navigator.vibrate([140, 60, 140]);
  }

  if (!enabled) return;

  const soundMode: ScanSoundMode = options?.soundMode || 'do';
  const dispatchCode = (options?.dispatchCode || '').trim();

  try {
    if (kind === 'SUCCESS') {
      if (soundMode === 'tts' && dispatchCode) {
        speakDispatchCode(formatCodeForSpeech(dispatchCode), true);
        return;
      }
      playDoSuccessBeep();
      return;
    }

    if (kind === 'DUPLICATE') {
      if (soundMode === 'tts' && dispatchCode) {
        speakDispatchCode(`重複 ${formatCodeForSpeech(dispatchCode)}`, true);
        return;
      }
      const ctx = ensureAudioContext();
      if (!ctx) return;
      const triggerDup = () => {
        playTone(ctx, 1046.5, 0, 0.09, 'triangle', 0.36);
        playTone(ctx, 1046.5, 0.13, 0.11, 'triangle', 0.36);
      };
      if (ctx.state === 'suspended') ctx.resume().then(triggerDup).catch(() => {});
      else triggerDup();
      return;
    }

    const ctx = ensureAudioContext();
    if (!ctx) return;
    const triggerErr = () => {
      playTone(ctx, 280, 0, 0.16, 'sawtooth', 0.2);
      playTone(ctx, 196, 0.17, 0.24, 'sawtooth', 0.22);
    };
    if (ctx.state === 'suspended') ctx.resume().then(triggerErr).catch(() => {});
    else triggerErr();
  } catch {
    // Ignore audio errors
  }
}
