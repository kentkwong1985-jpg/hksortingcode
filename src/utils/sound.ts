let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (Ctx) audioCtx = new Ctx();
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone(freq: number, startOffset: number, duration: number, type: OscillatorType = 'sine', gainPeak = 0.22) {
  const ctx = getAudioContext();
  if (!ctx) return;

  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, ctx.currentTime + startOffset);

  gain.gain.setValueAtTime(0.001, ctx.currentTime + startOffset);
  gain.gain.exponentialRampToValueAtTime(gainPeak, ctx.currentTime + startOffset + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + startOffset + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(ctx.currentTime + startOffset);
  osc.stop(ctx.currentTime + startOffset + duration + 0.02);
}

export function playScanFeedback(kind: 'SUCCESS' | 'DUPLICATE' | 'EXCEPTION' | 'NOT_FOUND', enabled: boolean) {
  if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
    if (kind === 'SUCCESS') navigator.vibrate(60);
    else if (kind === 'DUPLICATE') navigator.vibrate([50, 40, 50]);
    else navigator.vibrate([140, 60, 140]);
  }

  if (!enabled) return;

  try {
    if (kind === 'SUCCESS') {
      playTone(880, 0, 0.09, 'sine', 0.22);
      playTone(1318.5, 0.09, 0.14, 'sine', 0.25);
    } else if (kind === 'DUPLICATE') {
      playTone(659.25, 0, 0.1, 'triangle', 0.2);
      playTone(659.25, 0.13, 0.12, 'triangle', 0.2);
    } else {
      playTone(260, 0, 0.16, 'sawtooth', 0.16);
      playTone(196, 0.17, 0.24, 'sawtooth', 0.18);
    }
  } catch {
    // Ignore audio context block before user gesture
  }
}
