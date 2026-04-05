import { useState, useRef, useEffect } from "react";

// Inject global CSS
const css = `
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { background: #0d0d0f; }
  @keyframes spin { to { transform: rotate(360deg); } }
  @keyframes fadeUp { from { opacity:0; transform:translateY(10px); } to { opacity:1; transform:translateY(0); } }
  .tap:active { opacity: 0.7; transform: scale(0.96); }
  .shutter:active { transform: scale(0.88) !important; }
`;
if (!document.getElementById("scanlog-css")) {
  const el = document.createElement("style");
  el.id = "scanlog-css";
  el.textContent = css;
  document.head.appendChild(el);
}

const STORAGE_KEY = "scanlog_v3";
function loadData() { try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}"); } catch { return {}; } }
function saveData(d) { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(d)); } catch {} }

async function analyzeImage(base64) {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "claude-sonnet-4-20250514",
      max_tokens: 600,
      messages: [{
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type: "image/jpeg", data: base64 } },
          { type: "text", text: "Identify this item. Reply in EXACTLY this format:\nNAME: [1-5 word name]\nDESCRIPTION: [2-3 sentences about what it is and its purpose]" }
        ]
      }]
    })
  });
  const json = await res.json();
  const text = json.content?.map(b => b.text || "").join("") || "";
  const name = (text.match(/NAME:\s*(.+)/) || [])[1]?.trim() || "Unknown Item";
  const description = (text.match(/DESCRIPTION:\s*([\s\S]+)/) || [])[1]?.trim() || "No description.";
  return { name, description };
}

// ─── Camera Screen (separate component so video mounts correctly) ───
function CameraScreen({ fileName, savedCount, analyzing, onCapture, onBack }) {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const [status, setStatus] = useState("starting"); // starting | ready | error
  const [errorMsg, setErrorMsg] = useState("");
  const [flash, setFlash] = useState(false);

  useEffect(() => {
    let alive = true;

    (async () => {
      try {
        // Request camera — prefer rear, fall back to any
        let stream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } }
          });
        } catch {
          stream = await navigator.mediaDevices.getUserMedia({ video: true });
        }

        if (!alive) { stream.getTracks().forEach(t => t.stop()); return; }
        streamRef.current = stream;

        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          video.onloadedmetadata = () => {
            video.play().then(() => { if (alive) setStatus("ready"); }).catch(() => {
              if (alive) setStatus("ready"); // still try
            });
          };
          // Fallback if onloadedmetadata never fires
          setTimeout(() => { if (alive && status !== "ready") setStatus("ready"); }, 3000);
        }
      } catch (e) {
        if (!alive) return;
        const msg = e.name === "NotAllowedError"
          ? "Camera permission was denied.\n\nPlease tap your browser's address bar, allow camera access, then come back."
          : "Could not open the camera. Make sure no other app is using it.";
        setErrorMsg(msg);
        setStatus("error");
      }
    })();

    return () => {
      alive = false;
      streamRef.current?.getTracks().forEach(t => t.stop());
      streamRef.current = null;
    };
  }, []); // eslint-disable-line

  const shoot = () => {
    if (status !== "ready" || analyzing) return;
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) return;
    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 720;
    canvas.getContext("2d").drawImage(video, 0, 0);
    setFlash(true);
    setTimeout(() => setFlash(false), 160);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
    onCapture(dataUrl);
  };

  const S = camStyles;
  return (
    <div style={S.root}>
      <canvas ref={canvasRef} style={{ display: "none" }} />
      {flash && <div style={S.flash} />}

      {/* Video — always mounted so ref is always valid */}
      <video ref={videoRef} autoPlay playsInline muted style={S.video} />

      {/* Starting overlay */}
      {status === "starting" && (
        <div style={S.overlay}>
          <div style={S.spinner} />
          <p style={S.overlayText}>Opening camera…</p>
        </div>
      )}

      {/* Error overlay */}
      {status === "error" && (
        <div style={S.overlay}>
          <div style={{ fontSize: 52, marginBottom: 16 }}>📷</div>
          <p style={{ color: "#f0ede8", fontSize: 15, textAlign: "center", lineHeight: 1.7, marginBottom: 28, whiteSpace: "pre-line" }}>{errorMsg}</p>
          <button className="tap" onClick={onBack} style={S.errorBtn}>← Go Back</button>
        </div>
      )}

      {/* Analyzing overlay */}
      {analyzing && (
        <div style={S.overlay}>
          <div style={S.spinner} />
          <p style={{ color: "#e8b84b", fontSize: 16, fontWeight: 700, letterSpacing: 2, marginTop: 16 }}>ANALYZING…</p>
          <p style={{ color: "#888", fontSize: 12, marginTop: 6 }}>AI is reading the image</p>
        </div>
      )}

      {/* Top HUD */}
      <div style={S.topHud}>
        <button className="tap" onClick={onBack} style={S.backBtn}>← Back</button>
        <span style={S.fileLabel} title={fileName}>{fileName}</span>
        <span style={S.badge}>{savedCount} saved</span>
      </div>

      {/* Corner guides */}
      {status === "ready" && !analyzing && (
        <div style={{ position: "absolute", inset: 0, pointerEvents: "none", display: "flex", alignItems: "center", justifyContent: "center" }}>
          <div style={{ position: "relative", width: 180, height: 180 }}>
            {["tl", "tr", "bl", "br"].map(c => (
              <div key={c} style={{
                position: "absolute",
                width: 28, height: 28,
                top: c.startsWith("t") ? 0 : "auto",
                bottom: c.startsWith("b") ? 0 : "auto",
                left: c.endsWith("l") ? 0 : "auto",
                right: c.endsWith("r") ? 0 : "auto",
                borderTop: c.startsWith("t") ? "3px solid #e8b84b" : "none",
                borderBottom: c.startsWith("b") ? "3px solid #e8b84b" : "none",
                borderLeft: c.endsWith("l") ? "3px solid #e8b84b" : "none",
                borderRight: c.endsWith("r") ? "3px solid #e8b84b" : "none",
              }} />
            ))}
          </div>
        </div>
      )}

      {/* Shutter */}
      <div style={S.shutterBar}>
        <p style={{ color: "rgba(255,255,255,0.4)", fontSize: 11, letterSpacing: 2, marginBottom: 14, textTransform: "uppercase" }}>
          {status === "ready" && !analyzing ? "Tap to capture" : ""}
        </p>
        <button
          className="shutter"
          onClick={shoot}
          disabled={status !== "ready" || analyzing}
          style={{
            ...S.shutterBtn,
            opacity: status === "ready" && !analyzing ? 1 : 0.3,
            cursor: status === "ready" && !analyzing ? "pointer" : "default",
          }}
        >
          <div style={S.shutterInner} />
        </button>
      </div>
    </div>
  );
}

