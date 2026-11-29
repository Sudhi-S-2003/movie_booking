import React, { useEffect, useRef, useState } from 'react';
import { Bell, BellRing, BellOff } from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import { useNotificationStore } from '../../store/notificationStore.js';
import { useBrowserNotification } from '../../hooks/useBrowserNotification.js';
import { NotificationType } from '../../constants/enums.js';
import { playSound } from '../../utils/sound.js';
import { Button, IconButton, Notice, Switch } from '../ui/index.js';

/** Header bell: notification permission, sound on/off and a test button. */
export const NotificationSetup = React.memo(() => {
  const isSoundEnabled = useNotificationStore((s) => s.isSoundEnabled);
  const setSoundEnabled = useNotificationStore((s) => s.setSoundEnabled);
  const showToast = useNotificationStore((s) => s.showToast);
  const { requestPermission, permissionStatus, showBrowserNotification } = useBrowserNotification();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('mousedown', onDown); window.removeEventListener('keydown', onKey); };
  }, [open]);

  const sendTest = () => {
    playSound('notification', { force: true });
    const payload = { id: crypto.randomUUID(), title: 'Notifications are working', message: "You'll see alerts like this for new messages and updates.", type: NotificationType.SYSTEM, url: '/' };
    showToast(payload);
    if (permissionStatus === 'granted') showBrowserNotification(payload, payload.title, payload.message);
  };

  const enable = async () => { if (await requestPermission()) sendTest(); };

  const granted = permissionStatus === 'granted';
  const blocked = permissionStatus === 'denied';

  return (
    <div ref={box} className="relative">
      <IconButton label={granted ? 'Notification settings' : 'Turn on notifications'} onClick={() => setOpen((o) => !o)} aria-expanded={open} className="relative">
        {granted ? <Bell size={18} /> : blocked ? <BellOff size={18} /> : <BellRing size={18} />}
        {!granted && <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-primary ring-2 ring-header" aria-hidden />}
      </IconButton>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.14 }}
            role="dialog"
            aria-label="Notification settings"
            className="absolute right-0 z-[110] mt-2 w-[min(20rem,calc(100vw-2rem))] space-y-4 rounded-card border border-line bg-surface p-4 shadow-2xl"
          >
            <div>
              <p className="text-sm font-semibold text-ink">Notifications</p>
              <p className="mt-0.5 text-xs text-muted">Get alerts for new messages, tickets and bookings.</p>
            </div>

            {granted ? (
              <Notice tone="success">Desktop alerts are on.</Notice>
            ) : blocked ? (
              <Notice tone="warning" title="Blocked by your browser">
                Allow notifications for this site in your browser's site settings, then reload.
              </Notice>
            ) : (
              <Button block onClick={() => void enable()}>
                <BellRing className="h-4 w-4" aria-hidden /> Turn on desktop alerts
              </Button>
            )}

            <Switch checked={isSoundEnabled} onChange={setSoundEnabled} label="Play sounds" description="A soft chime for alerts and new messages." />

            <Button variant="secondary" size="sm" block onClick={sendTest}>Send a test notification</Button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
});

NotificationSetup.displayName = 'NotificationSetup';
