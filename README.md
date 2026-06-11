# AI-Powered Voice-Based Appointment Booking System

A web application that enables users to book appointments using voice commands, integrated with Google Calendar for seamless scheduling.

> **For AI agents / deeper context:** See [CONTEXT.md](./CONTEXT.md) for architecture, API contracts, env vars, and troubleshooting.

## Core Features
- Voice-based appointment booking
- Google Calendar integration
- Email notifications
- Real-time scheduling
- Modern UI with React & Tailwind CSS

## Basic Functionalities
- **Voice Commands**: Book, view, and manage appointments using voice
- **Appointment Management**: Create, view, modify, and cancel appointments
- **Calendar Sync**: Automatic synchronization with Google Calendar
- **Notifications**: Email alerts for confirmations and reminders
- **User Dashboard**: Quick access to appointments and calendar view

## Prerequisites
- Node.js (v16+)
- npm (v7+)
- Google Cloud Platform account
- VAPI AI API key

## Quick Setup

### Backend
```bash
cd backend
npm install
# Create .env file with required credentials (see below)
npm run dev
```

### Frontend
```bash
cd frontend
npm install
# Create .env file with API keys
npm run dev
```

## Environment Variables

### Backend (`backend/.env`)
```
PORT=5000
VAPI_API_KEY=your_vapi_private_api_key
GOOGLE_CLIENT_ID=your_google_client_id
GOOGLE_CLIENT_SECRET=your_google_client_secret
GOOGLE_REDIRECT_URI=http://localhost:5000/auth/google/callback
GOOGLE_ACCESS_TOKEN=          # optional — set after OAuth (see below)
GOOGLE_REFRESH_TOKEN=         # optional — set after OAuth
EMAIL_USER=your_email@gmail.com
EMAIL_APP_PASSWORD=your_gmail_app_password
```

### Frontend (`frontend/.env`)
```
VITE_API_URL=http://localhost:5000
VITE_VAPI_API_KEY=your_vapi_public_api_key
VITE_ASSISTANT_ID=your_vapi_assistant_id
```

---

## Where to Get Google Credentials

### Gmail App Password (for `EMAIL_APP_PASSWORD`)

Used by Nodemailer to send confirmation emails. **Not** your regular Gmail password.

1. Go to [Google Account → Security](https://myaccount.google.com/security)
2. Turn on **2-Step Verification** (required)
3. Open **App passwords** (search "App passwords" in account settings, or go to [myaccount.google.com/apppasswords](https://myaccount.google.com/apppasswords))
4. Create a new app password → choose **Mail** → copy the 16-character password
5. Paste it as `EMAIL_APP_PASSWORD` in `backend/.env` (spaces optional)

Set `EMAIL_USER` to the same Gmail address.

### Google Calendar OAuth Client ID (for `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`)

Used to create calendar events on behalf of the signed-in Google account.

1. Go to [Google Cloud Console](https://console.cloud.google.com/)
2. Create or select a project
3. **APIs & Services → Library** → enable **Google Calendar API**
4. **APIs & Services → Credentials → Create Credentials → OAuth client ID**
5. Configure the **OAuth consent screen** first if prompted (External, add your email as test user)
6. Application type: **Web application**
7. Add **Authorized redirect URI:** `http://localhost:5000/auth/google/callback`
8. Copy **Client ID** → `GOOGLE_CLIENT_ID` and **Client secret** → `GOOGLE_CLIENT_SECRET`

**Authorize Calendar access (one-time):**
1. Start the backend, then open `http://localhost:5000/auth/google`
2. Follow the returned auth URL, sign in, and approve access
3. After success, add the tokens to `backend/.env` as `GOOGLE_ACCESS_TOKEN` and `GOOGLE_REFRESH_TOKEN` so they persist across restarts

Check auth status: `GET http://localhost:5000/auth/status`

---

## Running the App
1. Start backend: `npm run dev` (port 5000)
2. Start frontend: `npm run dev` (port 5173)
3. Open `http://localhost:5173` in browser
4. Allow microphone access
5. Start booking appointments with voice commands

## Tech Stack
- **Frontend**: React, Vite, Tailwind CSS, VAPI AI SDK
- **Backend**: Node.js, Express, Google Calendar API, Nodemailer

## License
ISC License
