# Handoff: Kezia, the live Guyanese AI avatar

Read this first. It is everything needed to continue the project in a new session (Claude Cowork, Claude Code or anywhere else).

## 1. What the owner asked for

A live, face-to-face conversational AI avatar the owner can talk to out loud and ask anything, with her answering out loud in real time.

| Requirement | Decision |
|---|---|
| Look | Realistic video avatar, not cartoon or 3D |
| Identity | Female, Black, Guyanese (South America), about 32, very pretty |
| Brain | Claude API |
| Devices | Mostly phone, also computer |
| Name | "Kezia" (placeholder chosen by Claude; the owner may rename her) |
| Logo | The real flag of Guyana (Golden Arrowhead). The owner rejected an earlier stylised version, so keep it accurate. |

## 2. Where the code is

- GitHub repo: `zingview-tech/Lite-invent`
- Branch: `claude/brave-gauss-r4basr` (not merged; no pull request yet)
- Folder: `avatar/`. The rest of the repo is an unrelated photo-album app; don't touch it.

```
avatar/
├── HANDOFF.md          this file
├── README.md           owner-facing setup guide
├── .env.example        every setting the app needs (copy to .env)
├── package.json        scripts: dev, build, start
├── vite.config.js      dev server; proxies /api to :8787
├── index.html
├── server/
│   ├── index.js        Express: /api/config, /api/session, /api/chat
│   └── persona.js      her personality (system prompt)
└── src/
    ├── main.jsx
    ├── App.jsx         lobby, live call, transcript, typing, Anam wiring
    └── styles.css      dark/gold theme, mobile-first, safe-area aware
```

## 3. How it works

```
Mic ─▶ Anam (speech-to-text, in the browser via WebRTC)
         │  MESSAGE_HISTORY_UPDATED (new user message)
         ▼
     App.jsx ── POST /api/chat (full transcript) ──▶ server/index.js ──▶ Claude (streaming)
         ▲                                                    │
         └──────────── plain-text stream of her reply ◀───────┘
         │
         └─ createTalkMessageStream().streamMessageChunk(...) ─▶ Anam (her voice + lip-synced face)
```

- **Anam** (anam.ai, JS SDK `@anam-ai/js-sdk@4.29.3`) does her face, voice and listening. The server creates a session with `llmId: "CUSTOMER_CLIENT_V1"`, which turns off Anam's own AI so Claude does all the thinking.
- **Claude** (`@anthropic-ai/sdk@1.12.0`), model `claude-opus-5-5`:
  - effort `low`, for fast conversational replies
  - the web search tool (`web_search_20260209`, max 2 uses), for current events
  - server-side fallbacks (`betas: ["server-side-fallback-2026-07-01"]`, `fallbacks: "default"`), so a declined reply is retried on another Claude model
  - a cached system prompt
  - streaming over `client.beta.messages.stream`
- **The transcript is owned by `App.jsx`**, not by Anam. Spoken user turns come from Anam's history (deduplicated by message id). Typed turns are added directly. Her replies are recorded from the text sent to Claude.
- **Interruptions:** when you talk over her, Anam fires `TALK_STREAM_INTERRUPTED`, and the app aborts the Claude request. If chunk delivery fails, it falls back to `client.talk(fullText)`.
- **Security:** API keys stay on the server. The browser only gets a short-lived Anam session token. The optional `APP_PASSCODE` is checked on `/api/session` and `/api/chat` (header `x-passcode`), and the browser remembers it in localStorage.

### Key Anam SDK facts (checked against the installed package's types)
- `createClient(sessionToken)`, then `await client.streamToVideoElement("avatar-video")`
- Events: `SESSION_READY`, `MESSAGE_HISTORY_UPDATED` (messages with `role` set to `"user"` or `"persona"`), `USER_SPEECH_STARTED`, `TALK_STREAM_INTERRUPTED(correlationId)`, `MESSAGE_DELIVERY_FAILED`, `CONNECTION_CLOSED`, `MIC_PERMISSION_DENIED`
- Talk stream methods: `streamMessageChunk(text, isLast, utteranceId?)`, `endMessage()`, `isActive()`, `getState()` (returns the numeric enum `TalkMessageStreamState`), `getCorrelationId()`
- Other client methods: `talk(text)`, `interruptPersona()`, `muteInputAudio()` / `unmuteInputAudio()`, `stopStreaming()`
- The server closes a talk stream after 15 seconds without text.
- The session-token request body is `personaConfig: { name, avatarId, voiceId, llmId, maxSessionLengthSeconds, directorNotes }`. Director notes only take effect on **Cara 4** avatars.

