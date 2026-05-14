import { useState, useRef, useEffect, useCallback } from "react";

const NHTSA_URL = "https://vpic.nhtsa.dot.gov/api/vehicles/decodevin";

const css = `
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    background: #f0f4f8;
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
    -webkit-tap-highlight-color: transparent;
  }
  @keyframes spin { to { transform: rotate(360deg); } }
  @keyframes fadeUp { from { opacity:0; transform:translateY(14px); } to { opacity:1; transform:translateY(0); } }
  @keyframes floatUp { 0%,100%{transform:translateY(0)} 50%{transform:translateY(-8px)} }
  .tap { transition: opacity 0.15s, transform 0.15s; }
  .tap:active { opacity: 0.72; transform: scale(0.97); }
  .shutter:active { transform: scale(0.88) !important; }
  .lp-btn-primary { transition: transform 0.15s, box-shadow 0.15s; }
  .lp-btn-primary:hover { transform: translateY(-2px); box-shadow: 0 8px 28px rgba(232,160,32,0.45) !important; }
  .lp-btn-primary:active { transform: scale(0.97); }
  .lp-btn-ghost { transition: background 0.2s, color 0.2s; }
  .lp-btn-ghost:hover { background: rgba(255,255,255,0.22) !important; }
  .feature-card { transition: transform 0.2s, box-shadow 0.2s; }
  .feature-card:hover { transform: translateY(-3px); box-shadow: 0 8px 24px rgba(0,0,0,0.1) !important; }
  @media (min-width: 640px) {
    .feat-grid { grid-template-columns: repeat(2, 1fr) !important; }
    .step-row { flex-direction: row !important; }
    .hero-btns { flex-direction: row !important; justify-content: center !important; }
  }
  @media (min-width: 900px) {
    .feat-grid { grid-template-columns: repeat(3, 1fr) !important; }
    .lp-section { padding-left: 64px !important; padding-right: 64px !important; }
    .hero-inner { padding-left: 40px !important; padding-right: 40px !important; }
  }
  @media print {
    .no-print { display: none !important; }
    .print-show { display: block !important; }
    body { background: white !important; }
    .print-card { break-inside: avoid; }
    .result-card { box-shadow: none !important; border: 1px solid #ddd !important; }
  }
`;

if (!document.getElementById("rv-css")) {
  const s = document.createElement("style");
  s.id = "rv-css";
  s.textContent = css;
  document.head.appendChild(s);
}

const C = {
  navy:      "#0d2d6b",
  blue:      "#1a4fbb",
  gold:      "#e8a020",
  offWhite:  "#f0f4f8",
  card:      "#ffffff",
  text:      "#1a1a2e",
  textLight: "#5a6580",
  border:    "#dde3ee",
};

// ── Helpers ─────────────────────────────────────────────────────────────────

function isValidVin(v) {
  return /^[A-HJ-NPR-Z0-9]{17}$/i.test((v || "").replace(/\s/g, ""));
}

function vinGet(results, name) {
  const item = results.find(r => r.Variable === name);
  const val = item?.Value;
  if (!val || val === "Not Applicable" || val === "0" || val === "null") return null;
  return val;
}

function parseNHTSA(results) {
  const g = n => vinGet(results, n);
  return {
    year:          g("Model Year"),
    make:          g("Make"),
    model:         g("Model"),
    trim:          g("Trim") || g("Series"),
    bodyClass:     g("Body Class"),
    doors:         g("Number of Doors"),
    driveType:     g("Drive Type"),
    cylinders:     g("Engine Number of Cylinders"),
    displacement:  g("Displacement (L)"),
    hp:            g("Engine Brake (HP) From"),
    fuelType:      g("Fuel Type - Primary"),
    transmSpeed:   g("Transmission Speed"),
    transmStyle:   g("Transmission Style"),
    turbo:         g("Turbo"),
    supercharger:  g("Supercharger"),
    valveTrain:    g("Valve Train Design"),
    engineModel:   g("Engine Model"),
    plantCountry:  g("Plant Country"),
    plantCity:     g("Plant City"),
    vehicleType:   g("Vehicle Type"),
    gvwr:          g("Gross Vehicle Weight Rating From"),
    series:        g("Series"),
    abs:           g("Anti-lock Braking System (ABS)"),
    airbags:       g("Air Bag Loc Front"),
  };
}

function getOilRec(d) {
  const year = parseInt(d.year) || 2000;
  const make = (d.make || "").toLowerCase();
  const fuel = (d.fuelType || "").toLowerCase();
  const cyl  = parseInt(d.cylinders) || 4;

  if (fuel.includes("electric") || fuel.includes("battery ev")) {
    return { type: "No engine oil required", note: "Electric vehicles do not use engine oil." };
  }
  if (fuel.includes("diesel")) {
    return { type: "5W-40 Full Synthetic Diesel", note: "Diesel engines require diesel-rated oil (look for API CK-4 or FA-4)." };
  }
  if (year >= 2020) {
    return { type: "0W-20 Full Synthetic", note: "Most 2020+ vehicles require full synthetic 0W-20. Verify on oil cap or owner's manual." };
  }
  if (year >= 2015) {
    if (make.includes("honda") || make.includes("acura")) {
      return { type: "0W-20 Full Synthetic", note: "Honda/Acura 2015+ typically require 0W-20 Honda-certified oil." };
    }
    if (make.includes("toyota") || make.includes("lexus") || make.includes("scion")) {
      return { type: "0W-20 Full Synthetic", note: "Toyota/Lexus 2015+ typically require 0W-20. Check oil cap to confirm." };
    }
    return { type: "0W-20 or 5W-20 Full Synthetic", note: "Check the oil cap or owner's manual for the exact specification." };
  }
  if (year >= 2010) {
    if (cyl >= 8) {
      return { type: "5W-30 Full Synthetic", note: "V8 engines 2010+ commonly use 5W-30. Verify on oil cap." };
    }
    return { type: "5W-20 or 5W-30 Synthetic Blend", note: "Check the oil cap or owner's manual for the exact specification." };
  }
  if (year >= 2000) {
    return { type: "5W-30 Conventional or Synthetic", note: "Check the oil cap or owner's manual to confirm." };
  }
  if (year >= 1990) {
    return { type: "10W-30 Conventional", note: "Older vehicles often use conventional 10W-30. Verify with owner's manual." };
  }
  return { type: "10W-30 or 10W-40 Conventional", note: "For older vehicles check the owner's manual for the correct weight." };
}

