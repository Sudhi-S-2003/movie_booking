# Nexus Platform

A multi-service SaaS platform with resellers and usage billing. It started as a movie seat-booking app (the repository
keeps its old name) and grew into a platform where every feature is a service in one catalog: accounts switch services
on, pay for what they use from a wallet or on a monthly invoice, and can resell services to their own customers under
their own portal.

**Live:** [moviebooking-v1.netlify.app](https://moviebooking-v1.netlify.app) (React client) ·
[API](https://movie-booking-7ykz.onrender.com/health) (free Render plan, so the first request after a quiet spell can
take a minute). The contact chat on [my portfolio](https://sudhis.netlify.app/contact) runs on this platform's guest
chat API.

## What's in it

| Area | What it does |
| :--- | :--- |
| **Accounts and resellers** | Super admin → admins → resellers (and sub-resellers) → customers. Each reseller gets a portal at `/<code>`, sets its own prices on top of the platform's, and only ever sees its own subtree. Protected accounts can't be changed even by admins: the rule is enforced in the service layer and again in the data layer. |
| **Billing** | Prepaid wallets and postpaid monthly invoices. Every charge records the price at each level of the reseller chain, the balance before and after, and where it came from (app, guest link, API, bot). Invoices carry GST (CGST/SGST or IGST), numbered by financial year. An hourly job raises invoices, auto-pays from the wallet, sends reminders and freezes overdue accounts. |
| **Chat** | 1:1, group and guest-link conversations over Socket.io, with read receipts, reactions, forwarding, long messages sent in chunks, and a REST API with signed guest links so other sites can embed a chat. Priced per unit, with tiers for group size. |
| **Chatbots** | A builder for flow-based bots, bots bound to conversations, and hand-off between a bot and a person in both directions. |
| **Sign-in** | Passwords, passkeys (WebAuthn), TOTP two-factor, OAuth for third-party apps, sessions you can revoke, captcha and rate limits on sensitive routes. |
| **Developer tools** | API keys with HMAC request signing, outbound webhooks, CodeShare (a Git-like multi-file code share with commits and line diffs) and link sharing. |
| **Movie booking** | The original app: theatres, screens, showtimes, live seat locking, bookings, a box office desk, reviews and watchlists. |
| **Support desk** | Tickets with priority, status and category filters, staff assignment and threaded replies. |

## How it fits together

```mermaid
flowchart LR
  client["React 19 client<br/>(platform + reseller portals)"] -->|REST + JWT| api["Express 5 API<br/>(TypeScript)"]
  client <-->|Socket.io| api
  ext["Other sites<br/>(API key + HMAC)"] -->|guest chat API| api
  api --- mongo[("MongoDB 7<br/>replica set")]
  api --- redis[("Redis")]
  redis --> worker["BullMQ worker<br/>(webhooks, billing job, cleanup)"]
  worker --- mongo
```

A few decisions worth reading the code for:

- **Money is stored as integer micros** (₹1 = 1,000,000), so per-message prices like ₹0.00756 add up without rounding
  drift. Each request's units are multiples of 0.125.
- **A prepaid charge can't overdraw.** The debit is a single atomic update guarded by the balance (`$gte`), inside the
  same MongoDB transaction that credits each reseller's markup. Postpaid charges accrue against an atomic credit-limit
  guard instead.
- **Invoice numbers have no gaps.** The financial-year counter is incremented inside the transaction that closes the
  billing cycle, so a failed close never burns a number.
- **A group's price tier is locked for the month** at its first message, so adding members mid-month doesn't change the
  price of messages already sent.
- **The server listens before it's ready.** On a cold start it opens the port at once and answers `503 STARTING` with
  `Retry-After` until the database is prepared, so the host's port check never times out during a long migration.

The full design, with the role model, billing rules and data model, is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Stack

**API** · Node 24, Express 5, TypeScript (strict), Zod, Mongoose 9, Socket.io, BullMQ<br>
**Data** · MongoDB 7 (replica set, for transactions), Redis 7<br>
**Client** · React 19, Vite, React Router 7, TanStack Query, Zustand, Tailwind CSS 4<br>
**Running it** · Docker, Render (API), Netlify (client)

## Run it locally

You need Docker and Node 24.

```bash
docker compose up -d mongo redis            # MongoDB replica set and Redis

cd server
cp .env.example .env                        # set JWT_SECRET, SUPER_ADMIN_EMAIL and the seed password
npm install
npm run seed                                # demo data: resellers, customers, movies, chats, bills
npm run dev                                 # API on http://localhost:5000

cd ../client
cp .env.example .env
npm install
npm run dev                                 # client on http://localhost:5173
```

## Tests

`cd server && npm test` runs 61 integration tests with Node's built-in test runner against a real MongoDB replica set
(set `TEST_MONGO_URL`). They cover the money paths end to end: prepaid and postpaid charges through a reseller chain,
invoices and GST, freezes, guest limits and chat pricing, plus the chat and socket flows.

## Docs

| Topic | File |
| :--- | :--- |
| Architecture, roles, billing | [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) |
| Chat: REST API, realtime, webhooks, data model | [docs/chat/](docs/chat/README.md) |
| Chatbots: builder, runtime, hand-off | [docs/chatbot/](docs/chatbot/README.md) |
| CodeShare API | [docs/codeshare/](docs/codeshare/README.md) |
| Passkeys | [docs/passkey_readme.md](docs/passkey_readme.md) |
| Embedding a signed chat | [docs/examples/signed-chat-iframe.html](docs/examples/signed-chat-iframe.html) |

## Status

A personal project, built and deployed on free plans. There are no paying customers. The live API resets its demo
data when a new reset ID is deployed.
