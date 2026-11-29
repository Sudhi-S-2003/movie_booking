import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Link2, Trash2, Plus, KeyRound } from 'lucide-react';
import { Panel, Field, Input, Textarea, Dropdown, Switch, Button, IconButton, Notice } from '../../../components/ui/index.js';
import { toast } from '../../../utils/toast.js';
import { chatbotApi, errorMessage } from '../api.js';
import { Disclosure } from './NodeInspector.js';
import type { Bot, BotDefinition, BotSettings, Channels } from '../types.js';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const copy = async (text: string) => { try { await navigator.clipboard.writeText(text); toast.success('Copied'); } catch { toast.error('Could not copy'); } };

/** Conversations this bot answers in (explicit bindings). */
const ConnectedChats = ({ botId }: { botId: string }) => {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['chatbot-bindings', botId], queryFn: () => chatbotApi.bindings(botId) });
  const [conv, setConv] = useState('');
  const refresh = () => qc.invalidateQueries({ queryKey: ['chatbot-bindings', botId] });
  return (
    <Panel title="Connected chats" description="The bot only answers in chats connected here (and website / API chats on the channels above). In groups it answers when @mentioned or on its phrases.">
      <div className="space-y-2">
        {(q.data ?? []).length === 0 && <p className="text-xs text-muted">No chats connected yet.</p>}
        {(q.data ?? []).map((b) => (
          <div key={b.conversationId} className="flex items-center justify-between gap-2 rounded-ui border border-line px-3 py-1.5 text-sm">
            <span className="truncate font-mono text-xs">{b.conversationId}</span>
            <span className="text-xs text-muted">{b.scope === 'member' ? 'Group' : 'Direct'}{b.control !== 'bot' ? ` · ${b.control === 'live' ? 'agent chatting' : 'waiting for agent'}` : ''}</span>
            <IconButton label="Disconnect" onClick={async () => { try { await chatbotApi.unbind(botId, b.conversationId); void refresh(); } catch (e) { toast.error(errorMessage(e)); } }}><Trash2 className="h-4 w-4" /></IconButton>
          </div>
        ))}
        <form className="flex gap-2" onSubmit={async (e) => {
          e.preventDefault();
          try { await chatbotApi.bind(botId, conv.trim()); setConv(''); toast.success('Chat connected'); void refresh(); } catch (err) { toast.error(errorMessage(err)); }
        }}>
          <Input aria-label="Conversation id" placeholder="Conversation id (from the chat’s URL)" value={conv} onChange={(e) => setConv(e.target.value)} />
          <Button type="submit" size="sm" variant="secondary" disabled={!/^[a-f0-9]{24}$/i.test(conv.trim())}>Connect</Button>
        </form>
      </div>
    </Panel>
  );
};

