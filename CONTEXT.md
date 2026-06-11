# Project Context — AI-Powered Voice-Based Appointment Booking

> **Purpose of this file:** Give any LLM or developer (Claude Code, OpenCode, Cursor, etc.) enough context to understand, debug, and extend this repo without re-exploring from scratch.

---

## What This Project Does

Users book appointments by talking to a **VAPI AI voice assistant** in the browser. After a call ends:

1. VAPI extracts **structured data** (name, email, date, time, purpose) from the conversation.
2. The **frontend** sends that analysis to the **backend**.
3. The **backend** parses dates/times (IST timezone), creates a **Google Calendar** event, and optionally sends a **Gmail confirmation email**.

---

## Repository Layout

```
/
├── backend/
│   ├── server.js          # Single Express server — all API logic lives here
│   ├── package.json
│   └── .env               # Secrets (gitignored) — see Environment Variables
├── frontend/
│   ├── src/
│   │   ├── App.jsx        # Main UI, VAPI event handlers, backend API calls
│   │   ├── ai.js          # VAPI SDK wrapper (start/stop assistant)
│   │   └── call/          # Mic button, volume, active-call UI components
│   ├── package.json
│   └── .env               # Vite env vars (gitignored)
├── README.md              # Quick setup for humans
└── CONTEXT.md             # This file — deep context for AI agents
```

There is **no database**. Appointments are stored in an **in-memory array** (`appointments` in `server.js`) and are lost on server restart.

---

## Architecture & Data Flow

```mermaid
sequenceDiagram
    participant User
    participant Frontend as Frontend (React + VAPI SDK)
    participant VAPI as VAPI Cloud API
    participant Backend as Backend (Express)
    participant GCal as Google Calendar API
    participant Gmail as Gmail SMTP

    User->>Frontend: Click mic, speak appointment details
    Frontend->>VAPI: vapi.start(assistantId)
    VAPI-->>Frontend: call-start, messages, end-of-call-report
    Frontend->>Backend: POST /call-details { analysis }
    Backend->>Backend: Parse date/time, normalize structuredData
    Backend->>GCal: calendar.events.insert (OAuth2)
    GCal-->>Backend: event id + htmlLink
    Backend->>Gmail: nodemailer.sendMail (optional)
    Backend-->>Frontend: { analysis with appointment status }
    Frontend-->>User: Show booking result table
```

### Fallback polling path

If the `end-of-call-report` WebSocket message is missed, `App.jsx` polls:

`GET /call-details?call_id=<id>` — requires `VAPI_PRIVATE_API_KEY` on the backend.

---

## Tech Stack

| Layer    | Technologies |
|----------|--------------|
| Frontend | React 19, Vite 6, Tailwind CSS 4, `@vapi-ai/web` |
| Backend  | Node.js, Express, `googleapis`, `nodemailer`, `axios` |
| External | VAPI AI, Google Calendar API, Gmail SMTP |

**Default ports:** Backend `5000`, Frontend `5173`

---

## Environment Variables

### Backend (`backend/.env`)

