import { useEffect, useRef, useState } from "react";
import { createClient, AnamEvent, TalkMessageStreamState } from "@anam-ai/js-sdk";

const VIDEO_ID = "avatar-video";

function readPasscode() {
  try {
    return localStorage.getItem("passcode") || "";
  } catch {
    return "";
  }
}
function savePasscode(value) {
  try {
    localStorage.setItem("passcode", value);
  } catch {
    /* private mode: just don't remember it */
  }
}

export default function App() {
  const [config, setConfig] = useState({ name: "Kezia", needsPasscode: false });
  const [passcode, setPasscode] = useState(readPasscode);
  const [status, setStatus] = useState("idle"); // idle | connecting | live | ended
  const [activity, setActivity] = useState(""); // listening | thinking | speaking
  const [error, setError] = useState("");
  const [muted, setMuted] = useState(false);
  const [showTranscript, setShowTranscript] = useState(false);
  const [transcript, setTranscript] = useState([]); // [{ id, role: "user"|"assistant", text }]
  const [typed, setTyped] = useState("");

  const clientRef = useRef(null);
  const transcriptRef = useRef([]);
  const seenUserIds = useRef(new Set());
  const replyAbort = useRef(null);
  const talkStreamRef = useRef(null);
  const logEnd = useRef(null);

  useEffect(() => {
    fetch("/api/config")
      .then((r) => r.json())
      .then((c) => {
        setConfig(c);
        document.title = `Talk with ${c.name}`;
      })
      .catch(() => {});
    return () => clientRef.current?.stopStreaming();
  }, []);

  useEffect(() => {
    logEnd.current?.scrollIntoView({ behavior: "smooth" });
  }, [transcript, showTranscript]);

  function updateTranscript(next) {
    transcriptRef.current = next;
    setTranscript(next);
  }

  function addEntry(role, text) {
    const entry = { id: crypto.randomUUID(), role, text };
    updateTranscript([...transcriptRef.current, entry]);
    return entry.id;
  }

  function setEntryText(id, text) {
    updateTranscript(transcriptRef.current.map((e) => (e.id === id ? { ...e, text } : e)));
  }

  function stopReply() {
    replyAbort.current?.abort();
    replyAbort.current = null;
  }

  // Ask Claude for a reply and stream it into her mouth as it arrives.
  async function reply() {
    const client = clientRef.current;
    if (!client) return;
    stopReply();
    const abort = new AbortController();
    replyAbort.current = abort;

    const messages = transcriptRef.current
      .filter((e) => e.text.trim())
      .map((e) => ({ role: e.role, content: e.text }));

    setActivity("thinking");
    const talk = client.createTalkMessageStream();
    talkStreamRef.current = talk;
    const entryId = addEntry("assistant", "");
    let said = "";

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-passcode": passcode },
        body: JSON.stringify({ messages }),
        signal: abort.signal,
      });
      if (!res.ok || !res.body) throw new Error(`Chat failed (${res.status})`);

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      setActivity("speaking");
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        const chunk = decoder.decode(value, { stream: true });
        if (!chunk) continue;
        said += chunk;
        setEntryText(entryId, said);
        if (talk.isActive()) await talk.streamMessageChunk(chunk, false);
      }
      if (talk.isActive()) await talk.endMessage();
      // If the live stream dropped, say the whole answer in one go instead.
      if (talk.getState() === TalkMessageStreamState.DELIVERY_FAILED && said) {
        await client.talk(said);
      }
    } catch (err) {
      if (abort.signal.aborted) return;
      console.error(err);
      setError("She couldn't answer just now. Check the server and your Claude key.");
      if (talk.isActive()) await talk.endMessage().catch(() => {});
    } finally {
      if (replyAbort.current === abort) {
        replyAbort.current = null;
        setActivity("listening");
      }
    }
  }

  async function start() {
    setError("");
    setStatus("connecting");
    if (config.needsPasscode) savePasscode(passcode);
    try {
      const r = await fetch("/api/session", {
        method: "POST",
        headers: { "x-passcode": passcode },
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data.error || `Could not start (${r.status})`);

      const client = createClient(data.sessionToken);
      clientRef.current = client;
      seenUserIds.current = new Set();
      updateTranscript([]);

      // New things you said (Anam turns your voice into text for us).
      client.addListener(AnamEvent.MESSAGE_HISTORY_UPDATED, (history) => {
        const fresh = history.filter(
          (m) => m.role === "user" && m.content?.trim() && !seenUserIds.current.has(m.id),
        );
        if (!fresh.length) return;
        fresh.forEach((m) => seenUserIds.current.add(m.id));
        addEntry("user", fresh.map((m) => m.content.trim()).join(" "));
        reply();
      });
      client.addListener(AnamEvent.USER_SPEECH_STARTED, () => setActivity("listening"));
      client.addListener(AnamEvent.TALK_STREAM_INTERRUPTED, (correlationId) => {
        if (talkStreamRef.current?.getCorrelationId() === correlationId) stopReply();
      });
      client.addListener(AnamEvent.MIC_PERMISSION_DENIED, () =>
        setError("Microphone is blocked. Allow mic access in your browser settings, then try again."),
      );
      client.addListener(AnamEvent.SESSION_READY, () => {
        setStatus("live");
        setActivity("speaking");
        const hello = `Hi! I'm ${config.name}. Wha happenin'? What would you like to talk about today?`;
        addEntry("assistant", hello);
        client.talk(hello).catch(() => {});
        setTimeout(() => setActivity((a) => (a === "speaking" ? "listening" : a)), 4000);
      });
      client.addListener(AnamEvent.CONNECTION_CLOSED, () => {
        stopReply();
        setStatus("ended");
        setActivity("");
      });

      await client.streamToVideoElement(VIDEO_ID);
    } catch (err) {
      console.error(err);
      setError(err.message || "Could not connect.");
      setStatus("idle");
      clientRef.current = null;
    }
  }

  function end() {
    stopReply();
    clientRef.current?.stopStreaming();
    clientRef.current = null;
    setStatus("ended");
    setActivity("");
  }

  function toggleMute() {
    const client = clientRef.current;
    if (!client) return;
    if (muted) client.unmuteInputAudio();
    else client.muteInputAudio();
    setMuted(!muted);
  }

  function sendTyped(e) {
    e.preventDefault();
    const text = typed.trim();
    if (!text || status !== "live") return;
    setTyped("");
    clientRef.current?.interruptPersona();
    addEntry("user", text);
    reply();
  }

  const live = status === "live";
  const activityLabel = {
    listening: muted ? "Muted" : "Listening…",
    thinking: "Thinking…",
    speaking: "Speaking",
  }[activity];

  return (
    <div className="app">
      <video id={VIDEO_ID} className={`avatar ${live ? "on" : ""}`} autoPlay playsInline />

      {!live && (
        <div className="lobby">
          <div className="lobby-card">
            <GuyanaFlag />
            <h1>{config.name}</h1>
            <p className="tag">Your Guyanese AI companion. Ask her anything.</p>

            {config.needsPasscode && status !== "connecting" && (
              <input
                className="field"
                type="password"
                placeholder="Passcode"
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                autoComplete="current-password"
              />
            )}

            <button className="primary" onClick={start} disabled={status === "connecting"}>
              {status === "connecting"
                ? "Connecting…"
                : status === "ended"
                  ? "Talk again"
                  : `Start talking with ${config.name}`}
            </button>
            <p className="hint">Uses your microphone. Headphones give the smoothest conversation.</p>
            {error && <p className="error">{error}</p>}
          </div>
        </div>
      )}

      {live && (
        <>
          <header className="top">
            <span className="name">{config.name}</span>
            {activityLabel && <span className={`pill ${activity}`}>{activityLabel}</span>}
          </header>

          {showTranscript && (
            <div className="transcript">
              {transcript.map((e) => (
                <p key={e.id} className={e.role}>
                  {e.text || "…"}
                </p>
              ))}
              <div ref={logEnd} />
            </div>
          )}

          {error && <p className="error floating">{error}</p>}

          <footer className="controls">
            <form className="type" onSubmit={sendTyped}>
              <input
                className="field"
                placeholder="Or type a message…"
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                enterKeyHint="send"
              />
            </form>
            <div className="buttons">
              <button className={`round ${muted ? "active" : ""}`} onClick={toggleMute} aria-label={muted ? "Unmute" : "Mute"}>
                {muted ? <MicOffIcon /> : <MicIcon />}
              </button>
              <button className="round end" onClick={end} aria-label="End conversation">
                <PhoneIcon />
              </button>
              <button
                className={`round ${showTranscript ? "active" : ""}`}
                onClick={() => setShowTranscript((s) => !s)}
                aria-label="Show transcript"
              >
                <ChatIcon />
              </button>
            </div>
          </footer>
        </>
      )}
    </div>
  );
}

