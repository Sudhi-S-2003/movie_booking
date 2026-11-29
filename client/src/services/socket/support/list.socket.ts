import { EmitterSocket } from '../emitter-socket.js';
import { NS } from '../events.js';

/** Support list — user-scoped badge/list events (signed-in only). Events: unread_changed, issue_updated */
class SupportListSocketService extends EmitterSocket {
  constructor() {
    super(NS.supportList, 'user');
  }
}

export const supportListSocket = new SupportListSocketService();
