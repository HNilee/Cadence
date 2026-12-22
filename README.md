# Cadence

Open-source, self-hosted, zero-database agentic calendar powered by **Next.js (App Router)**, **Google Calendar API**, and **n8n**.

Google Calendar acts as the single source of truth (SSOT). Cadence stores no calendar data and no user passwords in a local database. Authentication uses a stateless `jose` (JWE `A256GCM`) encrypted HTTP-only cookie containing only the minimal Google OAuth tokens.

## Features (v1.0)

- **Stateless Google OAuth 2.0**: Minimal `calendar.events` and `drive.file` scopes (`primary` calendar + personal Google Sheets ledger), automatic server-side access token refresh with in-flight deduplication, and clean reconnection handling when tokens expire or are revoked (including Google OAuth Testing Mode's 7-day limit).
- **Collapsible Sidebar Navigation**: Separates **Calendar** (`/`), **Money Tracker** (`/money`), **AI Assistant** (`/conversations`), and **History** (`/history`) on desktop via a collapsible translucent sidebar and on mobile via a fixed bottom tab bar.
- **AI Assistant Conversations (`/conversations`)**: Gemini-style persistent conversation list backed by a `Conversations` tab inside `Cadence Money Ledger`. Every quick Command Bar (`Ctrl+K`) request creates a new conversation automatically; continuing inside `/conversations` keeps the full multi-turn thread context and supports inline HITL confirmation cards.
- **Manual Calendar UI**: Month, Week, and Day views with all-day events, recurring event instance/series edit and delete, drag-and-drop rescheduling, current-time indicator, optimistic updates, and window-focus revalidation via TanStack Query.
- **Money Tracker (Google Sheets SSOT + AI Agent)**: Tracks daily income and expenses continuously in a personal `Cadence Money Ledger` spreadsheet in your Google Drive (zero local database), with manual entry, an AI Command Bar (`Ctrl+K` / `n8n-workflows/agent-money.json` with HITL safety), a daily money activity line chart (`7D`, `14D`, `30D`, `Month`, `All`), category breakdown, searchable ledger, CSV export, and direct Google Sheets link.
- **Unified Change History (`/history`)**: Permanent audit log stored in a `History` tab inside `Cadence Money Ledger`, capturing `ADD`, `UPDATE`, and `DELETE` actions from both manual edits and AI agents across Calendar and Money Tracker. Supports **See all** and **By category** views, domain tabs, action/source/date filters, search, and CSV export.
- **Bilingual & Themeable**: Lightweight ID / EN switcher and full Light / Dark mode.
- **Agentic Command Bar (`Ctrl+K` / `Cmd+K`)**: Proxies natural-language commands through Next.js (`/api/agent`) to your self-hosted **n8n** workflow (powered by Google Gemini / Google AI Studio).
- **Stateless Human-in-the-Loop (HITL)**: Destructive (`DELETE`), bulk, or ambiguous commands pause with interactive confirmation cards. Clicking Confirm executes the selected actions deterministically via `/api/agent/execute` against Google Calendar API without re-invoking the LLM.
- **24/7 Background Smart Reminders**: Ready-to-import `cron-reminder.json` for n8n (runs great on Proxmox) with hybrid `reminders.overrides` support (15 to 30 min fallback), Workflow Static Data deduplication, and Telegram Bot delivery.

## Quick Start (Local)

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy environment template and fill in values:
   ```bash
   cp .env.example .env.local
   ```
   Generate `SESSION_SECRET`:
   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
   ```
3. Run development server:
   ```bash
   npm run dev
   ```
4. Open `http://localhost:3000` and click **Connect Google Calendar**.

## Google Cloud OAuth Setup (Testing Mode)

1. Create a project in [Google Cloud Console](https://console.cloud.google.com/).
2. Enable **Google Calendar API**, **Google Drive API**, **Google Sheets API**, and **Gmail API** (for automatic BCA / bank transaction email sync).
3. Configure **OAuth consent screen** (Google Auth Platform) as External (Testing mode) and add your Google email under **Audience → Test users**.
4. Under **Data Access**, add scopes:
   - `https://www.googleapis.com/auth/calendar.events`
   - `https://www.googleapis.com/auth/drive.file`
   - `https://www.googleapis.com/auth/gmail.readonly`
5. Create an **OAuth Client ID** (Web application) and add Authorized redirect URI:
   - Local: `http://localhost:3000/api/auth/callback`
   - Production: `https://your-domain/api/auth/callback`
6. Note: Google expires refresh tokens after **7 days** while the OAuth app is in Testing Mode. Cadence clears the session cookie cleanly and prompts you to reconnect when this happens.

## n8n Setup (Proxmox 24/7)

Two ready-to-import workflow templates live in [`n8n-workflows/`](./n8n-workflows):

### 1. `agent-calendar.json` (AI Command Bar)
- Set environment variable `N8N_WEBHOOK_SECRET` in your n8n container/instance (must match Cadence's `.env`).
- Import `n8n-workflows/agent-calendar.json`.
- Attach your **Google AI Studio API Key** credential to the **Google Gemini Chat Model** node.
- Activate the workflow and set `N8N_WEBHOOK_URL` in Cadence (for example `https://n8n.yourdomain.com/webhook/cadence-agent` or a private Tailscale/LAN URL).

> Note on privacy: `saveDataSuccessExecution` and `saveDataErrorExecution` are set to `none` in `agent-calendar.json` so forwarded OAuth bearer tokens are not retained in n8n execution history.

### 2. `cron-reminder.json` (Telegram Reminders)
- Set `TELEGRAM_CHAT_ID` in your n8n environment.
- Import `n8n-workflows/cron-reminder.json`.
- Connect your owner **Google Calendar OAuth2** credential to **Get Upcoming Events**.
- Connect your **Telegram Bot** credential to **Send Telegram Reminder**.
- Activate the workflow (Workflow Static Data only persists on activated production workflows).
- Reminder logic:
  - Events with custom `reminders.overrides` created in Cadence trigger around each configured minute mark.
  - Events with `reminders.useDefault: true` trigger in the 15 to 30 minute window before start.
  - Events with explicit `No reminder` (`overrides: []`) are skipped.
  - Deduplication key is `event.id + start.dateTime + reminderMinutes`, so rescheduling an event re-arms the reminder.

## Deployment

### Vercel
Deploy the repository as a standard Next.js project and configure the variables from `.env.example` in Project Settings.

### Docker / Proxmox (Standalone)
```bash
docker build -t cadence:latest .
docker run -d --name cadence -p 3000:3000 --env-file .env cadence:latest
```
If hosting over plain HTTP on a private Proxmox LAN, set `COOKIE_SECURE=false` and `APP_URL=http://<proxmox-ip>:3000`. Health check endpoint: `GET /api/health`.

## Scope Limitations (v1.0)

- Single `primary` Google Calendar per session.
- No multi-account switching within one browser session.
- No persistent AI chat history stored on the server.
- No attendees/Google Meet auto-generation or non-Google calendar providers.