// The Golden Arrowhead: flag of Guyana (3:5).
const GuyanaFlag = () => (
  <svg className="flag" viewBox="0 0 1000 600" role="img" aria-label="Flag of Guyana">
    <rect width="1000" height="600" fill="#009E49" />
    <path d="M0 0 1000 300 0 600z" fill="#FFFFFF" />
    <path d="M0 26 950 300 0 574z" fill="#FCD116" />
    <path d="M0 0 500 300 0 600z" fill="#000000" />
    <path d="M0 35 450 300 0 565z" fill="#CE1126" />
  </svg>
);

const svg = { width: 24, height: 24, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round" };
const MicIcon = () => (
  <svg {...svg}><rect x="9" y="2" width="6" height="12" rx="3" /><path d="M5 10a7 7 0 0 0 14 0M12 17v5" /></svg>
);
const MicOffIcon = () => (
  <svg {...svg}><path d="M3 3l18 18M9 9v1a3 3 0 0 0 5.1 2.1M15 9.3V5a3 3 0 0 0-5.7-1.3M19 10a7 7 0 0 1-1.2 3.9M5 10a7 7 0 0 0 11 5.7M12 17v5" /></svg>
);
const PhoneIcon = () => (
  <svg {...svg} transform="rotate(135)"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z" /></svg>
);
const ChatIcon = () => (
  <svg {...svg}><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /></svg>
);
