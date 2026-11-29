/** Starter templates for the bots gallery (also used by the demo seed). */
import { emptyDefinition, type BotDefinition, type BotNode } from './definition.schema.js';

export const TEMPLATE_KEYS = ['blank', 'faq', 'lead', 'booking', 'support'] as const;
export type TemplateKey = (typeof TEMPLATE_KEYS)[number];

export const TEMPLATE_GALLERY: { key: TemplateKey; name: string; description: string }[] = [
  { key: 'blank', name: 'Start from scratch', description: 'An empty bot with a welcome message.' },
  { key: 'faq', name: 'FAQ bot', description: 'Answers common questions from keywords, with a helpful fallback.' },
  { key: 'lead', name: 'Lead capture', description: 'Collects name, email and interest, then hands over to sales.' },
  { key: 'booking', name: 'Booking help', description: 'Guides customers through tickets, refunds and showtimes.' },
  { key: 'support', name: 'Support triage', description: 'Classifies the issue and opens a support ticket.' },
];

/** Lay nodes out top-to-bottom so templates look tidy on the canvas. */
const column = (nodes: Omit<BotNode, 'position'>[], x = 0): BotNode[] =>
  nodes.map((n, i) => ({ ...n, position: { x, y: i * 160 } }) as BotNode);

const welcomeOnly = (def: BotDefinition, text: string): BotDefinition => ({
  ...def,
  settings: { ...def.settings, welcomeFlowId: 'welcome' },
  flows: [
    {
      id: 'welcome',
      name: 'Welcome',
      startNodeId: 'w1',
      nodes: column([{ id: 'w1', type: 'message', data: { text } }]),
    },
  ],
});