function getBattery(d) {
  const make = (d.make || "").toLowerCase();
  const year = parseInt(d.year) || 2000;
  const fuel = (d.fuelType || "").toLowerCase();
  const body = (d.bodyClass || "").toLowerCase();
  const vtype = (d.vehicleType || "").toLowerCase();

  if (fuel.includes("electric") || fuel.includes("battery ev")) {
    return { group: "High-Voltage Pack (HV)", note: "EV battery service must be done by a qualified dealer or EV technician." };
  }

  let hint = "Staff at the parts store can look up the exact group size";
  if (make.includes("honda") || make.includes("acura")) {
    hint = year >= 2010 ? "Commonly Group 51R" : "Commonly Group 24F or 51R";
  } else if (make.includes("toyota") || make.includes("lexus") || make.includes("scion")) {
    hint = year >= 2005 ? "Commonly Group 24F or Group 35" : "Commonly Group 27F or 24F";
  } else if (make.includes("ford") || make.includes("lincoln")) {
    hint = (vtype.includes("truck") || body.includes("pickup")) ? "Commonly Group 65 (trucks) or Group 59" : "Commonly Group 65 or 59";
  } else if (make.includes("chevrolet") || make.includes("gmc") || make.includes("buick") || make.includes("cadillac")) {
    hint = "Commonly Group 78 or Group 48";
  } else if (make.includes("dodge") || make.includes("ram") || make.includes("jeep") || make.includes("chrysler")) {
    hint = "Commonly Group 34 or Group 65";
  } else if (make.includes("nissan") || make.includes("infiniti")) {
    hint = "Commonly Group 35 or Group 24F";
  } else if (make.includes("hyundai") || make.includes("kia")) {
    hint = "Commonly Group 47 (H5) or Group 35";
  } else if (make.includes("subaru")) {
    hint = "Commonly Group 25 or Group 35";
  } else if (make.includes("bmw") || make.includes("mercedes") || make.includes("audi") || make.includes("volkswagen")) {
    hint = "European vehicles may require AGM battery — have dealer or shop verify";
  }

  return { group: hint, note: "Bring this printout to the parts counter — they will confirm the exact group size and CCA rating for your trim." };
}

function getEngine(d) {
  const parts = [];
  if (d.displacement) parts.push(`${parseFloat(d.displacement).toFixed(1)}L`);
  if (d.cylinders) {
    const c = parseInt(d.cylinders);
    const map = { 3: "3-Cylinder", 4: "4-Cylinder", 5: "5-Cylinder", 6: "V6", 8: "V8", 10: "V10", 12: "V12", 16: "V16" };
    parts.push(map[c] || `${c}-Cylinder`);
  }
  if (d.turbo === "Yes") parts.push("Turbocharged");
  if (d.supercharger === "Yes") parts.push("Supercharged");
  if (d.hp) parts.push(`${d.hp} HP`);
  return parts.join(" ") || "Not available";
}

function getDrivetrain(d) {
  const parts = [];
  if (d.driveType) parts.push(d.driveType);
  if (d.transmStyle) {
    const t = d.transmStyle.toLowerCase();
    const spd = d.transmSpeed ? ` (${d.transmSpeed}-Speed)` : "";
    if (t.includes("automatic")) parts.push(`Automatic Transmission${spd}`);
    else if (t.includes("manual") || t.includes("mt/")) parts.push(`Manual Transmission${spd}`);
    else parts.push(d.transmStyle + spd);
  }
  return parts.join(" · ") || "Not available";
}

// ── Camera Screen ────────────────────────────────────────────────────────────

function CameraScreen({ onCapture, onBack }) {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const [status, setStatus] = useState("starting");
  const [errorMsg, setErrorMsg] = useState("");
  const [flash, setFlash] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        let stream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } },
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
            video.play().then(() => { if (alive) setStatus("ready"); }).catch(() => { if (alive) setStatus("ready"); });
          };
          setTimeout(() => { if (alive) setStatus(s => s === "starting" ? "ready" : s); }, 3000);
        }
      } catch (e) {
        if (!alive) return;
        setErrorMsg(
          e.name === "NotAllowedError"
            ? "Camera access was denied.\n\nPlease allow camera access in your browser settings and try again."
            : "Could not open the camera. Make sure no other app is using it."
        );
        setStatus("error");
      }
    })();
    return () => {
      alive = false;
      streamRef.current?.getTracks().forEach(t => t.stop());
    };
  }, []);

  const shoot = () => {
    if (status !== "ready") return;
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) return;
    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 720;
    canvas.getContext("2d").drawImage(video, 0, 0);
    setFlash(true);
    setTimeout(() => setFlash(false), 140);
    onCapture(canvas.toDataURL("image/jpeg", 0.88));
  };

  return (
    <div style={{ position: "fixed", inset: 0, background: "#000", display: "flex", flexDirection: "column", zIndex: 100 }}>
      <canvas ref={canvasRef} style={{ display: "none" }} />
      {flash && <div style={{ position: "absolute", inset: 0, background: "#fff", opacity: 0.88, zIndex: 200, pointerEvents: "none" }} />}
      <video ref={videoRef} autoPlay playsInline muted style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }} />

      {/* Top bar */}
      <div style={{ position: "absolute", top: 0, left: 0, right: 0, display: "flex", alignItems: "center", justifyContent: "space-between", padding: "50px 18px 16px", background: "linear-gradient(rgba(0,0,0,0.72), transparent)", zIndex: 10 }}>
        <button className="tap" onClick={onBack} style={{ background: "rgba(255,255,255,0.18)", border: "none", color: "#fff", borderRadius: 22, padding: "9px 20px", fontSize: 14, fontWeight: 600, cursor: "pointer" }}>← Back</button>
        <span style={{ color: "#fff", fontSize: 13, fontWeight: 700, letterSpacing: 1.5 }}>SCAN VIN</span>
        <div style={{ width: 72 }} />
      </div>

      {status === "starting" && (
        <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 16, zIndex: 50 }}>
          <div style={{ width: 44, height: 44, border: "4px solid rgba(255,255,255,0.25)", borderTop: "4px solid #fff", borderRadius: "50%", animation: "spin 0.8s linear infinite" }} />
          <p style={{ color: "rgba(255,255,255,0.75)", fontSize: 14 }}>Opening camera…</p>
        </div>
      )}

      {status === "error" && (
        <div style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,0.88)", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: 40, gap: 22, zIndex: 50 }}>
          <div style={{ fontSize: 58 }}>📷</div>
          <p style={{ color: "#fff", textAlign: "center", lineHeight: 1.75, fontSize: 15, whiteSpace: "pre-line" }}>{errorMsg}</p>
          <button className="tap" onClick={onBack} style={{ background: C.gold, color: "#000", border: "none", borderRadius: 12, padding: "14px 32px", fontSize: 15, fontWeight: 800, cursor: "pointer" }}>← Go Back</button>
        </div>
      )}

      {/* Viewfinder */}
      {status === "ready" && (
        <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", pointerEvents: "none", zIndex: 5 }}>
          <div style={{ position: "relative", width: "82%", maxWidth: 360, height: 88 }}>
            {["tl","tr","bl","br"].map(c => (
              <div key={c} style={{
                position: "absolute", width: 26, height: 26,
                top: c[0]==="t" ? -1 : "auto", bottom: c[0]==="b" ? -1 : "auto",
                left: c[1]==="l" ? -1 : "auto", right: c[1]==="r" ? -1 : "auto",
                borderTop:    c[0]==="t" ? "3px solid #fff" : "none",
                borderBottom: c[0]==="b" ? "3px solid #fff" : "none",
                borderLeft:   c[1]==="l" ? "3px solid #fff" : "none",
                borderRight:  c[1]==="r" ? "3px solid #fff" : "none",
              }} />
            ))}
            <div style={{ position: "absolute", inset: 0, border: "1px solid rgba(255,255,255,0.28)", borderRadius: 3 }} />
          </div>
          <p style={{ color: "rgba(255,255,255,0.8)", fontSize: 12, marginTop: 14, letterSpacing: 1 }}>Align VIN barcode/number in frame</p>
        </div>
      )}

      {/* Shutter bar */}
      <div style={{ position: "absolute", bottom: 0, left: 0, right: 0, display: "flex", flexDirection: "column", alignItems: "center", paddingBottom: 52, paddingTop: 18, background: "linear-gradient(transparent, rgba(0,0,0,0.72))", zIndex: 10 }}>
        <p style={{ color: "rgba(255,255,255,0.5)", fontSize: 11, letterSpacing: 2.5, marginBottom: 18, textTransform: "uppercase" }}>
          {status === "ready" ? "Tap to photograph" : ""}
        </p>
        <button
          className="shutter"
          onClick={shoot}
          disabled={status !== "ready"}
          style={{ width: 82, height: 82, borderRadius: "50%", border: "4px solid rgba(255,255,255,0.9)", background: "transparent", display: "flex", alignItems: "center", justifyContent: "center", cursor: status === "ready" ? "pointer" : "default", opacity: status === "ready" ? 1 : 0.3, transition: "transform 0.1s, opacity 0.2s" }}
        >
          <div style={{ width: 64, height: 64, borderRadius: "50%", background: "#fff" }} />
        </button>
      </div>
    </div>
  );
}

