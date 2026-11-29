import { playSound } from '../../../../utils/sound.js';
import { useEffect, useRef } from "react";
import { supportMessagesSocket } from "../../../../services/socket/index.js";
import type { IssueMessage, ReceiptsUpdate } from "../types.js";
import type { MessagesAction } from "../messageState/messagesReducer.js";


export interface UseChatSocketArgs {
  issueId: string | null;
  currentUserId?: string;
  dispatch: React.Dispatch<MessagesAction>;
  onIncoming?: (msg: IssueMessage) => void;
  onStatusChanged?: (status: string) => void;
  /** Called after a socket reconnect: refetch anything missed while offline. */
  onResync?: () => void;
}

export function useChatSocket({
  issueId,
  currentUserId,
  dispatch,
  onIncoming,
  onStatusChanged,
  onResync,
}: UseChatSocketArgs) {
  const resyncRef = useRef(onResync);
  resyncRef.current = onResync;

  useEffect(() => {
    if (!issueId) return;

    supportMessagesSocket.connect();
    const releaseRoom = supportMessagesSocket.joinIssue(issueId);

    const unsubs = [
      supportMessagesSocket.onReconnect(() => resyncRef.current?.()),
      supportMessagesSocket.on("new_reply", (raw: IssueMessage) => {
        const isMe = currentUserId ? raw.senderId === currentUserId : false;
        const msg: IssueMessage = {
          ...raw,
          isYou: isMe,
        };
        dispatch({ type: "SOCKET_NEW", message: msg });
        
        // Only trigger callback/sound for messages from OTHERS.
        if (!isMe) {
          onIncoming?.(msg);
          if (document.hidden || !document.hasFocus()) playSound("message");
        }
      }),

      supportMessagesSocket.on(
        "receipts_update",
        (data: ReceiptsUpdate) => {
          if (data.issueId !== issueId) return;
          if (data.userId === currentUserId) return; // skip own receipts
          dispatch({ type: "RECEIPTS_UPDATE", messageIds: data.messageIds });
        },
      ),

      supportMessagesSocket.on(
        "status_changed",
        (data: { issueId: string; status: string }) => {
          if (data.issueId !== issueId) return;
          onStatusChanged?.(data.status);
        },
      ),
    ];

    return () => {
      unsubs.forEach((u) => u());
      releaseRoom();
      supportMessagesSocket.disconnect(); // ref-counted
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [issueId, currentUserId, dispatch]);
}
