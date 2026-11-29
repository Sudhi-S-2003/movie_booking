import { useNotificationStore } from '../store/notificationStore.js';

/*
 * App sound engine. Sounds are synthesised with the Web Audio API (no audio
 * files, nothing fetched from third parties), share one AudioContext, and are
 * throttled so a burst of events plays one sound instead of a cacophony.
 *
 *   playSound('message')       new chat message
 *   playSound('notification')  system / support / booking notification
 *   playSound('success' | 'error')
 */

export type SoundName = 'message' | 'notification' | 'success' | 'error';

interface Note { freq: number; start: number; duration: number; gain: number; type?: OscillatorType }

/** Each sound is a few short, soft notes with a fast attack and smooth decay. */
const SOUNDS: Record<SoundName, Note[]> = {
  // Two-note "pop": E6 → A6
  message: [
    { freq: 1318.5, start: 0, duration: 0.12, gain: 0.22 },
    { freq: 1760, start: 0.075, duration: 0.18, gain: 0.18 },
  ],
  // Bright three-note chime: C6 · E6 · G6 with a soft bell partial
  notification: [
    { freq: 1046.5, start: 0, duration: 0.35, gain: 0.2 },
    { freq: 1318.5, start: 0.11, duration: 0.35, gain: 0.18 },
    { freq: 1568, start: 0.22, duration: 0.55, gain: 0.18 },
    { freq: 3136, start: 0.22, duration: 0.3, gain: 0.04 },
  ],
  success: [
    { freq: 880, start: 0, duration: 0.14, gain: 0.18 },
    { freq: 1318.5, start: 0.09, duration: 0.26, gain: 0.18 },
  ],
  error: [
    { freq: 392, start: 0, duration: 0.18, gain: 0.2, type: 'triangle' },
    { freq: 311, start: 0.14, duration: 0.28, gain: 0.2, type: 'triangle' },
  ],
};

const MIN_GAP_MS = 1500;
const lastPlayed = new Map<SoundName, number>();
let ctx: AudioContext | null = null;

const context = (): AudioContext | null => {
  if (typeof window === 'undefined') return null;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  ctx ??= new Ctor();
  return ctx;
};

/** Browsers only allow audio after a user gesture: resume on the first one. */
if (typeof window !== 'undefined') {
  const unlock = () => {
    void context()?.resume();
    window.removeEventListener('pointerdown', unlock);
    window.removeEventListener('keydown', unlock);
  };
  window.addEventListener('pointerdown', unlock, { once: true });
  window.addEventListener('keydown', unlock, { once: true });
}

const render = (ac: AudioContext, notes: Note[], volume: number) => {
  const master = ac.createGain();
  master.gain.value = volume;
  master.connect(ac.destination);
  const t0 = ac.currentTime + 0.01;
  for (const n of notes) {
    const osc = ac.createOscillator();
    const env = ac.createGain();
    osc.type = n.type ?? 'sine';
    osc.frequency.setValueAtTime(n.freq, t0 + n.start);
    env.gain.setValueAtTime(0.0001, t0 + n.start);
    env.gain.exponentialRampToValueAtTime(n.gain, t0 + n.start + 0.012);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + n.start + n.duration);
    osc.connect(env).connect(master);
    osc.start(t0 + n.start);
    osc.stop(t0 + n.start + n.duration + 0.05);
  }
};

/**
 * Play a UI sound. Respects the user's sound setting (unless `force`), skips
 * when the same sound played in the last 1.5s, and never throws.
 */
export const playSound = (name: SoundName, { force = false, volume = 0.7 }: { force?: boolean; volume?: number } = {}) => {
  try {
    if (!force && !useNotificationStore.getState().isSoundEnabled) return;
    const now = Date.now();
    if (!force && now - (lastPlayed.get(name) ?? 0) < MIN_GAP_MS) return;
    const ac = context();
    if (!ac) return;
    lastPlayed.set(name, now);
    if (ac.state === 'suspended') void ac.resume().then(() => render(ac, SOUNDS[name], volume)).catch(() => undefined);
    else render(ac, SOUNDS[name], volume);
  } catch {
    // Audio is a nicety; never break the app over it.
  }
};