const camStyles = {
  root: { position: "fixed", inset: 0, background: "#000", display: "flex", flexDirection: "column", overflow: "hidden", zIndex: 100 },
  video: { position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" },
  flash: { position: "absolute", inset: 0, background: "#fff", opacity: 0.9, zIndex: 200, pointerEvents: "none" },
  overlay: { position: "absolute", inset: 0, background: "rgba(0,0,0,0.75)", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: 32, zIndex: 50 },
  overlayText: { color: "#aaa", fontSize: 14, marginTop: 16 },
  spinner: { width: 40, height: 40, border: "3px solid #333", borderTop: "3px solid #e8b84b", borderRadius: "50%", animation: "spin 0.75s linear infinite" },
  errorBtn: { background: "#e8b84b", color: "#000", border: "none", borderRadius: 10, padding: "14px 30px", fontSize: 15, fontWeight: 700, cursor: "pointer" },
  topHud: { position: "absolute", top: 0, left: 0, right: 0, display: "flex", alignItems: "center", justifyContent: "space-between", padding: "14px 16px", background: "linear-gradient(rgba(0,0,0,0.65), transparent)", zIndex: 10 },
  backBtn: { background: "rgba(255,255,255,0.15)", border: "none", color: "#fff", borderRadius: 20, padding: "7px 16px", fontSize: 13, fontWeight: 600, cursor: "pointer", backdropFilter: "blur(4px)" },
  fileLabel: { color: "#fff", fontSize: 13, fontWeight: 700, letterSpacing: 1, maxWidth: 140, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", textAlign: "center" },
  badge: { background: "#e8b84b", color: "#000", borderRadius: 12, padding: "4px 10px", fontSize: 12, fontWeight: 800, minWidth: 60, textAlign: "center" },
  shutterBar: { position: "absolute", bottom: 0, left: 0, right: 0, display: "flex", flexDirection: "column", alignItems: "center", paddingBottom: 44, paddingTop: 20, background: "linear-gradient(transparent, rgba(0,0,0,0.65))", zIndex: 10 },
  shutterBtn: { width: 82, height: 82, borderRadius: "50%", border: "4px solid rgba(255,255,255,0.9)", background: "transparent", display: "flex", alignItems: "center", justifyContent: "center", transition: "transform 0.1s, opacity 0.2s" },
  shutterInner: { width: 64, height: 64, borderRadius: "50%", background: "#fff" },
};

// ─── Main App ───
export default function App() {
  const [data, setData] = useState(loadData);
  const [screen, setScreen] = useState("home");
  const [activeFile, setActiveFile] = useState(null);
  const [activeItemId, setActiveItemId] = useState(null);
  const [newFileName, setNewFileName] = useState("");
  const [showNew, setShowNew] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);

  useEffect(() => { saveData(data); }, [data]);

  const mut = (fn) => setData(prev => { const d = JSON.parse(JSON.stringify(prev)); fn(d); return d; });

  const createFile = () => {
    const name = newFileName.trim();
    if (!name) return;
    if (data[name]) { alert("That name already exists."); return; }
    mut(d => { d[name] = { items: [] }; });
    setNewFileName(""); setShowNew(false);
    setActiveFile(name); setScreen("file");
  };

  const handleCapture = async (dataUrl) => {
    setAnalyzing(true);
    try {
      const { name, description } = await analyzeImage(dataUrl.split(",")[1]);
      mut(d => {
        if (!d[activeFile]) d[activeFile] = { items: [] };
        const items = d[activeFile].items;
        items.push({ id: Date.now(), number: items.length + 1, name, description, image: dataUrl, timestamp: new Date().toLocaleString() });
      });
    } catch { alert("Analysis failed. Check your internet connection."); }
    setAnalyzing(false);
  };

  // Camera screen
  if (screen === "camera") {
    return (
      <CameraScreen
        fileName={activeFile}
        savedCount={data[activeFile]?.items.length || 0}
        analyzing={analyzing}
        onCapture={handleCapture}
        onBack={() => setScreen("file")}
      />
    );
  }

  // Item detail
  if (screen === "item") {
    const item = data[activeFile]?.items.find(i => i.id === activeItemId);
    if (!item) { setScreen("file"); return null; }
    return (
      <div style={pg.root}>
        <div style={pg.bar}>
          <button className="tap" onClick={() => { setActiveItemId(null); setScreen("file"); }} style={pg.barBack}>← Back</button>
          <span style={pg.barTitle}>Item #{item.number}</span>
          <span style={{ width: 60 }} />
        </div>
        <img src={item.image} alt={item.name} style={{ width: "100%", maxHeight: 300, objectFit: "cover", display: "block" }} />
        <div style={{ padding: "20px 18px 40px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10 }}>
            <span style={pg.numBadge}>#{item.number}</span>
            <span style={{ color: "#555", fontSize: 11, letterSpacing: 1 }}>{item.timestamp}</span>
          </div>
          <h2 style={{ fontSize: 24, fontWeight: 700, color: "#f0ede8", marginBottom: 16, fontFamily: "Georgia, serif" }}>{item.name}</h2>
          <div style={pg.descBox}>
            <p style={pg.descText}>{item.description}</p>
          </div>
        </div>
      </div>
    );
  }

  // File view
  if (screen === "file" && activeFile) {
    const fd = data[activeFile] || { items: [] };
    return (
      <div style={pg.root}>
        <div style={pg.bar}>
          <button className="tap" onClick={() => setScreen("home")} style={pg.barBack}>← Files</button>
          <span style={{ ...pg.barTitle, maxWidth: 160 }}>{activeFile}</span>
          <button className="tap" onClick={() => setScreen("camera")} style={pg.scanBtn}>📷 Scan</button>
        </div>
        <div style={{ padding: "10px 16px", borderBottom: "1px solid #1a1a1a" }}>
          <span style={{ fontSize: 11, color: "#555", letterSpacing: 3, textTransform: "uppercase" }}>{fd.items.length} item{fd.items.length !== 1 ? "s" : ""}</span>
        </div>
        {fd.items.length === 0 ? (
          <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: 40, gap: 16, animation: "fadeUp 0.3s ease" }}>
            <span style={{ fontSize: 56 }}>📦</span>
            <p style={{ color: "#555", textAlign: "center", lineHeight: 1.8, fontSize: 14 }}>No items yet.<br />Tap <b style={{ color: "#e8b84b" }}>📷 Scan</b> to get started.</p>
          </div>
        ) : (
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, padding: 12 }}>
            {fd.items.map(item => (
              <div key={item.id} className="tap" onClick={() => { setActiveItemId(item.id); setScreen("item"); }} style={{ background: "#1a1a1e", border: "1px solid #222", borderRadius: 12, overflow: "hidden", cursor: "pointer", animation: "fadeUp 0.25s ease", position: "relative" }}>
                <img src={item.image} alt={item.name} style={{ width: "100%", aspectRatio: "1", objectFit: "cover" }} />
                <span style={{ position: "absolute", top: 8, left: 8, background: "#e8b84b", color: "#000", fontSize: 10, fontWeight: 900, padding: "2px 7px", borderRadius: 4, letterSpacing: 1 }}>#{item.number}</span>
                <p style={{ padding: "10px 10px 12px", fontSize: 12, fontWeight: 700, color: "#f0ede8", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{item.name}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  // Home
  return (
    <div style={pg.root}>
      <div style={{ padding: "44px 22px 24px", borderBottom: "1px solid #1a1a1a" }}>
        <h1 style={{ fontSize: 38, fontWeight: 900, letterSpacing: 6, fontFamily: "Georgia, serif" }}>
          SCAN<span style={{ color: "#e8b84b" }}>LOG</span>
        </h1>
        <p style={{ fontSize: 10, letterSpacing: 4, color: "#444", marginTop: 8, textTransform: "uppercase" }}>Photograph · Identify · Organize</p>
      </div>

      <div style={{ flex: 1, padding: "22px 18px" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 14 }}>
          <span style={{ fontSize: 10, letterSpacing: 3, color: "#555", textTransform: "uppercase" }}>Your Files</span>
          <button className="tap" onClick={() => setShowNew(v => !v)} style={{ background: "#e8b84b", color: "#000", border: "none", borderRadius: 7, padding: "8px 15px", fontSize: 12, fontWeight: 800, cursor: "pointer" }}>+ New File</button>
        </div>

        {showNew && (
          <div style={{ display: "flex", gap: 8, marginBottom: 14, animation: "fadeUp 0.2s ease" }}>
            <input autoFocus value={newFileName} onChange={e => setNewFileName(e.target.value)} onKeyDown={e => e.key === "Enter" && createFile()} placeholder="File name…"
              style={{ flex: 1, background: "#1a1a1e", border: "1px solid #333", borderRadius: 8, color: "#f0ede8", padding: "11px 13px", fontSize: 14, outline: "none" }} />
            <button className="tap" onClick={createFile} style={{ background: "#e8b84b", color: "#000", border: "none", borderRadius: 8, padding: "11px 15px", fontWeight: 800, fontSize: 13, cursor: "pointer" }}>Go</button>
            <button className="tap" onClick={() => { setShowNew(false); setNewFileName(""); }} style={{ background: "transparent", border: "1px solid #2a2a2e", color: "#666", borderRadius: 8, padding: "11px 12px", cursor: "pointer", fontSize: 14 }}>✕</button>
          </div>
        )}

        {Object.keys(data).length === 0 ? (
          <div style={{ textAlign: "center", padding: "60px 16px", animation: "fadeUp 0.3s ease" }}>
            <div style={{ fontSize: 52, marginBottom: 16 }}>🗂️</div>
            <p style={{ color: "#555", fontSize: 14, lineHeight: 1.9 }}>No files yet.<br />Create a file to start scanning items.</p>
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {Object.entries(data).map(([name, fd]) => (
              <div key={name} className="tap" onClick={() => { setActiveFile(name); setScreen("file"); }} style={{ background: "#1a1a1e", border: "1px solid #222", borderRadius: 12, padding: "15px 15px", display: "flex", alignItems: "center", gap: 12, cursor: "pointer", animation: "fadeUp 0.25s ease" }}>
                <span style={{ fontSize: 22 }}>📁</span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <p style={{ fontSize: 15, fontWeight: 700, color: "#f0ede8", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{name}</p>
                  <p style={{ fontSize: 11, color: "#555", marginTop: 3, letterSpacing: 1 }}>{fd.items.length} item{fd.items.length !== 1 ? "s" : ""}</p>
                </div>
                <button className="tap" onClick={e => { e.stopPropagation(); if (confirm(`Delete "${name}"?`)) { mut(d => { delete d[name]; }); } }} style={{ background: "transparent", border: "none", color: "#444", fontSize: 17, cursor: "pointer", padding: 4 }}>🗑</button>
                <span style={{ color: "#333", fontSize: 22 }}>›</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

const pg = {
  root: { minHeight: "100vh", background: "#0d0d0f", color: "#f0ede8", fontFamily: "monospace", display: "flex", flexDirection: "column" },
  bar: { display: "flex", alignItems: "center", justifyContent: "space-between", padding: "15px 16px", borderBottom: "1px solid #1a1a1a", background: "#0d0d0f", position: "sticky", top: 0, zIndex: 10 },
  barBack: { background: "transparent", border: "none", color: "#e8b84b", fontSize: 14, cursor: "pointer", minWidth: 60 },
  barTitle: { fontSize: 12, letterSpacing: 2, textTransform: "uppercase", textAlign: "center", flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", padding: "0 8px" },
  scanBtn: { background: "#e8b84b", color: "#000", border: "none", borderRadius: 8, padding: "9px 14px", fontWeight: 800, fontSize: 13, cursor: "pointer", minWidth: 70 },
  numBadge: { background: "#e8b84b", color: "#000", borderRadius: 4, padding: "2px 8px", fontSize: 11, fontWeight: 900, letterSpacing: 1 },
  descBox: { background: "#1a1a1e", border: "1px solid #222", borderRadius: 12, padding: "16px 16px" },
  descText: { fontSize: 14, lineHeight: 1.75, color: "#aaa" },
};
