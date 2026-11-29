/**
 * Demo chatbots (v2). Each entry becomes a published (live) bot built from
 * the starter templates, owned by an existing seeded account. Live bots of
 * one owner never share a channel (the runtime picks one bot per channel).
 */
import type { TemplateKey } from '../../../modules/chatbot/bot.templates.js';
import type { Channel } from '../../../modules/chatbot/models/bot.model.js';

export interface ChatbotSeed {
  ownerEmail: string;
  name: string;
  description: string;
  template: TemplateKey;
  channels: Record<Channel, boolean>;
}

export const CHATBOT_SEEDS: ChatbotSeed[] = [
  {
    ownerEmail: 'owner@cinemaconnect.com',
    name: 'Booking help',
    description: 'Welcomes customers, finds showtimes, collects refund details and opens a ticket.',
    template: 'booking',
    channels: { inApp: true, widget: true, api: false },
  },
  {
    ownerEmail: 'sudhi@developer.com',
    name: 'FAQ',
    description: 'Answers hours, pricing and refund questions; hands over on "agent".',
    template: 'faq',
    channels: { inApp: true, widget: false, api: false },
  },
  {
    ownerEmail: 'sudhi@developer.com',
    name: 'Lead capture',
    description: 'Collects name, email and interest from website visitors.',
    template: 'lead',
    channels: { inApp: false, widget: true, api: false },
  },
];
