import React, { memo } from 'react';
import { Users } from 'lucide-react';
import type { PublicChatSummary } from '../../../services/api/chat.api.js';

interface PublicChatCardProps {
  conversation: PublicChatSummary;
  children: React.ReactNode;
}

/**
 * Shared presentation shell for public-facing chat pages (social resolver
 * and invite preview). Renders the avatar, title, slug, member count and
 * slots the page-specific CTA below.
 */
export const PublicChatCard = memo(({ conversation, children }: PublicChatCardProps) => {
  const initial = (conversation.title?.[0] ?? 'G').toUpperCase();

  return (
    <div className="w-full max-w-md overflow-hidden rounded-card border border-line bg-surface shadow-xl">
      <div className="flex flex-col items-center gap-4 px-6 pb-6 pt-8 text-center sm:px-8">
        {conversation.avatarUrl ? (
          <img
            src={conversation.avatarUrl}
            alt={conversation.title ?? 'Group'}
            className="h-20 w-20 rounded-card object-cover ring-1 ring-line"
          />
        ) : (
          <div className="flex h-20 w-20 items-center justify-center rounded-card bg-primary/12 text-3xl font-semibold text-primary">
            {initial}
          </div>
        )}
        <div className="space-y-1">
          <h1 className="text-xl font-semibold text-ink">{conversation.title ?? 'Untitled group'}</h1>
          {conversation.publicName && <p className="text-sm text-muted">@{conversation.publicName}</p>}
        </div>
        <div className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface-2 px-3 py-1 text-xs text-muted">
          <Users className="h-3.5 w-3.5" aria-hidden /> {conversation.participantCount}{' '}
          {conversation.participantCount === 1 ? 'member' : 'members'}
        </div>
      </div>
      <div className="border-t border-line bg-surface-2 px-6 py-5 sm:px-8">{children}</div>
    </div>
  );
});

PublicChatCard.displayName = 'PublicChatCard';
