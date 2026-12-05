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
 * Unlocks Web Audio API on first user gesture so continuous hands-free barcode scans
 * can reliably emit the "DO" beep on mobile browsers (iOS Safari / Android Chrome).
 */
export function unlockAudioContext(): void {
  const ctx = ensureAudioContext();
  if (!ctx) return;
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
    // Ignore if browser still restricts playback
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
  // Crisp C6 (1046.5 Hz) "DO" scanner tone with soft upper harmonic for clarity on phone speakers
  playTone(ctx, 1046.5, 0, 0.14, 'triangle', 0.42);
  playTone(ctx, 2093.0, 0, 0.12, 'sine', 0.16);
}

export function playScanFeedback(
  kind: 'SUCCESS' | 'DUPLICATE' | 'EXCEPTION' | 'NOT_FOUND',
  enabled: boolean
) {
  if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
    if (kind === 'SUCCESS') navigator.vibrate(60);
    else if (kind === 'DUPLICATE') navigator.vibrate([50, 40, 50]);
    else navigator.vibrate([140, 60, 140]);
  }

  if (!enabled) return;

  try {
    const ctx = ensureAudioContext();
    if (!ctx) return;

    const trigger = () => {
      if (kind === 'SUCCESS') {
        playDoSuccessBeep();
      } else if (kind === 'DUPLICATE') {
        // Double "DO-DO" to alert duplicate parcel scan while still showing dispatch code
        playTone(ctx, 1046.5, 0, 0.09, 'triangle', 0.36);
        playTone(ctx, 1046.5, 0.13, 0.11, 'triangle', 0.36);
      } else {
        playTone(ctx, 280, 0, 0.16, 'sawtooth', 0.2);
        playTone(ctx, 196, 0.17, 0.24, 'sawtooth', 0.22);
      }
    };

    if (ctx.state === 'suspended') {
      ctx.resume().then(trigger).catch(() => {});
    } else {
      trigger();
    }
  } catch {
    // Ignore audio errors
  }
}
