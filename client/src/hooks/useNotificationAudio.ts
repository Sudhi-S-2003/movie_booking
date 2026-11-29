import { useCallback } from 'react';
import { playSound, type SoundName } from '../utils/sound.js';

/** Hook form of the shared sound engine (see utils/sound.ts). */
export const useNotificationAudio = () => {
  const playNotificationSound = useCallback((name: SoundName = 'notification', opts?: { force?: boolean }) => playSound(name, opts), []);
  return { playNotificationSound };
};
