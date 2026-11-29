import { EmitterSocket } from '../emitter-socket.js';
import { NS } from '../events.js';

/** Support messages — per-ticket room. Events: new_reply, receipts_update, status_changed */
class SupportMessagesSocketService extends EmitterSocket {
  constructor() {
    super(NS.supportMessages, 'guestable');
  }

  /** Hold the ticket room (ref-counted, re-joined on reconnect). Returns release. */
  joinIssue(issueId: string): () => void {
    return this.acquireRoom(
      `issue:${issueId}`,
      () => { this.socket.emit('join_issue', issueId); },
      () => { this.socket.emit('leave_issue', issueId); },
    );
  }
}

export const supportMessagesSocket = new SupportMessagesSocketService();
