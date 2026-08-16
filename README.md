# Voice Booking Demo

A caller dials a real phone number, has a live voice conversation with a Claude-powered AI
receptionist, and their booking details (name, phone, subject, preferred time) appear live
on a screen as the AI captures them — via Twilio ConversationRelay + the Claude API.

## How it works

```
Caller
  │  dials your Twilio number
  ▼
Twilio Voice  ──POST /voice──▶  Node server returns TwiML:
  │                              <Connect><ConversationRelay url="wss://.../relay"/></Connect>
  ▼
Twilio ConversationRelay  ◀──WebSocket──▶  /relay  (this server)
  │  (speech-to-text / text-to-speech)         │  talks to Claude, calls record_booking
  ▼                                             ▼
Caller hears the AI speak              bookingStore broadcasts over /display-ws
                                                 │
                                                 ▼
                                        /display page (open in a browser, share your screen)
```

Twilio Functions can't be used for the `/relay` leg — it needs a long-lived WebSocket
connection, and Functions are stateless HTTP only. This is a normal Node server instead.

## 1. Install & configure

```bash
npm install
cp .env.example .env
```

Edit `.env`:
- `ANTHROPIC_API_KEY` — from [console.anthropic.com](https://console.anthropic.com)
- `BUSINESS_NAME` / `BUSINESS_SUBJECTS` — what the AI says on the call. **Edit these before your demo.**
- Leave `PORT` alone if deploying to Render (it sets this itself).

## 2. Deploy to Render

1. Push this folder to a GitHub repo.
2. In Render: **New → Web Service** → connect the repo.
   - Build command: `npm install`
   - Start command: `npm start`
3. Add the environment variables from `.env` (except `PORT`) in Render's dashboard under **Environment**.
4. Deploy. Note the public URL Render gives you, e.g. `https://voice-booking-demo.onrender.com`.

(Fly.io works the same way — just make sure whatever host you use terminates TLS, since
ConversationRelay requires `wss://`.)

## 3. Point your Twilio number at it

In the [Twilio Console](https://console.twilio.com) → **Phone Numbers → Manage → Active
numbers** → click your number:

- Under **Voice Configuration**, set **"A call comes in"** to **Webhook**, method **HTTP POST**,
  and the URL to:

  ```
  https://<your-render-url>/voice
  ```

- Save.

If you don't have a number yet: **Phone Numbers → Buy a number** → any number with **Voice**
capability enabled.

## 4. Open the live display

On the screen you'll share with the prospect, open:

```
https://<your-render-url>/display
```

It connects over WebSocket and starts blank ("Waiting for a call…"). Fields fade in one by
one as the AI captures them during the call, and a "Booking confirmed" badge appears once
the caller confirms the details and the AI wraps up.

## 5. Test it yourself first

Call your Twilio number and run through a full booking before the real demo. Check:
- The greeting plays and sounds natural
- The AI asks for name → phone → subject → time, one at a time
- It reads the details back and waits for your confirmation
- The display page updates live as each field is captured
- The AI says goodbye and the call actually hangs up

## Local development (optional)

To iterate without redeploying, run locally and tunnel with ngrok:

```bash
npm run dev
ngrok http 3000
```

Point the Twilio number's webhook at the ngrok `https://` URL + `/voice` while testing, then
switch it back to your Render URL before the real call.

## Project layout

```
server.js              Express app + WebSocket routing (/relay, /display-ws)
src/config.js           Business name/subjects, welcome greeting text
src/claudeAgent.js      System prompt, booking tools, Claude tool-use loop
src/bookingStore.js     In-memory booking state, broadcasts to the display page
public/display.html     The live display page
```

## Notes / known limitations

- Booking state is in-memory — it resets if the server restarts. Fine for a live demo call;
  swap in a real database if this needs to survive process restarts.
- Twilio request-signature validation on `/voice` is off by default (`ENABLE_TWILIO_SIGNATURE_CHECK=false`)
  to keep local/ngrok testing simple. Turn it on (with `TWILIO_AUTH_TOKEN` set) once the webhook
  URL is stable, e.g. before leaving this running unattended in production.
