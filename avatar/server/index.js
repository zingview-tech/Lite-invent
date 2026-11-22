import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Anthropic from "@anthropic-ai/sdk";
import { buildPersonaPrompt } from "./persona.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.use(express.json({ limit: "1mb" }));

const PORT = Number(process.env.PORT) || 8787;
const NAME = process.env.AVATAR_NAME || "Kezia";
const PASSCODE = process.env.APP_PASSCODE || "";
const MODEL = "claude-opus-5-5";
const SYSTEM_PROMPT = buildPersonaPrompt(NAME);

const anthropic = new Anthropic(); // reads ANTHROPIC_API_KEY

// Optional passcode so strangers can't run up your bill once it's online.
function checkPasscode(req, res, next) {
  if (!PASSCODE || req.get("x-passcode") === PASSCODE) return next();
  res.status(401).json({ error: "Wrong passcode" });
}

app.get("/api/config", (_req, res) => {
  res.json({ name: NAME, needsPasscode: Boolean(PASSCODE) });
});

// Exchange the secret Anam key for a short-lived session token for the browser.
app.post("/api/session", checkPasscode, async (_req, res) => {
  const { ANAM_API_KEY, ANAM_AVATAR_ID, ANAM_VOICE_ID } = process.env;
  if (!ANAM_API_KEY || !ANAM_AVATAR_ID || !ANAM_VOICE_ID) {
    return res.status(500).json({
      error: "Server is missing ANAM_API_KEY, ANAM_AVATAR_ID or ANAM_VOICE_ID in .env",
    });
  }
  try {
    const r = await fetch("https://api.anam.ai/v1/auth/session-token", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${ANAM_API_KEY}`,
      },
      body: JSON.stringify({
        personaConfig: {
          name: NAME,
          avatarId: ANAM_AVATAR_ID,
          voiceId: ANAM_VOICE_ID,
          // Turns off Anam's built-in AI: Claude does the thinking instead.
          llmId: "CUSTOMER_CLIENT_V1",
          maxSessionLengthSeconds: 1800,
          directorNotes: {
            customStylePrompt:
              "Warm, friendly, confident woman; natural smile, relaxed, engaged eye contact",
            expressivity: 0.6,
          },
        },
      }),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok || !data.sessionToken) {
      console.error("Anam session error", r.status, data);
      return res.status(502).json({ error: `Anam refused the session (${r.status})` });
    }
    res.json({ sessionToken: data.sessionToken });
  } catch (err) {
    console.error(err);
    res.status(502).json({ error: "Could not reach Anam" });
  }
});

// Turn Anam's transcript into Claude messages (Claude needs user/assistant turns,
// starting with the user, with consecutive same-role turns merged).
function toClaudeMessages(history) {
  const out = [];
  for (const m of history) {
    const text = String(m?.content ?? "").trim();
    if (!text) continue;
    const role = m.role === "user" ? "user" : "assistant";
    const last = out[out.length - 1];
    if (last && last.role === role) last.content += "\n" + text;
    else out.push({ role, content: text });
  }
  while (out.length && out[0].role !== "user") out.shift();
  return out.slice(-40); // keep the conversation light and fast
}

// Stream Claude's reply back as plain text so the avatar can start talking right away.
app.post("/api/chat", checkPasscode, async (req, res) => {
  const messages = toClaudeMessages(req.body?.messages ?? []);
  if (!messages.length || messages[messages.length - 1].role !== "user") {
    return res.status(400).json({ error: "Nothing to reply to" });
  }

  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("X-Accel-Buffering", "no");

  const controller = new AbortController();
  res.on("close", () => controller.abort()); // user interrupted or left

  try {
    const stream = anthropic.beta.messages.stream(
      {
        model: MODEL,
        max_tokens: 2048,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default", // if a reply is declined, retry on a fallback model
        output_config: { effort: "low" }, // quick, conversational replies
        system: [{ type: "text", text: SYSTEM_PROMPT, cache_control: { type: "ephemeral" } }],
        tools: [{ type: "web_search_20260209", name: "web_search", max_uses: 2 }],
        messages,
      },
      { signal: controller.signal },
    );

    let wroteText = false;
    for await (const event of stream) {
      if (event.type === "content_block_start" && event.content_block.type === "text" && wroteText) {
        res.write(" "); // keep words apart between text blocks (e.g. after a web search)
      }
      if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
        wroteText = true;
        res.write(event.delta.text);
      }
    }
    const final = await stream.finalMessage();
    if (final.stop_reason === "refusal" && !wroteText) {
      res.write("Hmm, I'd rather not get into that one. Ask me something else?");
    }
    res.end();
  } catch (err) {
    if (controller.signal.aborted) return;
    if (err instanceof Anthropic.AuthenticationError) {
      console.error("Invalid ANTHROPIC_API_KEY");
    } else if (err instanceof Anthropic.RateLimitError) {
      console.error("Claude rate limit hit");
    } else if (err instanceof Anthropic.APIError) {
      console.error(`Claude API error ${err.status}:`, err.message);
    } else {
      console.error(err);
    }
    if (!res.headersSent) res.status(502);
    res.end(" Sorry, I lost my train of thought for a second. Could you say that again?");
  }
});

// In production, serve the built web app too.
if (process.env.NODE_ENV === "production") {
  const dist = path.join(here, "..", "dist");
  app.use(express.static(dist));
  app.get("*", (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

app.listen(PORT, () => console.log(`${NAME} is listening on http://localhost:${PORT}`));
