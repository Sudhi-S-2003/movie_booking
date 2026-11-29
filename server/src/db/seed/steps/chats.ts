import mongoose from 'mongoose';
import { User } from '../../../models/user.model.js';
import { ChatMessage, ChatReadCursor, Conversation, ConversationParticipant } from '../../../modules/chat/models/chat.model.js';
import { createDirectConversation, createGroupConversation } from '../../../modules/chat/services/conversationCreator.service.js';
import { log } from '../helpers.js';

type Line = [sender: string, text: string, minutesAgo: number];

/**
 * Write demo messages without going through the send path (which bills the
 * sender and emits sockets). Keeps the conversation preview and the readers'
 * cursors consistent so unread counts and read ticks look real.
 */
const writeMessages = async (conversationId: mongoose.Types.ObjectId, lines: Line[], byUsername: Map<string, { _id: mongoose.Types.ObjectId; name: string }>) => {
  const docs = lines.map(([sender, text, minutesAgo]) => {
    const u = byUsername.get(sender)!;
    const at = new Date(Date.now() - minutesAgo * 60_000);
    return { conversationId, senderId: u._id, senderName: u.name, contentType: 'text', text, createdAt: at, updatedAt: at };
  });
  type Inserted = { _id: mongoose.Types.ObjectId; createdAt: Date; text: string; senderName: string };
  // Explicit createdAt values are kept, so messages appear spread over time.
  const inserted = (await ChatMessage.insertMany(docs)) as unknown as Inserted[];
  const last = inserted[inserted.length - 1]!;
  await Conversation.updateOne({ _id: conversationId }, {
    $set: { lastMessageId: last._id, lastMessageAt: last.createdAt, lastMessageText: last.text.slice(0, 120), lastMessageSender: last.senderName },
    $inc: { messageCount: inserted.length },
  });
  return inserted;
};

/** Mark `username` as having read up to message index `upTo` (inclusive). */
const readUpTo = async (conversationId: mongoose.Types.ObjectId, userId: mongoose.Types.ObjectId, msg: { _id: mongoose.Types.ObjectId; createdAt: Date }) => {
  await ChatReadCursor.updateOne(
    { conversationId, userId },
    { $set: { lastReadMessageId: msg._id, lastReadAt: msg.createdAt } },
    { upsert: true },
  );
};

/**
 * Demo conversations that exercise the chat features:
 *  - a direct chat (read receipts: one side has read everything)
 *  - a group with owner / admin / member roles and some unread messages
 *  - an announcement group where only admins can post
 */
export const seedChats = async () => {
  log('💬', 'Seeding demo chats...');
  const wanted = ['grand_owner', 'john_movie_fan', 'jane_critic', 'mike_cpt', 'priya_cinephile', 'admin_elite'];
  const users = await User.find({ username: { $in: wanted } }).select('_id name username').lean();
  const by = new Map(users.map((u) => [u.username, { _id: u._id as mongoose.Types.ObjectId, name: u.name }]));
  if (wanted.some((w) => !by.has(w))) { log('⚠️', 'Skipping chats: demo users missing'); return; }
  const id = (u: string) => by.get(u)!._id;

  // Direct chat: John ↔ Jane.
  const direct = await createDirectConversation({ userA: id('john_movie_fan'), userB: id('jane_critic'), createdBy: id('john_movie_fan') });
  const dm = await writeMessages(direct.conversation._id as mongoose.Types.ObjectId, [
    ['john_movie_fan', 'Hey! Are you going to the Friday night show?', 90],
    ['jane_critic', 'Yes 🎬 I booked two recliners already', 85],
    ['john_movie_fan', 'Nice, save me the seat next to you 😄', 80],
    ['jane_critic', 'Done. Row K, seats 8 and 9', 78],
  ], by);
  await readUpTo(direct.conversation._id as mongoose.Types.ObjectId, id('john_movie_fan'), dm[dm.length - 1]!);
  await readUpTo(direct.conversation._id as mongoose.Types.ObjectId, id('jane_critic'), dm[2]!);

  // Group with roles.
  const group = await createGroupConversation({
    title: 'Weekend movie club', publicName: 'weekend-movie-club',
    participantIds: [id('john_movie_fan'), id('jane_critic'), id('mike_cpt'), id('priya_cinephile')],
    createdBy: id('john_movie_fan'),
  });
  if (group.ok) {
    const gid = group.conversation._id as mongoose.Types.ObjectId;
    await ConversationParticipant.updateOne({ conversationId: gid, userId: id('jane_critic') }, { $set: { role: 'admin', roleRank: 1 } });
    const gm = await writeMessages(gid, [
      ['john_movie_fan', 'Welcome to the club! Vote for this weekend’s movie 👇', 300],
      ['priya_cinephile', 'Kantara please 🙏', 290],
      ['mike_cpt', 'Laapataa Ladies — heard great things', 285],
      ['jane_critic', 'Let’s do Kantara on Saturday, Laapataa next week', 280],
      ['john_movie_fan', 'Booking now. Reply here if you want a seat', 20],
      ['priya_cinephile', 'Count me in!', 5],
    ], by);
    await readUpTo(gid, id('john_movie_fan'), gm[gm.length - 1]!);
    await readUpTo(gid, id('jane_critic'), gm[3]!);
    await readUpTo(gid, id('mike_cpt'), gm[3]!);
    await readUpTo(gid, id('priya_cinephile'), gm[gm.length - 1]!);
  }

  // Announcement group: only admins post.
  const news = await createGroupConversation({
    title: 'Grand Cinemas announcements', publicName: 'grand-cinemas-news',
    participantIds: [id('grand_owner'), id('john_movie_fan'), id('jane_critic'), id('mike_cpt')],
    createdBy: id('grand_owner'),
    settings: { onlyAdminsCanPost: true },
  });
  if (news.ok) {
    await writeMessages(news.conversation._id as mongoose.Types.ObjectId, [
      ['grand_owner', 'New IMAX screen opens this Friday 🎉', 1440],
      ['grand_owner', 'Members get 10% off weekday shows this month', 60],
    ], by);
  }

  log('✅', 'Chats seeded: 1 direct, 2 groups (roles + announcement)');
};
