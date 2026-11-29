import type { Namespace } from 'socket.io';
import { UserRole } from '../../../constants/enums.js';
import { rooms } from '../../../socket/events.js';

/**
 * Notification Push channel — global and role-specific alerts.
 * Signed-in users only (handshake). No client → server events.
 *
 * Rooms:
 *  - 'all' / 'authenticated' : every connected user
 *  - 'admins'                : super admin / admin
 *  - 'resellers'             : resellers
 *  - 'user:{id}'             : personal (auto-joined in socket/index.ts)
 *
 * Role rooms are derived from the role at handshake; a role change revokes
 * the user's sessions (accounts.service), which disconnects these sockets.
 */
export const registerNotificationHandlers = (namespace: Namespace) => {
  namespace.on('connection', (socket) => {
    const role = socket.data.role as string | null;
    socket.join([rooms.all, rooms.authenticated]);
    if (role === UserRole.ADMIN || role === UserRole.SUPER_ADMIN) socket.join(rooms.admins);
    else if (role === UserRole.RESELLER) socket.join(rooms.resellers);
  });
};
