import { memo, useMemo, useState } from 'react';
import { dashboardPrefix } from '../../../platform/useAccount.js';
import { ArrowLeft, Phone, Video, MoreVertical, Users, X, Bot, Headset, UserPlus, BellOff, Bell, Info, Trash2 } from 'lucide-react';
import { useNavigate, useLocation } from 'react-router-dom';
import { ChatAvatar } from '../ui/ChatAvatar.js';
import { useAuthStore } from '../../../../store/authStore.js';
import type { Conversation } from '../types.js';
import { IconButton, Menu, type MenuItem } from '../../../../components/ui/index.js';
import { chatbotControlApi, type ConversationControl } from '../../../../services/api/chatbotControl.api.js';
import { chatApi } from '../../../../services/api/chat.api.js';
import { confirmDialog } from '../../../../utils/confirm.js';
import { toast } from '../../../../utils/toast.js';
import type { ControlAction } from '../hooks/useConversationControl.js';
import { AddBotModal, AssignModal } from './HeaderModals.js';

interface ChatHeaderProps {
  conversation: Conversation;
  currentUserId?: string;
  typingUsers: Array<{ userId: string | null; name: string }>;
  onBack: () => void;
  /** Bot ↔ live control for bot-bound conversations (null = no bot). */
  control?: ConversationControl | null;
  controlPending?: ControlAction | null;
  onControl?: (a: ControlAction) => Promise<void>;
  isStaff?: boolean;
}

const MUTE_OPTIONS: Array<{ label: string; minutes: number }> = [
  { label: 'Mute for 1 hour', minutes: 60 },
  { label: 'Mute for 8 hours', minutes: 8 * 60 },
  { label: 'Mute for 1 week', minutes: 7 * 24 * 60 },
  { label: 'Mute always', minutes: 60 * 24 * 365 * 100 },
];