## 4. What is verified and what isn't

**Verified**
- `vite build` succeeds.
- The server starts, and `/api/config` works.
- The passcode check rejects a wrong passcode.
- Missing Anam settings produce a clear error.
- `/api/chat` reaches Claude and handles an invalid key without crashing.
- The start screen renders correctly at iPhone size.

**Not yet verified (no real keys were available)**
- A real Anam session: the video, the mic and the talk stream.
- A real Claude reply. In particular, `fallbacks: "default"` together with the web search tool hasn't been accepted by the live API yet. If the API returns a 400 on `/api/chat`, remove `betas` and `fallbacks` first.
- iOS Safari audio autoplay and mic behaviour.
- Echo when using the phone speaker without headphones. Anam is expected to cancel the echo, but this is untested.

## 5. Next steps (in order)

1. **Owner gets keys:**
   - a Claude API key (console.anthropic.com)
   - an Anam API key (lab.anam.ai)
   - Never paste keys into chat. Put them in `.env` locally or in the host's environment-variable settings.
2. **Choose her face and voice in Anam Lab:**
   - Face: a Cara 4 avatar of a Black woman around 32, or a custom avatar made from a portrait. Copy `ANAM_AVATAR_ID`.
   - Voice: a warm, female, Caribbean-accented voice. Copy `ANAM_VOICE_ID`.
   - Optional: Claude offered to generate original AI portraits with the owner's Higgsfield account. This costs credits, so ask first. Use a fictional face, never a real person's photo.
3. **Run locally:** `cd avatar && npm install && cp .env.example .env`, fill in the values, then `npm run dev` and open http://localhost:5173.
4. **First live test:** check the greeting, a question by voice, a typed question, interrupting her mid-answer, mute, ending the call, and the transcript.
5. **Deploy over https** (phones need https for the mic):
   - Host: Render, Railway, Fly.io or a VPS
   - Build: `npm install && npm run build`
   - Start: `npm start`, which serves `dist/` and the API on `PORT`
   - Set every `.env` value as an environment variable on the host, including `APP_PASSCODE`.
6. **Test on the phone:** open the https link and use "Add to Home Screen".
7. **Tune:**
   - personality in `server/persona.js`
   - the greeting in `App.jsx` (the `SESSION_READY` handler)
   - the look in `directorNotes`
   - the name in `AVATAR_NAME`
   - session length in `maxSessionLengthSeconds` (currently 1800 seconds)
8. **When the owner asks:** open a pull request from `claude/brave-gauss-r4basr`.

## 6. Ideas the owner might want later
- Memory across conversations (store a short summary per session and add it to the system prompt).
- A choice of outfits or backgrounds (several Anam avatar IDs).
- Push-to-talk mode for noisy places.
- A usage or cost meter, and a daily minutes limit.
- A proper home-screen app: a web manifest and icon using the Guyana flag.

## 7. Settings reference (`.env`)

| Variable | Purpose |
|---|---|
| `ANTHROPIC_API_KEY` | Claude |
| `ANAM_API_KEY` | Anam, server-side only |
| `ANAM_AVATAR_ID` | Her face |
| `ANAM_VOICE_ID` | Her voice |
| `AVATAR_NAME` | Her name (default Kezia) |
| `APP_PASSCODE` | Optional; strongly recommended once online |
| `PORT` | Server port (default 8787) |

## 8. Persona summary

She is 32, from Georgetown: her grandmother lived in Albouystown, and she has family on the East Coast Demerara and the Essequibo Coast. She went to the University of Guyana and lived in Toronto and New York for a few years before moving home.

She is warm, quick-witted and curious, and knows a lot about many subjects. She speaks mostly standard English with light Creolese touches ("chile", "wha happenin'", "just now", "lime"), never a caricature. She knows Guyanese food, festivals, places and music.

Her replies are one to three spoken sentences, with no markdown, lists or emojis, because everything she writes is spoken aloud. She is honest that she is an AI when sincerely asked, and keeps things respectful.
