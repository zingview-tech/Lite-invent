# Kezia: a live, talking Guyanese AI avatar

Talk out loud to a realistic video avatar on your phone or computer. She hears you, thinks with Claude, and answers out loud with lip-synced video.

```
Your voice ─▶ Anam (listens) ─▶ this server ─▶ Claude (thinks) ─▶ Anam (her face + voice) ─▶ you
```

- **Anam** (anam.ai): her realistic face, her voice, and listening to your microphone, all streamed live.
- **Claude**: her brain. Her personality lives in `server/persona.js`.
- **This app**: a phone-friendly web page plus a small server that keeps your API keys secret.

## 1. Get your keys

1. **Claude**: go to console.anthropic.com, add billing, and create an API key.
2. **Anam**: sign up at lab.anam.ai and create an API key.

## 2. Choose her face and voice in Anam Lab

- **Face**: in the Avatars gallery, pick a Black woman around 32, or create a custom one from a portrait photo (use an AI-generated portrait, not a photo of a real person). Prefer a **Cara 4** avatar: it supports the warm "director notes" style this app sends. Copy the **avatar ID**.
- **Voice**: in Voices, pick a warm female Caribbean-accented voice and copy the **voice ID**.

## 3. Run it

```bash
cd avatar
npm install
cp .env.example .env      # then fill in the keys and IDs
npm run dev
```

Open http://localhost:5173, press **Start talking**, and allow the microphone.

## 4. Use it on your phone

Phones only allow the microphone on **https** sites, so put it online:

1. Deploy to any Node host (Render, Railway, Fly.io or a VPS).
   - Build command: `npm install && npm run build`
   - Start command: `npm start`
   - Add the same values from `.env` as environment variables on the host.
2. **Set `APP_PASSCODE`** so only you can use it; every conversation costs money.
3. Open the https address on your phone. To make it feel like an app, use "Add to Home Screen".

## Changing her

| What | Where |
|---|---|
| Name | `AVATAR_NAME` in `.env` |
| Personality, background, how she speaks | `server/persona.js` |
| Face / voice | `ANAM_AVATAR_ID` / `ANAM_VOICE_ID` in `.env` |
| How she looks while talking (Cara 4) | `directorNotes` in `server/index.js` |

## Costs (rough)

- Anam: billed per minute of live video (see their pricing page).
- Claude: a few cents for a typical conversation.

Sessions end automatically after 30 minutes (`maxSessionLengthSeconds` in `server/index.js`).