export const ChatHeader = memo(({ conversation, currentUserId, typingUsers, onBack, control = null, controlPending = null, onControl, isStaff = false }: ChatHeaderProps) => {
  const [modal, setModal] = useState<null | 'assign' | 'addBot'>(null);
  const [mutedUntil, setMutedUntil] = useState<string | null>(conversation.myMutedUntil ?? null);
  const [menuBusy, setMenuBusy] = useState(false);
  const isMuted = !!mutedUntil && new Date(mutedUntil).getTime() > Date.now();
  const isGroupAdmin = conversation.type === 'group' && (conversation.myRole === 'owner' || conversation.myRole === 'admin');
  // For direct chats, prefer the lightweight `peer` handle attached by the
  // list endpoint; fall back to scanning `participants` when the detail
  // endpoint hydrated it instead. Groups/system rows use the stored title.
  const directPeer = useMemo(() => {
    if (conversation.type !== 'direct' && conversation.type !== 'api') return null;
    if (conversation.peer) return conversation.peer;
    return null;
  }, [conversation]);

  const displayName = useMemo(() => {
    if (conversation.type === 'system') return conversation.title ?? 'Notification';
    if (conversation.type === 'group') return conversation.title ?? 'Group chat';
    if (conversation.type === 'bot') return conversation.peer?.name ?? conversation.title ?? 'Bot';
    return directPeer?.name ?? conversation.title ?? 'Chat';
  }, [conversation, directPeer]);

  const subtitle = useMemo(() => {
    if (typingUsers.length > 0) {
      return typingUsers.length === 1 ? `${typingUsers[0]!.name} is typing…` : 'Several people are typing…';
    }
    if (conversation.type === 'group') return `${conversation.participantCount} members`;
    if (conversation.type === 'bot') return control?.mode === 'live' ? `Chatting with ${control.assignedTo?.name ?? 'the team'}` : 'Automated assistant';
    if (conversation.type === 'system') return 'System notifications';
    return directPeer ? `@${directPeer.username}` : '';
  }, [conversation, directPeer, typingUsers]);

  const isSystem = conversation.type === 'system';
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuthStore();

  /**
   * Base chat path for the current role — drops the `:conversationId`
   * segment. Example: `/owner/chat/69e…` → `/owner/chat`.
   * Used for the "Close chat" menu action.
   */
  const chatBasePath = useMemo(() => {
    const parts = location.pathname.split('/');
    const chatIdx = parts.indexOf('chat');
    if (chatIdx > 0) return parts.slice(0, chatIdx + 1).join('/');
    return '/chat';
  }, [location.pathname]);

  const membersPath = useMemo(() => {
    const prefix = dashboardPrefix(user?.role);
    return `${prefix}/chat/${conversation._id}/members`;
  }, [user, conversation._id]);

  const handleCloseChat = () => navigate(chatBasePath);

  const setMute = async (minutes: number) => {
    if (menuBusy) return;
    setMenuBusy(true);
    try {
      const r = await chatApi.setMute(conversation._id, minutes);
      setMutedUntil(r.mutedUntil ?? null);
      toast.success(minutes === 0 ? 'Notifications on' : 'Conversation muted');
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Could not update notifications');
    } finally {
      setMenuBusy(false);
    }
  };

  const removeBot = async () => {
    if (!control || menuBusy) return;
    const ok = await confirmDialog({ title: 'Remove the bot?', message: conversation.type === 'direct' ? 'The bot will stop answering in this chat. You can reply yourself.' : 'It will stop answering in this group.', confirmText: 'Remove', tone: 'danger' });
    if (!ok) return;
    setMenuBusy(true);
    try {
      await chatbotControlApi.unbind(control.botId, conversation._id);
      toast.success('Bot removed');
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Could not remove the bot');
    } finally {
      setMenuBusy(false);
    }
  };

  // Context-aware ⋯ menu: bot/live switch, staff actions, group bot binding,
  // "Chat with a bot…", mute, group info, close.
  const busy = !!controlPending || menuBusy;
  const menuItems: MenuItem[] = [];
  if (control && onControl) {
    if (isStaff) {
      if (control.mode === 'live') menuItems.push({ label: 'Hand back to bot', icon: <Bot size={14} />, disabled: busy, onSelect: () => void onControl('handBack') });
      else menuItems.push({ label: 'Take over', icon: <Headset size={14} />, disabled: busy, onSelect: () => void onControl('takeOver') });
      menuItems.push({ label: 'Assign…', icon: <UserPlus size={14} />, disabled: busy, onSelect: () => setModal('assign') });
    }
    // Customers switch with the button on the status bar under the header.
  }
  // Group admins attach a bot to the group; in a 1:1 chat either side can let
  // their own bot answer, and the team (bot owner) can stop it again.
  const isDirect = conversation.type === 'direct';
  if (isGroupAdmin || (isDirect && (!control || isStaff))) {
    if (control) menuItems.push({ label: isDirect ? 'Stop bot replies' : 'Remove bot', icon: <Trash2 size={14} />, danger: true, disabled: busy, onSelect: () => void removeBot() });
    else menuItems.push({ label: isDirect ? 'Let my bot reply…' : 'Add a bot…', icon: <Bot size={14} />, onSelect: () => setModal('addBot') });
  }
  if (conversation.type === 'group') menuItems.push({ label: 'Group info', icon: <Info size={14} />, onSelect: () => navigate(membersPath) });
  if (isMuted) menuItems.push({ label: 'Unmute notifications', icon: <Bell size={14} />, disabled: busy, onSelect: () => void setMute(0) });
  else MUTE_OPTIONS.forEach((o) => menuItems.push({ label: o.label, icon: <BellOff size={14} />, disabled: busy, onSelect: () => void setMute(o.minutes) }));
  menuItems.push({ label: 'Close chat', icon: <X size={14} />, onSelect: handleCloseChat });

  return (
    <div
      className="relative z-30 flex-shrink-0 flex min-h-14 sm:min-h-16 items-center gap-2 sm:gap-3 px-3 sm:px-4 py-2 border-b border-line bg-surface"
      style={{ paddingTop: 'calc(env(safe-area-inset-top) + 0.625rem)' }}
    >
      {/* Back button (mobile) */}
      <IconButton label="Back to conversations" onClick={onBack} className="lg:hidden">
        <ArrowLeft size={16} />
      </IconButton>

      <ChatAvatar conversation={conversation} currentUserId={currentUserId} size="md" />

      <div className="flex-1 min-w-0">
        <h3 className="flex items-center gap-1.5 text-sm font-semibold text-ink">
          <span className="truncate">{displayName}</span>
          {conversation.type === 'bot' && <span className="shrink-0 rounded bg-primary/10 px-1 py-px text-[10px] font-semibold uppercase tracking-wide text-primary">Bot</span>}
        </h3>
        <p className={`text-xs font-medium truncate ${typingUsers.length > 0 ? 'text-primary' : 'text-muted'}`}>{subtitle}</p>
      </div>

      {/* Action buttons */}
      {!isSystem && (
        <div className="flex items-center gap-0.5 sm:gap-1 flex-shrink-0">
          {conversation.type === 'group' && (
            <IconButton label="View members" onClick={() => navigate(membersPath)} className="hidden sm:inline-flex">
              <Users size={16} />
            </IconButton>
          )}
          {/* Phone/Video hidden on XS (≤380px) */}
          <IconButton label="Voice call" className={conversation.type === 'bot' ? 'hidden' : 'hidden min-[381px]:inline-flex'}>
            <Phone size={16} />
          </IconButton>
          <IconButton label="Video call" className={conversation.type === 'bot' ? 'hidden' : 'hidden min-[381px]:inline-flex'}>
            <Video size={16} />
          </IconButton>
          <Menu
            label="Conversation actions"
            items={menuItems}
            trigger={(props) => (
              <IconButton label="More actions" {...props}>
                <MoreVertical size={16} />
              </IconButton>
            )}
          />
        </div>
      )}
      {modal === 'assign' && control && onControl && (
        <AssignModal
          open
          onClose={() => setModal(null)}
          botId={control.botId}
          onAssign={async (userId) => {
            try { await chatbotControlApi.assign(conversation._id, userId); toast.success('Conversation assigned'); }
            catch (e: unknown) { toast.error(e instanceof Error ? e.message : 'Could not assign'); throw e; }
          }}
        />
      )}
      {modal === 'addBot' && <AddBotModal open onClose={() => setModal(null)} conversationId={conversation._id} />}
    </div>
  );
});

ChatHeader.displayName = 'ChatHeader';