export const SettingsPanel = ({ bot, def, update, onBotChange }: {
  bot: Bot; def: BotDefinition;
  update: (fn: (d: BotDefinition) => BotDefinition) => void;
  onBotChange: (b: Bot) => void;
}) => {
  const s = def.settings;
  const setS = (patch: Partial<BotSettings>) => update((d) => ({ ...d, settings: { ...d.settings, ...patch } }));
  const [profile, setProfile] = useState({ name: bot.name, description: bot.description, avatarUrl: bot.avatarUrl });
  const [secret, setSecret] = useState({ name: '', value: '' });
  const [preview, setPreview] = useState<{ url: string; expiresAt: string } | null>(null);

  const saveProfile = async (patch: Partial<typeof profile> & { channels?: Partial<Channels> }) => {
    try { onBotChange(await chatbotApi.update(bot.id, patch)); toast.success('Saved'); } catch (e) { toast.error(errorMessage(e)); }
  };
  const flowOptions = def.flows.map((f) => ({ value: f.id, label: f.name }));
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const snippet = `<iframe src="${origin}/chat/CONVERSATION_ID?signature=…" title="${bot.name}" style="width:380px;height:560px;border:0;border-radius:16px"></iframe>`;

  return (
    <div className="mx-auto max-w-3xl space-y-4 p-4 md:p-6">
      <Panel title="Profile" description="How the bot appears in chats.">
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void saveProfile(profile); }}>
          <Field label="Name" required><Input value={profile.name} maxLength={60} onChange={(e) => setProfile({ ...profile, name: e.target.value })} /></Field>
          <Field label="Short description" hint="Only you see this."><Input value={profile.description} maxLength={300} onChange={(e) => setProfile({ ...profile, description: e.target.value })} /></Field>
          <Field label="Picture link" hint="Optional https link to a square image."><Input value={profile.avatarUrl} placeholder="https://…" onChange={(e) => setProfile({ ...profile, avatarUrl: e.target.value })} /></Field>
          <div className="flex justify-end"><Button type="submit" size="sm" disabled={!profile.name.trim()}>Save profile</Button></div>
        </form>
      </Panel>

      <Panel title="When the bot doesn’t understand" description="What happens when no phrase matches. Close matches are suggested automatically.">
        <div className="space-y-3">
          <Dropdown label="Then" value={s.fallback.mode} onChange={(mode) => setS({ fallback: { ...s.fallback, mode } })}
            options={[{ value: 'message', label: 'Reply with a message' }, { value: 'flow', label: 'Start a flow' }, { value: 'handoff', label: 'Hand over to a person' }, { value: 'none', label: 'Stay quiet' }]} />
          {s.fallback.mode === 'message' && <Field label="Message"><Textarea rows={2} className="min-h-0" value={s.fallback.message} onChange={(e) => setS({ fallback: { ...s.fallback, message: e.target.value } })} /></Field>}
          {s.fallback.mode === 'flow' && <Dropdown label="Flow" value={s.fallback.flowId ?? ''} placeholder="Choose a flow" onChange={(flowId) => setS({ fallback: { ...s.fallback, flowId } })} options={flowOptions} />}
          <Dropdown label="Welcome flow (first message)" value={s.welcomeFlowId ?? ''} onChange={(v) => setS({ welcomeFlowId: v || undefined })}
            options={[{ value: '', label: 'None — wait for a phrase' }, ...flowOptions]} />
        </div>
      </Panel>

      <Panel title="Keep the conversation going" description="Avoid dead ends after an answer.">
        <div className="space-y-3">
          <Switch checked={s.afterAnswer?.enabled ?? true} onChange={(enabled) => setS({ afterAnswer: { prompt: 'Anything else I can help with?', goodbye: 'Glad I could help! Message me any time.', ...s.afterAnswer, enabled } })}
            label="After each answer, offer the main menu" description="Shows your welcome choices again with “Talk to a person” and “That’s all”." />
          {(s.afterAnswer?.enabled ?? true) && (
            <Field label="Ask"><Input value={s.afterAnswer?.prompt ?? 'Anything else I can help with?'} maxLength={300}
              onChange={(e) => setS({ afterAnswer: { goodbye: 'Glad I could help! Message me any time.', enabled: true, ...s.afterAnswer, prompt: e.target.value } })} /></Field>
          )}
        </div>
      </Panel>

      <ConnectedChats botId={bot.id} />

      <Panel title="Hand-over to a person" description="Used by “Hand over to a person” steps.">
        <div className="space-y-3">
          <Dropdown label="Hand over by" value={s.handoff.target} onChange={(target) => setS({ handoff: { ...s.handoff, target } })}
            options={[{ value: 'ticket', label: 'Opening a support ticket', description: 'Your support team sees it in Support with the collected answers.' }, { value: 'member', label: 'Letting the team reply in the chat', description: 'The bot goes quiet in that chat until someone hands it back.' }]} />
          <Field label="Default message"><Textarea rows={2} className="min-h-0" value={s.handoff.message} onChange={(e) => setS({ handoff: { ...s.handoff, message: e.target.value } })} /></Field>
        </div>
      </Panel>

      <Panel title="Where the bot answers" description="One live bot per place. Changes apply immediately.">
        <div className="space-y-3">
          <Switch checked={bot.channels.inApp} onChange={(inApp) => void saveProfile({ channels: { inApp } })} label="In-app chat" description="Direct messages people send you in Chat." />
          <Switch checked={bot.channels.widget} onChange={(widget) => void saveProfile({ channels: { widget } })} label="Website chat" description="Guests chatting through a signed chat link embedded on your site." />
          <Switch checked={bot.channels.api} onChange={(api) => void saveProfile({ channels: { api } })} label="API conversations" description="Messages your systems send through the Chat API." />
          {bot.channels.widget && (
            <div className="space-y-1.5">
              <p className="text-xs text-muted">Embed on your website: create a guest chat link for each visitor with the Chat API (see API docs → Chat), then show it in an iframe:</p>
              <div className="relative">
                <pre className="overflow-x-auto rounded-ui border border-line bg-surface-2 p-3 pr-10 text-[11px] text-ink">{snippet}</pre>
                <IconButton label="Copy embed code" className="absolute right-1.5 top-1.5" onClick={() => void copy(snippet)}><Copy className="h-4 w-4" /></IconButton>
              </div>
            </div>
          )}
        </div>
      </Panel>

      <Panel title="Get feedback before publishing" description="A private link to try your latest draft. It expires after 3 days.">
        {preview ? (
          <div className="flex items-center gap-2">
            <Input readOnly value={preview.url} aria-label="Preview link" onFocus={(e) => e.target.select()} />
            <IconButton label="Copy link" onClick={() => void copy(preview.url)}><Copy className="h-4 w-4" /></IconButton>
          </div>
        ) : (
          <Button variant="secondary" size="sm" onClick={async () => {
            try { const r = await chatbotApi.previewLink(bot.id); setPreview({ url: `${origin}/bot-preview/${r.token}`, expiresAt: r.expiresAt }); } catch (e) { toast.error(errorMessage(e)); }
          }}><Link2 className="h-4 w-4" aria-hidden />Create preview link</Button>
        )}
      </Panel>

      <Disclosure title="Advanced: business hours, saved answers, API keys, session length">
        <section className="space-y-3">
          <Switch checked={s.businessHours.enabled} onChange={(enabled) => setS({ businessHours: { ...s.businessHours, enabled, days: s.businessHours.days.length ? s.businessHours.days : [1, 2, 3, 4, 5].map((day) => ({ day, start: '09:00', end: '18:00' })) } })}
            label="Business hours" description="Outside these hours, hand-overs reply with the offline message instead." />
          {s.businessHours.enabled && (<>
            <Field label="Time zone" hint="e.g. Asia/Kolkata, Europe/London"><Input value={s.businessHours.timezone} onChange={(e) => setS({ businessHours: { ...s.businessHours, timezone: e.target.value } })} /></Field>
            <div className="space-y-1.5">
              {DAYS.map((label, day) => {
                const slot = s.businessHours.days.find((d) => d.day === day);
                const setSlot = (v: { start: string; end: string } | null) => setS({ businessHours: { ...s.businessHours, days: [...s.businessHours.days.filter((d) => d.day !== day), ...(v ? [{ day, ...v }] : [])].sort((a, b) => a.day - b.day) } });
                return (
                  <div key={day} className="flex items-center gap-2 text-sm">
                    <label className="flex w-20 items-center gap-2"><input type="checkbox" checked={!!slot} onChange={(e) => setSlot(e.target.checked ? { start: '09:00', end: '18:00' } : null)} />{label}</label>
                    {slot ? (<>
                      <input type="time" aria-label={`${label} opens`} value={slot.start} onChange={(e) => setSlot({ ...slot, start: e.target.value })} className="rounded border border-line bg-transparent px-2 py-1 text-xs" />
                      <span className="text-muted">–</span>
                      <input type="time" aria-label={`${label} closes`} value={slot.end} onChange={(e) => setSlot({ ...slot, end: e.target.value })} className="rounded border border-line bg-transparent px-2 py-1 text-xs" />
                    </>) : <span className="text-xs text-muted">Closed</span>}
                  </div>
                );
              })}
            </div>
            <Field label="Offline message"><Textarea rows={2} className="min-h-0" value={s.businessHours.offlineMessage} onChange={(e) => setS({ businessHours: { ...s.businessHours, offlineMessage: e.target.value } })} /></Field>
          </>)}
        </section>

        <section className="space-y-2 border-t border-line pt-3">
          <h3 className="text-sm font-medium text-ink">Saved answers with defaults</h3>
          <p className="text-xs text-muted">Answers from questions are saved automatically. Add one here only if you need a starting value.</p>
          {def.variables.map((v, i) => (
            <div key={i} className="grid grid-cols-[1fr_1fr_auto] items-center gap-2">
              <Input aria-label="Name" value={v.key} onChange={(e) => update((d) => ({ ...d, variables: d.variables.map((x, k) => (k === i ? { ...x, key: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '_') } : x)) }))} />
              <Input aria-label="Default value" placeholder="Default (optional)" value={v.default ?? ''} onChange={(e) => update((d) => ({ ...d, variables: d.variables.map((x, k) => (k === i ? { ...x, default: e.target.value || undefined } : x)) }))} />
              <IconButton label="Remove" onClick={() => update((d) => ({ ...d, variables: d.variables.filter((_, k) => k !== i) }))}><Trash2 className="h-4 w-4" /></IconButton>
            </div>
          ))}
          <Button size="sm" variant="secondary" onClick={() => update((d) => ({ ...d, variables: [...d.variables, { key: `value_${d.variables.length + 1}`, type: 'text' }] }))}><Plus className="h-3.5 w-3.5" aria-hidden />Add</Button>
        </section>

        <section className="space-y-2 border-t border-line pt-3">
          <h3 className="flex items-center gap-1.5 text-sm font-medium text-ink"><KeyRound className="h-4 w-4" aria-hidden />API keys for “Call an API” steps</h3>
          <p className="text-xs text-muted">Stored encrypted and never shown again. Use as {'{{secret.NAME}}'} in headers.</p>
          {bot.secrets.map((x) => (
            <div key={x.name} className="flex items-center justify-between rounded-ui border border-line px-3 py-1.5 text-sm">
              <span className="font-mono text-xs">{x.name} <span className="text-muted">••••{x.hint}</span></span>
              <IconButton label={`Delete ${x.name}`} onClick={async () => { try { onBotChange(await chatbotApi.deleteSecret(bot.id, x.name)); } catch (e) { toast.error(errorMessage(e)); } }}><Trash2 className="h-4 w-4" /></IconButton>
            </div>
          ))}
          <form className="grid grid-cols-[1fr_1fr_auto] gap-2" onSubmit={async (e) => {
            e.preventDefault();
            try { onBotChange(await chatbotApi.setSecret(bot.id, secret.name, secret.value)); setSecret({ name: '', value: '' }); toast.success('Key saved'); } catch (err) { toast.error(errorMessage(err)); }
          }}>
            <Input aria-label="Key name" placeholder="NAME" value={secret.name} onChange={(e) => setSecret({ ...secret, name: e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, '_') })} />
            <Input aria-label="Key value" type="password" placeholder="Value" value={secret.value} autoComplete="off" onChange={(e) => setSecret({ ...secret, value: e.target.value })} />
            <Button type="submit" size="sm" disabled={!secret.name || !secret.value}>Save</Button>
          </form>
        </section>

        <section className="space-y-2 border-t border-line pt-3">
          <Switch checked={s.builtins?.enabled ?? true} onChange={(enabled) => setS({ builtins: { enabled } })}
            label="Built-in commands" description="“help”, “menu”, “start” show the menu · “restart” starts over · “agent”, “human” hand over to a person. Recommended." />
        </section>

        <section className="border-t border-line pt-3">
          <Field label="Forget an unfinished conversation after (minutes)" hint="If someone stops replying, the next message starts fresh.">
            <Input type="number" min={5} max={1440} value={s.sessionTimeoutMinutes} onChange={(e) => setS({ sessionTimeoutMinutes: Math.min(1440, Math.max(5, Number(e.target.value) || 30)) })} />
          </Field>
        </section>
      </Disclosure>
      {bot.status === 'draft' && <Notice tone="info">Settings are part of the draft. Publish to make them live.</Notice>}
    </div>
  );
};

export default SettingsPanel;
