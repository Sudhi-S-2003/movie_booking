/**
 * Optional AI drafting hook — OFF by default (CHATBOT_AI_DRAFT=1 to expose).
 *
 * TODO(llm): plug a provider here. Contract: take a plain-language
 * description and return a `BotFlow` that passes definitionSchema +
 * validateDefinition; the editor shows it for review before inserting.
 * No external API is called today.
 */
import { Errors } from '../../core/http/errors.js';
import type { BotFlow } from './definition.schema.js';

export const aiDraftEnabled = () => process.env.CHATBOT_AI_DRAFT === '1';

export const generateFlowFromDescription = async (description: string): Promise<{ flow: BotFlow }> => {
  if (!aiDraftEnabled()) throw Errors.serviceUnavailable('AI drafting is not enabled');
  // Placeholder until a provider is configured: a single message echoing the brief.
  return {
    flow: {
      id: 'ai_draft',
      name: 'AI draft',
      startNodeId: 'n1',
      nodes: [{ id: 'n1', type: 'message', position: { x: 0, y: 0 }, data: { text: description.slice(0, 500) } }],
    },
  };
};
