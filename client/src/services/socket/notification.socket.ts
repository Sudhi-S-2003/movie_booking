import { EmitterSocket } from './emitter-socket.js';
import { NS } from './events.js';

/** Personal / role notifications (signed-in only). Event: notification_received */
class NotificationSocketService extends EmitterSocket {
  constructor() {
    super(NS.notifications, 'user');
  }
}

export const notificationSocket = new NotificationSocketService();

/** Presence — being connected marks the user online. Event: status_change */
class PresenceSocketService extends EmitterSocket {
  constructor() {
    super(NS.presence, 'user');
  }
}

export const presenceSocket = new PresenceSocketService();