// ── Photo Preview ────────────────────────────────────────────────────────────

function PhotoPreview({ photoUrl, onRetake, onLookup }) {
  const [vin, setVin] = useState("");
  const valid = isValidVin(vin);

  return (
    <div style={{ position: "fixed", inset: 0, background: "#000", display: "flex", flexDirection: "column", zIndex: 100 }}>
      {/* Top bar */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "50px 18px 14px", background: "rgba(0,0,0,0.85)" }}>
        <button className="tap" onClick={onRetake} style={{ background: "rgba(255,255,255,0.15)", border: "none", color: "#fff", borderRadius: 22, padding: "9px 20px", fontSize: 14, fontWeight: 600, cursor: "pointer" }}>↩ Retake</button>
        <span style={{ color: "#fff", fontSize: 13, fontWeight: 700, letterSpacing: 1 }}>ENTER VIN FROM PHOTO</span>
        <div style={{ width: 72 }} />
      </div>

      {/* Photo */}
      <div style={{ flex: 1, overflow: "hidden", display: "flex", alignItems: "center", justifyContent: "center", background: "#000" }}>
        <img src={photoUrl} alt="VIN" style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain", display: "block" }} />
      </div>

      {/* VIN entry */}
      <div style={{ background: "#111", padding: "20px 18px 42px" }}>
        <p style={{ color: "#bbb", fontSize: 13, marginBottom: 10 }}>Read the VIN from the photo and type it below:</p>
        <div style={{ display: "flex", gap: 8 }}>
          <input
            autoFocus
            value={vin}
            onChange={e => setVin(e.target.value.toUpperCase().replace(/[^A-HJ-NPR-Z0-9]/gi, "").slice(0, 17))}
            onKeyDown={e => e.key === "Enter" && valid && onLookup(vin)}
            placeholder="17-character VIN…"
            maxLength={17}
            style={{ flex: 1, background: "#1e1e1e", border: `2px solid ${valid ? "#22c55e" : "#444"}`, borderRadius: 10, color: "#fff", padding: "14px 14px", fontSize: 16, fontFamily: "monospace", letterSpacing: 2.5, outline: "none", transition: "border-color 0.2s" }}
          />
        </div>
        <p style={{ color: valid ? "#22c55e" : "#666", fontSize: 11, marginTop: 8, letterSpacing: 1 }}>
          {valid ? "✓ Valid VIN (17 characters)" : `${vin.length}/17 characters`}
        </p>
        <button
          className="tap"
          onClick={() => valid && onLookup(vin)}
          disabled={!valid}
          style={{ width: "100%", marginTop: 14, background: valid ? C.gold : "#2a2a2a", color: valid ? "#000" : "#555", border: "none", borderRadius: 13, padding: "17px", fontSize: 17, fontWeight: 800, cursor: valid ? "pointer" : "default", transition: "background 0.2s, color 0.2s" }}
        >
          Look Up This VIN →
        </button>
      </div>
    </div>
  );
}

// ── Results Card ─────────────────────────────────────────────────────────────

function InfoCard({ icon, title, value, note, accentColor, index }) {
  return (
    <div className="result-card print-card" style={{ background: C.card, borderRadius: 15, padding: "18px 20px", display: "flex", alignItems: "flex-start", gap: 16, boxShadow: "0 2px 10px rgba(0,0,0,0.07)", border: `1px solid ${C.border}`, animation: `fadeUp 0.35s ease ${(index || 0) * 0.045}s both` }}>
      <div style={{ width: 48, height: 48, borderRadius: 13, background: accentColor || "#e8f0fe", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 24, flexShrink: 0 }}>{icon}</div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <p style={{ fontSize: 10, fontWeight: 800, letterSpacing: 2, color: C.textLight, textTransform: "uppercase", marginBottom: 5 }}>{title}</p>
        <p style={{ fontSize: 16, fontWeight: 700, color: C.text, lineHeight: 1.35 }}>{value}</p>
        {note && <p style={{ fontSize: 12, color: C.textLight, marginTop: 5, lineHeight: 1.6 }}>{note}</p>}
      </div>
    </div>
  );
}

// ── Results Screen ───────────────────────────────────────────────────────────

