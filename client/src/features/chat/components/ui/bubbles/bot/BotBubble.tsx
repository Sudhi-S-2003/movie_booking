import { memo, useContext } from 'react';
import { CardMetaContext } from '../Card.js';
import { TextBlock } from './blocks/TextBlock.js';
import { ImageBlock } from './blocks/ImageBlock.js';
import { FileBlock } from './blocks/FileBlock.js';
import { ButtonsBlock } from './blocks/ButtonsBlock.js';
import { QuickReplies } from './blocks/QuickReplies.js';
import { HandoffNotice } from './blocks/HandoffNotice.js';
import type { ChatMessage } from '../../../types.js';

interface BotBubbleProps {
  msg: ChatMessage;
  /** Interactive part answerable (open and not superseded by a newer human message). */
  open: boolean;
  /** This is the latest bot message → may show quick replies below. */
  isLatest: boolean;
  onReply?: ((label: string) => void) | undefined;
}

/**
 * Bot reply frame: blocks stacked in one received-style card (text, media,
 * files, stacked action buttons), the shared time meta in its footer, then —
 * outside the frame — quick-reply chips (latest open message only) and a
 * hand-off pill. `question` blocks render nothing here; they adapt the composer.
 */
export const BotBubble = memo(({ msg, open, isLatest, onReply }: BotBubbleProps) => {
  const meta = useContext(CardMetaContext);
  const bot = msg.bot;
  const reply = (label: string) => { if (open && onReply) onReply(label); };

  if (!bot) {
    return <div className="rounded-[18px] rounded-tl-[6px] bg-surface-2 px-3 py-1.5 text-[15px] text-ink shadow-sm">{msg.text}</div>;
  }

  const answer = bot.interactive?.answer;
  const framed = bot.blocks.filter((b) => b.type === 'text' || b.type === 'image' || b.type === 'file' || b.type === 'buttons');
  const quick = bot.blocks.find((b) => b.type === 'quickReplies');
  const handoff = bot.blocks.find((b) => b.type === 'handoff');

  return (
    <div className="flex min-w-0 max-w-full flex-col items-start">
      {framed.length > 0 && (
        <div className="w-[300px] max-w-full overflow-hidden rounded-2xl rounded-tl-[6px] border border-line bg-surface-2 shadow-sm">
          {framed.map((b, i) => {
            switch (b.type) {
              case 'text': return <TextBlock key={i} text={b.text} />;
              case 'image': return <ImageBlock key={i} url={b.url} {...(b.alt ? { alt: b.alt } : {})} />;
              case 'file': return <FileBlock key={i} url={b.url} {...(b.name ? { name: b.name } : {})} />;
              case 'buttons': return <ButtonsBlock key={i} buttons={b.buttons} open={open} answer={answer} onReply={reply} />;
              default: return null;
            }
          })}
          {meta && <div className="flex justify-end px-3 pb-1.5">{meta}</div>}
        </div>
      )}

      {quick && quick.type === 'quickReplies' && open && isLatest && (
        <QuickReplies options={quick.options} onReply={reply} autoFocus />
      )}
      {quick && quick.type === 'quickReplies' && !open && answer && (
        <p className="mt-1 px-1 text-xs text-muted">You chose “{answer}”</p>
      )}

      {handoff && handoff.type === 'handoff' && <HandoffNotice target={handoff.target} />}
    </div>
  );
});
BotBubble.displayName = 'BotBubble';
