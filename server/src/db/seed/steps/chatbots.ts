import { User } from '../../../models/user.model.js';
import { Bot, BotBinding, BotSession, BotUnmatched, BotVersion } from '../../../modules/chatbot/models/bot.model.js';
import { buildTemplate } from '../../../modules/chatbot/bot.templates.js';
import { assertChannelsFree } from '../../../modules/chatbot/bot.service.js';
import { hasErrors, validateDefinition } from '../../../modules/chatbot/engine/validate.js';
import { log } from '../helpers.js';
import { CHATBOT_SEEDS } from '../data/chatbots.data.js';

/** Published demo bots (chatbot v2). Owners missing from the seed, or channel clashes with another live bot, are skipped. */
export const seedChatbots = async () => {
  log('🤖', 'Seeding demo chatbots...');
  let created = 0;
  for (const seed of CHATBOT_SEEDS) {
    const owner = await User.findOne({ email: seed.ownerEmail }).select('_id');
    if (!owner) {
      log('⚠️', `Skipping chatbot "${seed.name}": ${seed.ownerEmail} not found`);
      continue;
    }
    const old = await Bot.find({ ownerId: owner._id, name: seed.name }).select('_id');
    for (const b of old) {
      await Promise.all([
        BotVersion.deleteMany({ botId: b._id }),
        BotSession.deleteMany({ botId: b._id }),
        BotBinding.deleteMany({ botId: b._id }),
        BotUnmatched.deleteMany({ botId: b._id }),
        b.deleteOne(),
      ]);
    }

    const definition = buildTemplate(seed.template);
    const issues = validateDefinition(definition);
    if (hasErrors(issues)) throw new Error(`Seed bot "${seed.name}" is invalid: ${issues.filter((i) => i.level === 'error').map((i) => i.message).join('; ')}`);

    const bot = new Bot({
      ownerId: owner._id,
      name: seed.name,
      description: seed.description,
      channels: seed.channels,
      draft: definition,
      status: 'live',
      liveVersion: 1,
    });
    try {
      await assertChannelsFree(bot, bot.channels);
    } catch (err) {
      log('⚠️', `Skipping chatbot "${seed.name}": ${(err as Error).message}`);
      continue;
    }
    await bot.save();
    await BotVersion.create({ botId: bot._id, version: 1, definition, note: 'Demo seed', publishedBy: owner._id });
    created += 1;
  }
  log('✅', `${created} demo chatbots seeded (published).`);
};