function ResultsScreen({ vin, data, onBack }) {
  const oil      = getOilRec(data);
  const battery  = getBattery(data);
  const engine   = getEngine(data);
  const driveline = getDrivetrain(data);
  const isEV     = (data.fuelType || "").toLowerCase().includes("electric") || (data.fuelType || "").toLowerCase().includes("battery");
  const fullName = [data.year, data.make, data.model, data.trim].filter(Boolean).join(" ");
  const shortName = [data.year, data.make, data.model].filter(Boolean).join(" ");
  const origin   = [data.plantCity, data.plantCountry].filter(Boolean).join(", ") || "Not available";

  const cards = [
    {
      icon: "🚗",
      title: "Vehicle",
      value: fullName || "Unknown Vehicle",
      note: [data.bodyClass, data.doors ? `${data.doors}-Door` : null].filter(Boolean).join(" · ") || null,
      accentColor: "#dbeafe",
    },
    {
      icon: "⚙️",
      title: "Engine",
      value: isEV ? "Electric Motor" : engine,
      note: data.valveTrain || data.engineModel || null,
      accentColor: "#fef3c7",
    },
    {
      icon: "⛽",
      title: "Fuel Type",
      value: data.fuelType || "Not available",
      note: null,
      accentColor: "#dcfce7",
    },
    {
      icon: "🔄",
      title: "Drivetrain & Transmission",
      value: driveline,
      note: null,
      accentColor: "#ede9fe",
    },
    {
      icon: "🛢️",
      title: "Oil Recommendation",
      value: oil.type,
      note: oil.note,
      accentColor: "#fff7ed",
    },
    {
      icon: "🔋",
      title: "Battery",
      value: battery.group,
      note: battery.note,
      accentColor: "#ecfdf5",
    },
    {
      icon: "💡",
      title: "Headlight Bulbs",
      value: "Ask the parts associate",
      note: `Common types: H11, H7, H13, 9003, or LED equivalent. Give them your ${shortName || "vehicle info"} and they will pull up the exact bulb for your trim.`,
      accentColor: "#fefce8",
    },
    {
      icon: "🌧️",
      title: "Wiper Blades",
      value: "Ask the parts associate",
      note: `Driver and passenger blade sizes vary by trim. Bring this printout — staff can look up driver/passenger sizes instantly for your ${shortName || "vehicle"}.`,
      accentColor: "#e0f2fe",
    },
    {
      icon: "🌬️",
      title: "Air Filter (Engine & Cabin)",
      value: "Ask the parts associate",
      note: `Engine air filter and cabin air filter part numbers are specific to your ${data.year || ""} ${data.make || ""} ${data.model || ""} engine. Staff look these up in seconds.`,
      accentColor: "#f0fdf4",
    },
    {
      icon: "🏭",
      title: "Assembly Plant",
      value: origin,
      note: `Vehicle Identification Number: ${vin}`,
      accentColor: "#f1f5f9",
    },
  ];

  return (
    <div style={{ minHeight: "100vh", background: C.offWhite }}>
      {/* Nav bar */}
      <div className="no-print" style={{ background: C.navy, padding: "50px 18px 18px", position: "sticky", top: 0, zIndex: 10, boxShadow: "0 2px 12px rgba(0,0,0,0.3)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 14 }}>
          <button className="tap" onClick={onBack} style={{ background: "rgba(255,255,255,0.15)", border: "none", color: "#fff", borderRadius: 22, padding: "9px 18px", fontSize: 13, fontWeight: 600, cursor: "pointer", whiteSpace: "nowrap" }}>← New Search</button>
          <div style={{ flex: 1 }} />
          <button className="tap" onClick={() => window.print()} style={{ background: C.gold, border: "none", color: "#000", borderRadius: 22, padding: "9px 18px", fontSize: 13, fontWeight: 700, cursor: "pointer", display: "flex", alignItems: "center", gap: 6 }}>
            🖨️ Print
          </button>
        </div>
        <p style={{ color: "rgba(255,255,255,0.55)", fontSize: 10, letterSpacing: 2.5, textTransform: "uppercase", marginBottom: 4 }}>Vehicle Report</p>
        <h2 style={{ color: "#fff", fontSize: 21, fontWeight: 800, lineHeight: 1.25 }}>{fullName || "Unknown Vehicle"}</h2>
        <p style={{ color: "rgba(255,255,255,0.45)", fontSize: 12, marginTop: 5, fontFamily: "monospace", letterSpacing: 1.5 }}>VIN: {vin}</p>
      </div>

      {/* Print-only header */}
      <div className="print-show" style={{ display: "none", padding: "24px 24px 16px", borderBottom: "3px solid #0d2d6b", marginBottom: 8 }}>
        <h1 style={{ fontSize: 30, color: "#0d2d6b", fontWeight: 900, letterSpacing: 2 }}>READY<span style={{ color: "#e8a020" }}>VIN</span></h1>
        <h2 style={{ fontSize: 20, fontWeight: 700, color: "#1a1a2e", marginTop: 6 }}>{fullName}</h2>
        <p style={{ fontSize: 12, color: "#5a6580", marginTop: 4, fontFamily: "monospace", letterSpacing: 1 }}>VIN: {vin}</p>
        <p style={{ fontSize: 11, color: "#999", marginTop: 4 }}>Printed from ReadyVIN — show this at the parts counter</p>
      </div>

      <div style={{ padding: "18px 16px 48px", display: "flex", flexDirection: "column", gap: 10 }}>
        {cards.map((card, i) => (
          <InfoCard key={i} {...card} index={i} />
        ))}

        {/* Disclaimer */}
        <div style={{ background: "#fffbeb", borderRadius: 14, padding: "16px 20px", border: "1px solid #fde68a", marginTop: 6 }}>
          <p style={{ fontSize: 12, color: "#92400e", lineHeight: 1.75 }}>
            <strong>Important:</strong> Oil type is a year/fuel-based recommendation — always confirm on the oil cap or in your owner's manual.
            Wiper, battery, headlight, and filter sizes vary by trim — show this printout at the parts counter and staff will pull up exact part numbers using your VIN.
          </p>
        </div>

        {/* Footer */}
        <p className="no-print" style={{ textAlign: "center", fontSize: 11, color: "#bbb", marginTop: 4, lineHeight: 1.7 }}>
          Vehicle data: NHTSA (National Highway Traffic Safety Administration)<br />
          Free government VIN database — no account needed
        </p>
      </div>
    </div>
  );
}

// ── Loading Screen ───────────────────────────────────────────────────────────

function LoadingScreen({ vin }) {
  return (
    <div style={{ minHeight: "100vh", background: `linear-gradient(160deg, ${C.navy} 0%, #1a4fbb 100%)`, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 22, padding: 40 }}>
      <div style={{ width: 54, height: 54, border: "4px solid rgba(255,255,255,0.2)", borderTop: `4px solid ${C.gold}`, borderRadius: "50%", animation: "spin 0.9s linear infinite" }} />
      <p style={{ color: "#fff", fontSize: 20, fontWeight: 700 }}>Looking up your VIN…</p>
      <p style={{ color: "rgba(255,255,255,0.5)", fontSize: 13, fontFamily: "monospace", letterSpacing: 1.5 }}>{vin}</p>
      <p style={{ color: "rgba(255,255,255,0.4)", fontSize: 13, textAlign: "center", maxWidth: 280, lineHeight: 1.7 }}>Checking NHTSA vehicle database…</p>
    </div>
  );
}

// ── Landing Page ─────────────────────────────────────────────────────────────

function LandingPage({ onStart }) {
  const features = [
    { icon: "🚗", title: "Year, Make & Model", desc: "Instantly identify your exact vehicle including trim and body style." },
    { icon: "⚙️", title: "Engine Details", desc: "Displacement, cylinders, horsepower, turbo — everything about what's under the hood." },
    { icon: "🛢️", title: "Oil Type", desc: "Get the right oil grade for your engine year and type — no more guessing." },
    { icon: "🔋", title: "Battery Guidance", desc: "Know your battery group size before you walk in the door." },
    { icon: "💡", title: "Headlight Bulbs", desc: "Reference card for headlight, brake, and turn-signal bulb types." },
    { icon: "🌧️", title: "Wiper Blade Sizes", desc: "Driver and passenger blade lengths — stop buying the wrong size." },
    { icon: "🌬️", title: "Air Filter Info", desc: "Engine and cabin air filter details for your exact vehicle." },
    { icon: "🖨️", title: "Printable Report", desc: "One tap to print a clean report and hand it to any parts store associate." },
    { icon: "📷", title: "Camera Scan", desc: "Photograph your VIN sticker — no typing, no squinting, no mistakes." },
  ];

  const steps = [
    { num: "1", icon: "🔍", title: "Enter or Photograph Your VIN", desc: "Type your 17-character VIN into the search bar, paste it from your registration, or use your phone camera to photograph the VIN sticker on your dashboard or door jamb." },
    { num: "2", icon: "⚡", title: "We Decode It Instantly", desc: "ReadyVIN checks the free U.S. government NHTSA vehicle database and pulls your car's full profile — make, model, engine, drivetrain, and more — in seconds." },
    { num: "3", icon: "📋", title: "Get Your Printable Report", desc: "Review your 10 essential maintenance facts on screen, then hit Print to take a clean, easy-to-read report to AutoZone, O'Reilly, NAPA, or any parts store." },
  ];

  const personas = [
    { icon: "👴", title: "First Time at the Parts Store?", desc: "No need to know your car inside out. Just scan your VIN and walk in with the printout — the staff will take it from there." },
    { icon: "👩‍👧", title: "New Car Owner", desc: "Just bought a used car and have no idea what it needs? Your VIN tells us everything about what that car uses for oil, filters, and more." },
    { icon: "🔧", title: "DIY Mechanic", desc: "Skip the parts catalog search. Get the specs you need in one place and get to work faster." },
    { icon: "👨‍👩‍👧", title: "Family Fleet Manager", desc: "Multiple vehicles in the household? Look up each one, save the results, and always know what each car needs." },
  ];

  return (
    <div style={{ minHeight: "100vh", background: "#fff", overflowX: "hidden" }}>

      {/* ── Nav ── */}
      <nav style={{ position: "sticky", top: 0, zIndex: 50, background: "rgba(255,255,255,0.96)", backdropFilter: "blur(10px)", borderBottom: "1px solid #e8edf5", padding: "0 24px" }}>
        <div style={{ maxWidth: 1000, margin: "0 auto", display: "flex", alignItems: "center", justifyContent: "space-between", height: 60 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <div style={{ width: 34, height: 34, borderRadius: 9, background: C.navy, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 16 }}>🔍</div>
            <span style={{ fontSize: 18, fontWeight: 900, color: C.navy, letterSpacing: 1.5 }}>READY<span style={{ color: C.gold }}>VIN</span></span>
          </div>
          <button className="tap lp-btn-primary" onClick={onStart} style={{ background: C.gold, color: "#000", border: "none", borderRadius: 22, padding: "9px 22px", fontSize: 13, fontWeight: 800, cursor: "pointer", boxShadow: "0 4px 14px rgba(232,160,32,0.35)" }}>
            Look Up My Car →
          </button>
        </div>
      </nav>

      {/* ── Hero ── */}
      <div style={{ background: `linear-gradient(150deg, ${C.navy} 0%, #1638a0 55%, #2563eb 100%)`, padding: "72px 24px 80px", textAlign: "center", position: "relative", overflow: "hidden" }}>
        {/* Background decoration */}
        <div style={{ position: "absolute", top: -60, right: -60, width: 320, height: 320, borderRadius: "50%", background: "rgba(232,160,32,0.08)", pointerEvents: "none" }} />
        <div style={{ position: "absolute", bottom: -80, left: -80, width: 400, height: 400, borderRadius: "50%", background: "rgba(255,255,255,0.04)", pointerEvents: "none" }} />

        <div className="hero-inner" style={{ maxWidth: 680, margin: "0 auto", position: "relative" }}>
          {/* Badge */}
          <div style={{ display: "inline-flex", alignItems: "center", gap: 7, background: "rgba(232,160,32,0.18)", border: "1px solid rgba(232,160,32,0.4)", borderRadius: 32, padding: "6px 16px", marginBottom: 28 }}>
            <span style={{ fontSize: 14 }}>🇺🇸</span>
            <span style={{ fontSize: 12, color: C.gold, fontWeight: 700, letterSpacing: 1 }}>Powered by free U.S. government data</span>
          </div>

          <h1 style={{ color: "#fff", fontSize: "clamp(32px, 8vw, 58px)", fontWeight: 900, lineHeight: 1.1, letterSpacing: -0.5, marginBottom: 22 }}>
            Know Your Car's<br /><span style={{ color: C.gold }}>Essentials</span> — In Seconds
          </h1>

          <p style={{ color: "rgba(255,255,255,0.75)", fontSize: "clamp(15px, 3.5vw, 19px)", lineHeight: 1.7, marginBottom: 40, maxWidth: 520, margin: "0 auto 40px" }}>
            Scan or enter your VIN number to get a complete maintenance reference card — oil type, battery, wipers, headlights, and more. Print it and take it to any auto parts store.
          </p>

          <div className="hero-btns" style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 14 }}>
            <button className="tap lp-btn-primary" onClick={onStart} style={{ background: C.gold, color: "#000", border: "none", borderRadius: 14, padding: "17px 42px", fontSize: 18, fontWeight: 900, cursor: "pointer", boxShadow: "0 6px 24px rgba(232,160,32,0.4)", letterSpacing: 0.3 }}>
              Look Up My Car — It's Free
            </button>
            <button className="tap lp-btn-ghost" onClick={onStart} style={{ background: "rgba(255,255,255,0.12)", color: "#fff", border: "1px solid rgba(255,255,255,0.25)", borderRadius: 14, padding: "14px 32px", fontSize: 15, fontWeight: 600, cursor: "pointer" }}>
              📷 Scan VIN with Camera
            </button>
          </div>

          <p style={{ color: "rgba(255,255,255,0.38)", fontSize: 12, marginTop: 22, letterSpacing: 0.5 }}>
            No sign-up · No account · No cost · Works on any phone or computer
          </p>
        </div>
      </div>

      {/* ── Problem strip ── */}
      <div style={{ background: "#1a1a2e", padding: "36px 24px" }}>
        <div style={{ maxWidth: 900, margin: "0 auto", display: "flex", flexWrap: "wrap", justifyContent: "center", gap: 12 }}>
          {[
            { q: "Wrong wiper size again?", emoji: "😩" },
            { q: "Which oil goes in this car?", emoji: "🤔" },
            { q: "What battery does it take?", emoji: "😅" },
            { q: "Which headlight bulb fits?", emoji: "💭" },
          ].map((item, i) => (
            <div key={i} style={{ background: "rgba(255,255,255,0.07)", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 32, padding: "10px 20px", display: "flex", alignItems: "center", gap: 9 }}>
              <span style={{ fontSize: 20 }}>{item.emoji}</span>
              <span style={{ color: "rgba(255,255,255,0.75)", fontSize: 14, fontWeight: 500 }}>{item.q}</span>
            </div>
          ))}
        </div>
        <p style={{ textAlign: "center", color: C.gold, fontWeight: 800, fontSize: 17, marginTop: 18, letterSpacing: 0.3 }}>
          ReadyVIN answers all of these — instantly, from your VIN.
        </p>
      </div>

      {/* ── How It Works ── */}
      <div className="lp-section" style={{ maxWidth: 900, margin: "0 auto", padding: "72px 24px" }}>
        <div style={{ textAlign: "center", marginBottom: 52 }}>
          <p style={{ fontSize: 11, fontWeight: 800, letterSpacing: 3, color: C.gold, textTransform: "uppercase", marginBottom: 10 }}>Simple as 1 · 2 · 3</p>
          <h2 style={{ fontSize: "clamp(26px, 5vw, 40px)", fontWeight: 900, color: C.navy, lineHeight: 1.2 }}>How ReadyVIN Works</h2>
        </div>
        <div className="step-row" style={{ display: "flex", flexDirection: "column", gap: 32 }}>
          {steps.map((step, i) => (
            <div key={i} style={{ display: "flex", gap: 24, alignItems: "flex-start" }}>
              <div style={{ flexShrink: 0, display: "flex", flexDirection: "column", alignItems: "center" }}>
                <div style={{ width: 56, height: 56, borderRadius: "50%", background: C.navy, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 26, boxShadow: "0 4px 16px rgba(13,45,107,0.25)" }}>{step.icon}</div>
                {i < steps.length - 1 && <div style={{ width: 2, height: 40, background: "linear-gradient(#0d2d6b22, transparent)", marginTop: 8 }} />}
              </div>
              <div style={{ paddingTop: 10 }}>
                <div style={{ display: "inline-block", background: "#e8f0fe", color: C.navy, fontSize: 11, fontWeight: 800, letterSpacing: 1.5, padding: "3px 10px", borderRadius: 32, marginBottom: 8 }}>STEP {step.num}</div>
                <h3 style={{ fontSize: 20, fontWeight: 800, color: C.navy, marginBottom: 8 }}>{step.title}</h3>
                <p style={{ fontSize: 15, color: C.textLight, lineHeight: 1.7 }}>{step.desc}</p>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* ── Features grid ── */}
      <div style={{ background: C.offWhite, padding: "72px 24px" }}>
        <div style={{ maxWidth: 960, margin: "0 auto" }}>
          <div style={{ textAlign: "center", marginBottom: 48 }}>
            <p style={{ fontSize: 11, fontWeight: 800, letterSpacing: 3, color: C.gold, textTransform: "uppercase", marginBottom: 10 }}>Everything in one report</p>
            <h2 style={{ fontSize: "clamp(26px, 5vw, 40px)", fontWeight: 900, color: C.navy, lineHeight: 1.2 }}>10 Essential Facts<br />About Your Car</h2>
            <p style={{ color: C.textLight, fontSize: 16, marginTop: 14, maxWidth: 520, margin: "14px auto 0" }}>Everything a parts store associate needs to pull the right part for your vehicle — on one printable card.</p>
          </div>
          <div className="feat-grid" style={{ display: "grid", gridTemplateColumns: "1fr", gap: 14 }}>
            {features.map((f, i) => (
              <div key={i} className="feature-card" style={{ background: "#fff", borderRadius: 16, padding: "22px 22px", display: "flex", alignItems: "flex-start", gap: 16, boxShadow: "0 2px 10px rgba(0,0,0,0.06)", border: `1px solid ${C.border}` }}>
                <div style={{ width: 50, height: 50, borderRadius: 14, background: "#e8f0fe", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 24, flexShrink: 0 }}>{f.icon}</div>
                <div>
                  <p style={{ fontWeight: 800, fontSize: 16, color: C.navy, marginBottom: 5 }}>{f.title}</p>
                  <p style={{ fontSize: 14, color: C.textLight, lineHeight: 1.6 }}>{f.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* ── Sample report preview ── */}
      <div style={{ background: C.navy, padding: "72px 24px" }}>
        <div style={{ maxWidth: 700, margin: "0 auto", textAlign: "center" }}>
          <p style={{ fontSize: 11, fontWeight: 800, letterSpacing: 3, color: C.gold, textTransform: "uppercase", marginBottom: 10 }}>See It in Action</p>
          <h2 style={{ fontSize: "clamp(24px, 5vw, 36px)", fontWeight: 900, color: "#fff", marginBottom: 16, lineHeight: 1.2 }}>Sample Vehicle Report</h2>
          <p style={{ color: "rgba(255,255,255,0.6)", fontSize: 15, marginBottom: 36 }}>Here's what a typical ReadyVIN lookup looks like — clean, clear, and printable.</p>

          {/* Mock report card */}
          <div style={{ background: "#fff", borderRadius: 20, overflow: "hidden", textAlign: "left", boxShadow: "0 20px 60px rgba(0,0,0,0.4)" }}>
            {/* Mock nav bar */}
            <div style={{ background: C.navy, padding: "16px 20px" }}>
              <p style={{ color: "rgba(255,255,255,0.5)", fontSize: 10, letterSpacing: 2, textTransform: "uppercase", marginBottom: 3 }}>Vehicle Report</p>
              <p style={{ color: "#fff", fontWeight: 800, fontSize: 17 }}>2018 Toyota Camry LE</p>
              <p style={{ color: "rgba(255,255,255,0.4)", fontSize: 11, fontFamily: "monospace", marginTop: 3, letterSpacing: 1 }}>VIN: 4T1B11HK0JU000001</p>
            </div>
            <div style={{ padding: "16px 16px", display: "flex", flexDirection: "column", gap: 10 }}>
              {[
                { icon: "⚙️", label: "Engine", val: "2.5L 4-Cylinder · 203 HP", bg: "#fef3c7" },
                { icon: "⛽", label: "Fuel Type", val: "Gasoline", bg: "#dcfce7" },
                { icon: "🛢️", label: "Oil Recommendation", val: "0W-20 Full Synthetic", bg: "#fff7ed" },
                { icon: "🔋", label: "Battery", val: "Commonly Group 24F or Group 35", bg: "#ecfdf5" },
                { icon: "🌧️", label: "Wiper Blades", val: "Ask the parts associate", bg: "#e0f2fe" },
              ].map((row, i) => (
                <div key={i} style={{ display: "flex", alignItems: "center", gap: 14, background: "#f8fafc", borderRadius: 12, padding: "13px 14px", border: "1px solid #eef" }}>
                  <div style={{ width: 40, height: 40, borderRadius: 11, background: row.bg, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 20, flexShrink: 0 }}>{row.icon}</div>
                  <div>
                    <p style={{ fontSize: 10, fontWeight: 700, color: "#888", letterSpacing: 1.5, textTransform: "uppercase", marginBottom: 2 }}>{row.label}</p>
                    <p style={{ fontSize: 14, fontWeight: 700, color: C.navy }}>{row.val}</p>
                  </div>
                </div>
              ))}
              <div style={{ background: "#fffbeb", borderRadius: 10, padding: "12px 14px", border: "1px solid #fde68a" }}>
                <p style={{ fontSize: 11, color: "#92400e" }}>+ 5 more facts including headlights, air filter, drivetrain, body style, and assembly origin</p>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ── Who it's for ── */}
      <div className="lp-section" style={{ maxWidth: 960, margin: "0 auto", padding: "72px 24px" }}>
        <div style={{ textAlign: "center", marginBottom: 48 }}>
          <p style={{ fontSize: 11, fontWeight: 800, letterSpacing: 3, color: C.gold, textTransform: "uppercase", marginBottom: 10 }}>For everyone</p>
          <h2 style={{ fontSize: "clamp(26px, 5vw, 40px)", fontWeight: 900, color: C.navy, lineHeight: 1.2 }}>You Don't Need to Know<br />Anything About Cars</h2>
          <p style={{ color: C.textLight, fontSize: 16, marginTop: 14, maxWidth: 480, margin: "14px auto 0", lineHeight: 1.7 }}>ReadyVIN was built for everyday people who just want the right parts without the hassle.</p>
        </div>
        <div className="feat-grid" style={{ display: "grid", gridTemplateColumns: "1fr", gap: 14 }}>
          {personas.map((p, i) => (
            <div key={i} className="feature-card" style={{ background: "#fff", borderRadius: 16, padding: "24px 22px", boxShadow: "0 2px 10px rgba(0,0,0,0.06)", border: `1px solid ${C.border}` }}>
              <div style={{ fontSize: 38, marginBottom: 12 }}>{p.icon}</div>
              <p style={{ fontWeight: 800, fontSize: 17, color: C.navy, marginBottom: 8 }}>{p.title}</p>
              <p style={{ fontSize: 14, color: C.textLight, lineHeight: 1.7 }}>{p.desc}</p>
            </div>
          ))}
        </div>
      </div>

      {/* ── Trust strip ── */}
      <div style={{ background: "#f8fafc", borderTop: `1px solid ${C.border}`, borderBottom: `1px solid ${C.border}`, padding: "36px 24px" }}>
        <div style={{ maxWidth: 840, margin: "0 auto", display: "flex", flexWrap: "wrap", justifyContent: "center", gap: 32 }}>
          {[
            { icon: "🇺🇸", label: "Official U.S. Government Data", sub: "Powered by NHTSA vPIC database" },
            { icon: "🔒", label: "No Account Required", sub: "No sign-up, no email, no password" },
            { icon: "💸", label: "Completely Free", sub: "No hidden fees, no subscription" },
            { icon: "📱", label: "Works on Any Device", sub: "Phone, tablet, or computer" },
          ].map((t, i) => (
            <div key={i} style={{ textAlign: "center", minWidth: 160, maxWidth: 200 }}>
              <div style={{ fontSize: 32, marginBottom: 8 }}>{t.icon}</div>
              <p style={{ fontWeight: 800, fontSize: 14, color: C.navy, marginBottom: 4 }}>{t.label}</p>
              <p style={{ fontSize: 12, color: C.textLight }}>{t.sub}</p>
            </div>
          ))}
        </div>
      </div>

      {/* ── Final CTA ── */}
      <div style={{ background: `linear-gradient(150deg, ${C.navy} 0%, #2563eb 100%)`, padding: "80px 24px", textAlign: "center" }}>
        <div style={{ maxWidth: 560, margin: "0 auto" }}>
          <div style={{ width: 70, height: 70, borderRadius: 20, background: C.gold, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 34, margin: "0 auto 24px", animation: "floatUp 3s ease-in-out infinite", boxShadow: "0 8px 28px rgba(232,160,32,0.4)" }}>🔍</div>
          <h2 style={{ color: "#fff", fontSize: "clamp(28px, 6vw, 44px)", fontWeight: 900, lineHeight: 1.2, marginBottom: 16 }}>
            Ready to Look Up<br />Your Car?
          </h2>
          <p style={{ color: "rgba(255,255,255,0.7)", fontSize: 17, lineHeight: 1.7, marginBottom: 36 }}>
            It takes less than 30 seconds. Enter your VIN or photograph it with your camera — no account, no cost, no hassle.
          </p>
          <button className="tap lp-btn-primary" onClick={onStart} style={{ background: C.gold, color: "#000", border: "none", borderRadius: 14, padding: "18px 46px", fontSize: 19, fontWeight: 900, cursor: "pointer", boxShadow: "0 8px 28px rgba(232,160,32,0.4)", letterSpacing: 0.3, display: "inline-block" }}>
            Get Started Free →
          </button>
          <p style={{ color: "rgba(255,255,255,0.35)", fontSize: 12, marginTop: 16 }}>No sign-up required</p>
        </div>
      </div>

      {/* ── Footer ── */}
      <footer style={{ background: "#0a1628", padding: "36px 24px", textAlign: "center" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 10, marginBottom: 12 }}>
          <div style={{ width: 30, height: 30, borderRadius: 8, background: C.navy, border: "1px solid #223", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 14 }}>🔍</div>
          <span style={{ fontSize: 16, fontWeight: 900, color: "#fff", letterSpacing: 1.5 }}>READY<span style={{ color: C.gold }}>VIN</span></span>
        </div>
        <p style={{ color: "rgba(255,255,255,0.35)", fontSize: 13, lineHeight: 1.7, maxWidth: 420, margin: "0 auto 10px" }}>
          Vehicle data provided by the National Highway Traffic Safety Administration (NHTSA). Maintenance recommendations are general guidelines — always verify with your owner's manual.
        </p>
        <p style={{ color: "rgba(255,255,255,0.2)", fontSize: 11 }}>© {new Date().getFullYear()} ReadyVIN · Free vehicle lookup tool</p>
      </footer>
    </div>
  );
}

// ── Home Screen ──────────────────────────────────────────────────────────────

function HomeScreen({ onSearch, onCamera, recentVins }) {
  const [vin, setVin] = useState("");
  const [focused, setFocused] = useState(false);
  const valid = isValidVin(vin);

  const handleInput = e => {
    setVin(e.target.value.toUpperCase().replace(/[^A-HJ-NPR-Z0-9\s]/gi, "").slice(0, 17));
  };

  const submit = () => valid && onSearch(vin.replace(/\s/g, ""));

  return (
    <div style={{ minHeight: "100vh", background: C.offWhite, display: "flex", flexDirection: "column" }}>
      {/* Hero */}
      <div style={{ background: `linear-gradient(160deg, ${C.navy} 0%, #1a4fbb 100%)`, padding: "60px 24px 52px", textAlign: "center" }}>
        {/* Logo */}
        <div style={{ width: 74, height: 74, borderRadius: 22, background: C.gold, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 36, margin: "0 auto 22px", boxShadow: "0 8px 28px rgba(0,0,0,0.3)" }}>🔍</div>
        <h1 style={{ color: "#fff", fontSize: 38, fontWeight: 900, letterSpacing: 2.5, marginBottom: 6 }}>
          READY<span style={{ color: C.gold }}>VIN</span>
        </h1>
        <p style={{ color: "rgba(255,255,255,0.68)", fontSize: 14, letterSpacing: 0.5, marginBottom: 36 }}>
          Scan or enter your VIN — get your car's essentials
        </p>

        {/* Search bar */}
        <div style={{ background: "#fff", borderRadius: 18, padding: "6px 6px 6px 20px", display: "flex", alignItems: "center", gap: 8, boxShadow: focused ? `0 0 0 3px ${C.gold}88` : "0 6px 24px rgba(0,0,0,0.22)", transition: "box-shadow 0.2s", maxWidth: 500, margin: "0 auto" }}>
          <input
            value={vin}
            onChange={handleInput}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onKeyDown={e => e.key === "Enter" && submit()}
            placeholder="Paste or type your VIN here…"
            maxLength={17}
            style={{ flex: 1, border: "none", outline: "none", fontSize: 16, fontFamily: "monospace", letterSpacing: 2, color: C.text, background: "transparent", minWidth: 0, padding: "8px 0" }}
          />
          <button
            className="tap"
            onClick={submit}
            disabled={!valid}
            style={{ background: valid ? C.gold : "#e8edf5", color: valid ? "#000" : "#aab", border: "none", borderRadius: 13, padding: "13px 22px", fontWeight: 800, fontSize: 14, cursor: valid ? "pointer" : "default", whiteSpace: "nowrap", transition: "background 0.2s, color 0.2s", flexShrink: 0 }}
          >
            Search →
          </button>
        </div>

        <p style={{ color: valid ? "#80ffaa" : "rgba(255,255,255,0.42)", fontSize: 11, marginTop: 10, letterSpacing: 1, transition: "color 0.2s" }}>
          {valid
            ? "✓ Valid VIN — tap Search"
            : vin.length > 0
              ? `${vin.length} of 17 characters entered`
              : "VIN is 17 characters — found on your dashboard or door jamb"}
        </p>

        {/* Camera button */}
        <button
          className="tap no-print"
          onClick={onCamera}
          style={{ marginTop: 20, background: "rgba(255,255,255,0.14)", border: "1px solid rgba(255,255,255,0.3)", color: "#fff", borderRadius: 32, padding: "13px 30px", fontSize: 14, fontWeight: 600, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 10, backdropFilter: "blur(4px)" }}
        >
          📷 Photograph My VIN
        </button>
      </div>

      {/* Body */}
      <div style={{ flex: 1, padding: "26px 18px 50px" }}>

        {/* Where is my VIN */}
        <div style={{ background: C.card, borderRadius: 18, padding: "20px 20px", marginBottom: 20, boxShadow: "0 2px 10px rgba(0,0,0,0.06)", border: `1px solid ${C.border}` }}>
          <p style={{ fontSize: 11, fontWeight: 800, letterSpacing: 2, color: C.textLight, textTransform: "uppercase", marginBottom: 14 }}>Where Is My VIN?</p>
          {[
            { icon: "🚗", text: "Dashboard — driver's side, visible through the windshield from outside" },
            { icon: "🚪", text: "Driver's door jamb — open the door, look at the post/pillar" },
            { icon: "📄", text: "Vehicle registration card or title document" },
            { icon: "🛡️", text: "Insurance card or insurance policy documents" },
          ].map((item, i) => (
            <div key={i} style={{ display: "flex", alignItems: "flex-start", gap: 13, padding: "10px 0", borderTop: i > 0 ? `1px solid ${C.border}` : "none" }}>
              <span style={{ fontSize: 20, flexShrink: 0, marginTop: 1 }}>{item.icon}</span>
              <p style={{ fontSize: 14, color: C.text, lineHeight: 1.55 }}>{item.text}</p>
            </div>
          ))}
        </div>

        {/* What you'll get */}
        <div style={{ background: C.card, borderRadius: 18, padding: "20px 20px", marginBottom: 20, boxShadow: "0 2px 10px rgba(0,0,0,0.06)", border: `1px solid ${C.border}` }}>
          <p style={{ fontSize: 11, fontWeight: 800, letterSpacing: 2, color: C.textLight, textTransform: "uppercase", marginBottom: 14 }}>What You'll Get</p>
          {[
            "Year, Make, Model & Trim",
            "Engine size, cylinders, and horsepower",
            "Fuel type and drivetrain",
            "Oil type recommendation",
            "Battery group size guidance",
            "Headlight bulb type reference",
            "Wiper blade size reference",
            "Air filter information",
            "Where your vehicle was assembled",
            "Printable report to take to AutoZone, O'Reilly, or any parts store",
          ].map((item, i) => (
            <div key={i} style={{ display: "flex", alignItems: "flex-start", gap: 12, padding: "8px 0", borderTop: i > 0 ? `1px solid ${C.border}` : "none" }}>
              <span style={{ color: C.gold, fontSize: 16, flexShrink: 0, marginTop: 1, fontWeight: 900 }}>✓</span>
              <p style={{ fontSize: 13, color: C.text, lineHeight: 1.5 }}>{item}</p>
            </div>
          ))}
        </div>

        {/* Recent lookups */}
        {recentVins.length > 0 && (
          <div style={{ marginBottom: 20 }}>
            <p style={{ fontSize: 11, fontWeight: 800, letterSpacing: 2, color: C.textLight, textTransform: "uppercase", marginBottom: 10 }}>Recent Lookups</p>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {recentVins.map((item, i) => (
                <div key={i} className="tap" onClick={() => onSearch(item.vin)} style={{ background: C.card, borderRadius: 13, padding: "14px 16px", display: "flex", alignItems: "center", gap: 12, cursor: "pointer", boxShadow: "0 2px 8px rgba(0,0,0,0.05)", border: `1px solid ${C.border}` }}>
                  <span style={{ fontSize: 24 }}>🚗</span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <p style={{ fontWeight: 700, fontSize: 14, color: C.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{item.name || item.vin}</p>
                    <p style={{ fontSize: 11, color: C.textLight, fontFamily: "monospace", marginTop: 2, letterSpacing: 1 }}>{item.vin}</p>
                  </div>
                  <span style={{ color: C.textLight, fontSize: 20 }}>›</span>
                </div>
              ))}
            </div>
          </div>
        )}

        <p style={{ textAlign: "center", fontSize: 12, color: "#bbb", lineHeight: 1.8 }}>
          Vehicle data provided by the NHTSA (National Highway<br />Traffic Safety Administration) — free U.S. government database
        </p>
      </div>
    </div>
  );
}

// ── App Root ─────────────────────────────────────────────────────────────────

export default function App() {
  const [screen, setScreen] = useState("landing"); // landing | home | camera | preview | loading | results | error
  const [vin, setVin] = useState("");
  const [photoUrl, setPhotoUrl] = useState(null);
  const [vehicleData, setVehicleData] = useState(null);
  const [errorMsg, setErrorMsg] = useState("");
  const [recentVins, setRecentVins] = useState(() => {
    try { return JSON.parse(localStorage.getItem("readyvin_recent") || "[]"); } catch { return []; }
  });

  const saveRecent = (v, name) => {
    setRecentVins(prev => {
      const list = [{ vin: v, name }, ...prev.filter(x => x.vin !== v)].slice(0, 5);
      localStorage.setItem("readyvin_recent", JSON.stringify(list));
      return list;
    });
  };

  const lookupVin = useCallback(async (rawVin) => {
    const cleanVin = rawVin.replace(/\s/g, "").toUpperCase();
    setVin(cleanVin);
    setScreen("loading");
    try {
      const res = await fetch(`${NHTSA_URL}/${cleanVin}?format=json`);
      if (!res.ok) throw new Error("Network error — please check your connection.");
      const json = await res.json();
      const results = json.Results || [];
      const parsed = parseNHTSA(results);
      if (!parsed.make && !parsed.model && !parsed.year) {
        throw new Error("No vehicle found for this VIN. Please double-check the number and try again.");
      }
      setVehicleData(parsed);
      const name = [parsed.year, parsed.make, parsed.model].filter(Boolean).join(" ");
      saveRecent(cleanVin, name);
      setScreen("results");
    } catch (e) {
      setErrorMsg(e.message || "Could not look up VIN. Please check your connection and try again.");
      setScreen("error");
    }
  }, []); // eslint-disable-line

  if (screen === "landing") {
    return <LandingPage onStart={() => setScreen("home")} />;
  }

  if (screen === "camera") {
    return (
      <CameraScreen
        onCapture={url => { setPhotoUrl(url); setScreen("preview"); }}
        onBack={() => setScreen("home")}
      />
    );
  }

  if (screen === "preview") {
    return (
      <PhotoPreview
        photoUrl={photoUrl}
        onRetake={() => setScreen("camera")}
        onLookup={v => lookupVin(v)}
      />
    );
  }

  if (screen === "loading") {
    return <LoadingScreen vin={vin} />;
  }

  if (screen === "results" && vehicleData) {
    return <ResultsScreen vin={vin} data={vehicleData} onBack={() => setScreen("landing")} />;
  }

  if (screen === "error") {
    return (
      <div style={{ minHeight: "100vh", background: `linear-gradient(160deg, ${C.navy} 0%, #1a4fbb 100%)`, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: 40, gap: 22, textAlign: "center" }}>
        <div style={{ fontSize: 60 }}>⚠️</div>
        <h2 style={{ color: "#fff", fontSize: 22, fontWeight: 800 }}>VIN Not Found</h2>
        <p style={{ color: "rgba(255,255,255,0.65)", fontSize: 15, lineHeight: 1.75, maxWidth: 320 }}>{errorMsg}</p>
        <button className="tap" onClick={() => setScreen("landing")} style={{ background: C.gold, color: "#000", border: "none", borderRadius: 13, padding: "16px 36px", fontSize: 17, fontWeight: 800, cursor: "pointer" }}>← Try Again</button>
      </div>
    );
  }

  return (
    <HomeScreen
      onSearch={lookupVin}
      onCamera={() => setScreen("camera")}
      recentVins={recentVins}
    />
  );
}