| Variable | Required | Used in | Notes |
|----------|----------|---------|-------|
| `PORT` | No | `server.js` | Default `5000` |
| `VAPI_API_KEY` or `VAPI_PRIVATE_API_KEY` | Yes (for GET routes) | `VAPIService` | Private key from [VAPI Dashboard](https://dashboard.vapi.ai). Public key works for frontend only. |
| `GOOGLE_CLIENT_ID` | Yes | OAuth2 client | From Google Cloud Console → Credentials |
| `GOOGLE_CLIENT_SECRET` | Yes | OAuth2 client | Same OAuth client |
| `GOOGLE_REDIRECT_URI` | Yes | OAuth2 client | Must be `http://localhost:5000/auth/google/callback` for local dev |
| `GOOGLE_ACCESS_TOKEN` | After OAuth | Calendar API | Set automatically after visiting `/auth/google` callback; also set in `.env` for persistence across restarts |
| `GOOGLE_REFRESH_TOKEN` | After OAuth | Calendar API | Same as above |
| `EMAIL_USER` | For email | Nodemailer | Gmail address |
| `EMAIL_APP_PASSWORD` | For email | Nodemailer | **Not** your Gmail password — see README |

> **Important:** The code uses `EMAIL_APP_PASSWORD`, not `EMAIL_PASS`.

### Frontend (`frontend/.env`)

| Variable | Required | Used in | Notes |
|----------|----------|---------|-------|
| `VITE_API_URL` | Yes | `App.jsx` | e.g. `http://localhost:5000` |
| `VITE_VAPI_API_KEY` | Yes | `ai.js` | VAPI **public** API key |
| `VITE_ASSISTANT_ID` | Yes | `ai.js` | VAPI assistant UUID from dashboard |

---

## Backend API Endpoints

| Method | Path | Purpose |
|--------|------|---------|
| `POST` | `/call-details` | Primary path — receives `analysis` from browser after call ends |
| `GET` | `/call-details?call_id=<id>` | Fetch single call from VAPI API + process appointment |
| `GET` | `/call-details` | List all VAPI calls (optional `assistant_id` filter) |
| `GET` | `/auth/google` | Returns `{ url }` to start Google OAuth |
| `GET` | `/auth/google/callback` | OAuth redirect — stores tokens in process env |
| `GET` | `/auth/status` | Returns `{ isAuthenticated }` for Calendar tokens |

---

## VAPI Structured Data Contract

The VAPI assistant must output structured fields the backend expects:

| Field | Maps to | Example |
|-------|---------|---------|
| `name` | Attendee name | `"John Doe"` |
| `email` | Attendee + calendar invite | `"john@example.com"` |
| `date` | Appointment date | `"tomorrow"`, `"22 june"`, `"2026-06-15"` |
| `time` | Appointment time | `"2PM"`, `"14:30"` |
| `purpose` | Event description | `"Dental checkup"` |

`normalizeStructuredData()` in `server.js` also accepts VAPI's UUID-keyed format: `{ "<uuid>": { name, result } }`.

Date/time parsing uses **Asia/Kolkata (IST)** timezone via `DateTimeService`.

---

## Key Backend Modules (all in `server.js`)

- **`DateTimeService`** — Parses relative dates (`today`, `tomorrow`, weekdays, `22 june`) and times (`2PM`, `14:30`).
- **`CalendarService`** — Creates 1-hour Google Calendar events with email reminders.
- **`EmailService`** — Sends HTML confirmation via Gmail SMTP.
- **`VAPIService`** — Fetches call details from `https://api.vapi.ai/call/{id}` with retry on 429.
- **`processAppointmentAnalysis()`** — Core pipeline: normalize → parse → calendar → email → return enriched analysis.

---

## Key Frontend Logic (`App.jsx`)

- Listens to VAPI events: `call-start`, `call-end`, `message`, `speech-start/end`, `volume-level`, `error`.
- On `end-of-call-report` message → `POST /call-details`.
- On `call-end` without report → polls `GET /call-details?call_id=...` up to 15 times (3s interval).
- Displays structured data + booking status + Google Calendar link + OAuth link on 401.

---

## Google Calendar OAuth Flow

1. Ensure `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` are in `backend/.env`.
2. Enable **Google Calendar API** in Google Cloud Console.
3. Create an **OAuth 2.0 Web client** with redirect URI `http://localhost:5000/auth/google/callback`.
4. Visit `http://localhost:5000/auth/google` → open returned URL → sign in → callback stores tokens.
5. Copy `GOOGLE_ACCESS_TOKEN` and `GOOGLE_REFRESH_TOKEN` into `backend/.env` so tokens survive server restarts.

Without valid OAuth tokens, calendar creation fails with `401` and the frontend shows an **Authorize Google Calendar** link.

---

## Common Issues & Debugging

| Symptom | Likely cause | Fix |
|---------|--------------|-----|
| No data after call | VAPI structured data not enabled on assistant | Enable Structured Data in VAPI dashboard; check browser console for `end-of-call-report` |
| `401` on GET `/call-details` | Wrong or missing `VAPI_PRIVATE_API_KEY` | Use private key in `backend/.env` |
| Calendar booking fails | Missing Google OAuth tokens | Complete `/auth/google` flow; add tokens to `.env` |
| Email not sent | Wrong `EMAIL_APP_PASSWORD` or 2FA not enabled | Regenerate app password; appointment still books if calendar works |
| Empty structured fields | User didn't provide all details in call | VAPI must collect name, email, date, time |
| Backend unreachable | Wrong `VITE_API_URL` or backend not running | Start backend on port 5000, verify CORS (enabled globally) |
| Date parse failure | Unrecognized date/time string | Check `DateTimeService` supported formats in `server.js` |

**Logs:** Backend uses colored structured logging (`logger.info/warn/error/success`). Frontend uses styled `console.log` with `[App]` and `[VAPI]` prefixes.

---

## How to Run Locally

```bash
# Terminal 1 — Backend
cd backend && npm install && npm run dev

# Terminal 2 — Frontend
cd frontend && npm install && npm run dev
```

Open `http://localhost:5173`, allow microphone access, start a call.

---

## Extension Guidelines for AI Agents

1. **Backend changes** go in `backend/server.js` unless the project is refactored.
2. **Frontend API calls** are only in `App.jsx` — search for `VITE_API_URL`.
3. **Do not commit** `.env` files — they contain secrets.
4. **Timezone** is hardcoded to IST — change in `DateTimeService` and Calendar event `timeZone` if needed.
5. **In-memory storage** means no persistence — add a DB only if explicitly requested.
6. When fixing "no data" issues, trace: VAPI report → POST body → `processAppointmentAnalysis` → response shape → `App.jsx` `applyCallResult`.

---

## Related Docs

- Human setup: [README.md](./README.md)
- VAPI docs: https://docs.vapi.ai
- Google Calendar API: https://developers.google.com/calendar
