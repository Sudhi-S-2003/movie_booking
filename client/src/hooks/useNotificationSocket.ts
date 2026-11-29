import { useEffect, useRef, useCallback } from 'react';
import { notificationSocket } from '../services/socket/notification.socket.js';
import { useAuthStore } from '../store/authStore.js';
import { useNotificationStore } from '../store/notificationStore.js';
import type { NotificationPayload } from '../types/notification.js';
import { useNotificationAudio } from './useNotificationAudio.js';
import { useBrowserNotification } from './useBrowserNotification.js';

export const useNotificationSocket = () => {
  const showToast = useNotificationStore(state => state.showToast);
  const { playNotificationSound } = useNotificationAudio();
  const { showBrowserNotification } = useBrowserNotification();

  const handleIncomingNotification = useCallback((payload: NotificationPayload) => {
    if (!payload || typeof window === 'undefined') return;

    const title = payload.title || 'New Notification';
    const body = payload.message || payload.body || '';
    
    console.group('🔔 [NOTIFICATION] Event Received');
    console.log('Payload:', payload);
    console.groupEnd();

    const isSilent = payload.silent === true || payload.sound === false;
    const isTabVisible = typeof document !== 'undefined' ? document.visibilityState === 'visible' : false;

    // 1. Play Audio
    if (!isSilent) {
      playNotificationSound(String(payload.type ?? '').toUpperCase().includes('CHAT') || String(payload.type ?? '').toUpperCase().includes('MESSAGE') ? 'message' : 'notification');
    }

    // 2. Show In-App Toast
    showToast({ ...payload, title, message: body });

    // 3. Browser Native Notification (only if tab hidden)
    if (!isTabVisible) {
      showBrowserNotification(payload, title, body);
    }
  }, [playNotificationSound, showToast, showBrowserNotification]);

  // Subscribe once; the handler ref keeps the latest callbacks without resubscribing.
  const handlerRef = useRef(handleIncomingNotification);
  handlerRef.current = handleIncomingNotification;
  useEffect(() => notificationSocket.on<NotificationPayload>('notification_received', (p) => handlerRef.current(p)), []);

  // Connected only while signed in; the manager handles token refresh/reconnect.
  const isAuthenticated = useAuthStore(state => state.isAuthenticated);
  useEffect(() => {
    if (!isAuthenticated) return;
    notificationSocket.connect();
    return () => notificationSocket.disconnect();
  }, [isAuthenticated]);
};
