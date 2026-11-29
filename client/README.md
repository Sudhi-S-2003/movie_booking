# Nexus Platform client

The React client for the platform described in the [root README](../README.md): the platform console, reseller
portals (`/<code>/*`), chat, billing, the movie booking screens and the developer tools.

React 19, TypeScript, Vite, React Router 7, TanStack Query, Zustand and Tailwind CSS 4. Realtime features use
Socket.io.

## Run it

Start the API first (see the root README), then:

```bash
cp .env.example .env
npm install
npm run dev        # http://localhost:5173
```

| Variable | What it is |
| :--- | :--- |
| `VITE_BASE_URL` | The API's address, for example `http://localhost:5000` |
| `VITE_APP_NAME` | The brand shown in the UI (resellers can white-label it) |
| `VITE_APP_ENV` | `development` or `production` |
| `VITE_SUPPORT_EMAIL` | Shown on help and error pages |

## Scripts

| Script | What it does |
| :--- | :--- |
| `npm run dev` | Vite dev server with hot reload |
| `npm run build` | Type-check (`tsc -b`) and build to `dist/` |
| `npm run preview` | Serve the production build |

## Where things are

```
src/
  features/      one folder per area: auth, billing, chat, chatbot, movies, support, platform, tenancy …
  services/api/  typed API clients, one per backend module
  store/         Zustand stores
  hooks/         shared hooks
  components/    shared UI
```

The chatbot builder's screens are explained in [CHATBOT_README.md](CHATBOT_README.md). API and realtime contracts are
in [docs/](../docs/).
