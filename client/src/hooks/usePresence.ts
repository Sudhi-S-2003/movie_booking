import { useEffect } from 'react';
import { useAuthStore } from '../store/authStore.js';
import { presenceSocket } from '../services/socket/index.js';

/**
 * Keep the /presence namespace open while signed in (being connected marks
 * the user online server-side). The socket manager supplies the current token
 * on every reconnect and refreshes it when it expires.
 */
export const usePresence = () => {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  useEffect(() => {
    if (!isAuthenticated) return;
    presenceSocket.connect();
    return () => presenceSocket.disconnect();
  }, [isAuthenticated]);
};
