import "dotenv/config";
import express from "express";
import http from "http";
import path from "path";
import { fileURLToPath } from "url";
import { WebSocketServer } from "ws";
import twilio from "twilio";
import Anthropic from "@anthropic-ai/sdk";

import * as bookingStore from "./src/bookingStore.js";
import { runTurn, buildSystemPrompt } from "./src/claudeAgent.js";
import { WELCOME_GREETING } from "./src/config.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const MODEL = process.env.CLAUDE_MODEL || "claude-sonnet-5";
const CHECK_TWILIO_SIGNATURE = process.env.ENABLE_TWILIO_SIGNATURE_CHECK === "true";

const app = express();
app.use(express.urlencoded({ extended: false }));
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

app.get("/health", (req, res) => res.json({ ok: true }));

app.get("/", (req, res) => res.redirect("/display"));
app.get("/display", (req, res) => res.sendFile(path.join(__dirname, "public", "display.html")));

app.post("/voice", (req, res) => {
  if (CHECK_TWILIO_SIGNATURE) {
    const signature = req.headers["x-twilio-signature"];
    const url = `${req.protocol}://${req.headers.host}${req.originalUrl}`;
    const valid = twilio.validateRequest(process.env.TWILIO_AUTH_TOKEN, signature, url, req.body);
    if (!valid) {
      res.status(403).send("Invalid Twilio signature");
      return;
    }
  }

  const host = req.headers.host;
  const twiml = new twilio.twiml.VoiceResponse();
  const connect = twiml.connect();
  connect.conversationRelay({
    url: `wss://${host}/relay`,
    welcomeGreeting: WELCOME_GREETING,
    ttsProvider: "Google",
    voice: process.env.TTS_VOICE || "en-US-Neural2-F",
    interruptible: "speech",
  });

  res.type("text/xml").send(twiml.toString());
});

const server = http.createServer(app);

const relayWss = new WebSocketServer({ noServer: true });
const displayWss = new WebSocketServer({ noServer: true });

server.on("upgrade", (req, socket, head) => {
  if (req.url.startsWith("/relay")) {
    relayWss.handleUpgrade(req, socket, head, (ws) => relayWss.emit("connection", ws, req));
  } else if (req.url.startsWith("/display-ws")) {
    displayWss.handleUpgrade(req, socket, head, (ws) => displayWss.emit("connection", ws, req));
  } else {
    socket.destroy();
  }
});

displayWss.on("connection", (ws) => {
  bookingStore.registerDisplayClient(ws);
});

relayWss.on("connection", (ws) => {
  const session = { callSid: null, from: null, history: [] };

  ws.on("message", async (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }

    if (msg.type === "setup") {
      session.callSid = msg.callSid;
      session.from = msg.from;
      bookingStore.initBooking(session.callSid, { from: msg.from });
      session.history = [{ role: "assistant", content: [{ type: "text", text: WELCOME_GREETING }] }];
      return;
    }

    if (msg.type === "prompt") {
      if (!msg.last) return;
      session.history.push({ role: "user", content: [{ type: "text", text: msg.voicePrompt }] });

      try {
        const { speak, shouldEnd } = await runTurn({
          anthropic,
          model: MODEL,
          system: buildSystemPrompt(session.from),
          history: session.history,
          callSid: session.callSid,
        });

        if (speak) {
          ws.send(JSON.stringify({ type: "text", token: speak, last: true }));
        }

        if (shouldEnd) {
          bookingStore.endCall(session.callSid);
          ws.send(
            JSON.stringify({
              type: "end",
              handoffData: JSON.stringify({ reasonCode: "booking-complete" }),
            })
          );
        }
      } catch (err) {
        console.error("Claude turn failed:", err);
        ws.send(
          JSON.stringify({
            type: "text",
            token: "Sorry, I had a technical hiccup — could you say that one more time?",
            last: true,
          })
        );
      }
      return;
    }

    if (msg.type === "error") {
      console.error("ConversationRelay error:", msg.description);
    }
  });

  ws.on("close", () => {
    if (session.callSid) bookingStore.endCall(session.callSid);
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Voice booking demo listening on port ${PORT}`);
});