export const buildTemplate = (key: TemplateKey): BotDefinition => {
  const base = emptyDefinition();
  switch (key) {
    case 'blank':
      return welcomeOnly(base, 'Hi {{user.name}}! How can I help you today?');

    case 'faq':
      return {
        ...base,
        settings: {
          ...base.settings,
          welcomeFlowId: 'welcome',
          fallback: { mode: 'message', message: 'I can help with hours, pricing or refunds. Type one of those, or "agent" to talk to a person.' },
        },
        triggers: [
          { id: 't_hours', type: 'keyword', match: 'contains', values: ['hours', 'open', 'timing'], flowId: 'hours', priority: 10, enabled: true },
          { id: 't_price', type: 'keyword', match: 'contains', values: ['price', 'pricing', 'cost'], flowId: 'pricing', priority: 10, enabled: true },
          { id: 't_refund', type: 'phrases', values: ['refund', 'cancel my booking', 'money back'], flowId: 'refunds', priority: 5, enabled: true },
          { id: 't_agent', type: 'keyword', match: 'exact', values: ['agent', 'human'], flowId: 'agent', priority: 20, enabled: true },
        ],
        flows: [
          { id: 'welcome', name: 'Welcome', startNodeId: 'w1', nodes: column([
            { id: 'w1', type: 'buttons', data: { text: 'Hi {{user.name}} 👋 What would you like to know?', buttons: [
              { id: 'b1', label: 'Opening hours', next: 'w2' }, { id: 'b2', label: 'Pricing', next: 'w3' }, { id: 'b3', label: 'Talk to a person', next: 'w4' }] } },
            { id: 'w2', type: 'jump', data: { flowId: 'hours' } },
            { id: 'w3', type: 'jump', data: { flowId: 'pricing' } },
            { id: 'w4', type: 'jump', data: { flowId: 'agent' } },
          ]) },
          { id: 'hours', name: 'Opening hours', startNodeId: 'h1', nodes: column([
            { id: 'h1', type: 'message', data: { text: 'We are open every day from 9:00 to 23:00.' } }]) },
          { id: 'pricing', name: 'Pricing', startNodeId: 'p1', nodes: column([
            { id: 'p1', type: 'message', data: { text: 'Tickets start at ₹150. Weekday matinees are 20% off.' } }]) },
          { id: 'refunds', name: 'Refunds', startNodeId: 'r1', nodes: column([
            { id: 'r1', type: 'message', data: { text: 'Bookings can be cancelled up to 2 hours before the show for a full refund from "My bookings".' } }]) },
          { id: 'agent', name: 'Talk to a person', startNodeId: 'a1', nodes: column([
            { id: 'a1', type: 'handoff', data: { message: 'Sure — connecting you with our team. They will reply here.' } }]) },
        ],
      };

    case 'lead':
      return {
        ...base,
        settings: { ...base.settings, welcomeFlowId: 'lead', handoff: { target: 'member', message: 'Thanks {{name}}! Someone from our team will reach out at {{email}}.' } },
        variables: [
          { key: 'name', type: 'text' }, { key: 'email', type: 'text' }, { key: 'interest', type: 'text' },
        ],
        triggers: [{ id: 't_demo', type: 'phrases', values: ['book a demo', 'pricing plans', 'talk to sales'], flowId: 'lead', priority: 10, enabled: true }],
        flows: [{ id: 'lead', name: 'Lead capture', startNodeId: 'l1', nodes: column([
          { id: 'l1', type: 'question', data: { text: 'Hi! What should I call you?', variable: 'name', validation: 'text', retries: 1, errorText: 'Please type your name.', next: 'l2' } },
          { id: 'l2', type: 'question', data: { text: 'Nice to meet you, {{name}}. What is your work email?', variable: 'email', validation: 'email', retries: 2, errorText: 'That doesn’t look like an email — try again?', next: 'l3' } },
          { id: 'l3', type: 'buttons', data: { text: 'What are you interested in?', saveAs: 'interest', buttons: [
            { id: 'i1', label: 'Pricing', next: 'l4' }, { id: 'i2', label: 'A demo', next: 'l4' }, { id: 'i3', label: 'Partnership', next: 'l4' }] } },
          { id: 'l4', type: 'handoff', data: { message: '' } },
        ]) }],
      };

    case 'booking':
      return {
        ...base,
        settings: { ...base.settings, welcomeFlowId: 'welcome', fallback: { mode: 'flow', message: '', flowId: 'welcome' } },
        variables: [{ key: 'topic', type: 'text' }, { key: 'email', type: 'text' }, { key: 'booking_ref', type: 'text' }],
        triggers: [
          { id: 't_menu', type: 'keyword', match: 'exact', values: ['menu', 'help', 'start'], flowId: 'welcome', priority: 30, enabled: true },
          { id: 't_refund', type: 'phrases', values: ['refund', 'cancel booking', 'cancel ticket'], flowId: 'refund', priority: 10, enabled: true },
        ],
        flows: [
          { id: 'welcome', name: 'Main menu', startNodeId: 'm1', nodes: column([
            { id: 'm1', type: 'message', data: { text: 'Hi {{user.name}}! I am the booking assistant.', delayMs: 400, next: 'm2' } },
            { id: 'm2', type: 'buttons', data: { text: 'What do you need help with?', saveAs: 'topic', buttons: [
              { id: 'b1', label: 'Find showtimes', next: 'm3' }, { id: 'b2', label: 'Refund a booking', next: 'm4' }, { id: 'b3', label: 'Something else', next: 'm5' }] } },
            { id: 'm3', type: 'message', data: { text: 'Browse all showtimes on the Movies page — pick a theatre to see seats.' } },
            { id: 'm4', type: 'jump', data: { flowId: 'refund' } },
            { id: 'm5', type: 'handoff', data: { message: 'Let me get a person to help you.' } },
          ]) },
          { id: 'refund', name: 'Refund request', startNodeId: 'r1', nodes: column([
            { id: 'r1', type: 'question', data: { text: 'Sorry to hear that. What is your booking reference?', variable: 'booking_ref', validation: 'text', retries: 1, errorText: 'Please type the reference from your ticket.', next: 'r2' } },
            { id: 'r2', type: 'question', data: { text: 'And the email used for the booking?', variable: 'email', validation: 'email', retries: 2, errorText: 'Please enter a valid email address.', next: 'r3', onFail: 'r4' } },
            { id: 'r3', type: 'handoff', data: { message: 'Thanks! I have opened a refund request for {{booking_ref}}. We will email {{email}} within 24 hours.', target: 'ticket' } },
            { id: 'r4', type: 'end', data: { message: 'No problem — type "menu" whenever you want to start again.' } },
          ]) },
        ],
      };

    case 'support':
      return {
        ...base,
        settings: { ...base.settings, welcomeFlowId: 'triage', businessHours: { ...base.settings.businessHours, enabled: false } },
        variables: [{ key: 'category', type: 'text' }, { key: 'details', type: 'text' }, { key: 'priority', type: 'text', default: 'normal' }],
        triggers: [{ id: 't_issue', type: 'phrases', values: ['not working', 'problem', 'error', 'issue'], flowId: 'triage', priority: 10, enabled: true }],
        flows: [{ id: 'triage', name: 'Triage', startNodeId: 's1', nodes: column([
          { id: 's1', type: 'buttons', data: { text: 'What is the problem about?', saveAs: 'category', buttons: [
            { id: 'c1', label: 'Payments', next: 's2' }, { id: 'c2', label: 'Account', next: 's2' }, { id: 'c3', label: 'Other', next: 's2' }] } },
          { id: 's2', type: 'question', data: { text: 'Please describe what happened.', variable: 'details', validation: 'text', retries: 1, errorText: 'A short description helps us help you.', next: 's3' } },
          { id: 's3', type: 'condition', data: { rules: [{ id: 'r1', variable: 'category', op: 'eq', value: 'Payments', next: 's4' }], elseNext: 's5' } },
          { id: 's4', type: 'set', data: { assignments: [{ variable: 'priority', value: 'high' }], next: 's5' } },
          { id: 's5', type: 'handoff', data: { message: 'Thanks — I have opened a {{priority}} priority ticket about {{category}}. Our team will reply here.', target: 'ticket' } },
        ]) }],
      };
  }
};
