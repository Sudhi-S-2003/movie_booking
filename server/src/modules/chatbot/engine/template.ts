/** `{{variable}}` interpolation. Unknown variables render as empty strings. */
export type Vars = Record<string, string>;

const TOKEN = /\{\{\s*([a-zA-Z][\w.]{0,60})\s*\}\}/g;

export const SYSTEM_VARIABLES = ['user.name', 'user.email', 'conversation.id', 'bot.name', 'time.now', 'date.today'] as const;

export const render = (tpl: string, vars: Vars, secrets?: Record<string, string>): string =>
  tpl.replace(TOKEN, (_, key: string) => {
    if (key.startsWith('secret.')) return secrets?.[key.slice(7)] ?? '';
    return vars[key] ?? '';
  });

export const referencedVariables = (tpl: string): string[] => [...tpl.matchAll(TOKEN)].map((m) => m[1] ?? '');
