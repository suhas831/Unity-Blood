// ---------- tiny helpers ----------
function val(id) {
  const el = document.getElementById(id);
  return el ? el.value.trim() : "";
}

async function postJSON(url, payload) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  const ct = res.headers.get("content-type") || "";
  if (!ct.includes("application/json")) {
    const text = await res.text();
    throw new Error(`Server returned non-JSON (${res.status}): ${text.slice(0, 200)}`);
  }

  const data = await res.json();
  if (!data.ok) throw new Error(data.error || "Unknown error");
  return data;
}

function show(el) { if (el) el.style.display = "block"; }
function hide(el) { if (el) el.style.display = "none"; }

// ---------- Supabase (same keys as your dashboard.js) ----------
const SUPABASE_URL = "https://bufydbaxmjnzeywusbap.supabase.co";
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJ1ZnlkYmF4bWpuemV5d3VzYmFwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NTc3NDgwNDAsImV4cCI6MjA3MzMyNDA0MH0.xT3Z4UrpvsQ8zC0fE_oEziAXbq4I7pY4eIYkxE4BwBY";
let supabaseClient = null;

async function initSupabase() {
  if (window.supabase) {
    supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
    return;
  }
  await new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2";
    s.onload = resolve;
    s.onerror = reject;
    document.head.appendChild(s);
  });
  supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
}


// ---------- tiny helpers ----------
function val(id){ const el = document.getElementById(id); return el ? el.value.trim() : ""; }

async function postJSON(url, payload){
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });

  const ct = res.headers.get("content-type") || "";
  if (!ct.includes("application/json")) {
    const text = await res.text();
    throw new Error(`Server returned non-JSON (${res.status}): ${text.slice(0, 200)}`);
  }

  const data = await res.json();
  if (!data.ok) throw new Error(data.error || "Unknown error");
  return data;
}

function show(el){ if (el) el.style.display = "block"; }
function hide(el){ if (el) el.style.display = "none"; }

// ---------- eligibility state ----------
/** @type {{checked: boolean, eligible: boolean|null, reasons: string[], next: string|null}} */
let elig = { checked: false, eligible: null, reasons: [], next: null };

// ---------- form gating ----------
/** very permissive but practical email check */
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** “+” optional, then digits/space/().- at least 7 chars */
const PHONE_RE = /^\+?[\d\s().-]{7,}$/;

/** Validate the donor form */
function formIsValid() {
  /** @type {HTMLFormElement|null} */
  const form = document.getElementById("donorForm");
  if (!form) return false;
  if (!form.checkValidity()) return false; // HTML5 required/min/pattern

  if (!EMAIL_RE.test(val("dEmail"))) return false;
  if (!PHONE_RE.test(val("dPhone"))) return false;

  return true;
}


function updateButtonState() {
  const btn = document.getElementById("btnAvailable");
  if (!btn) return;
  if (elig.checked && elig.eligible && formIsValid()) {
    btn.removeAttribute("disabled");
  } else {
    btn.setAttribute("disabled","true");
  }
}

// ---------- eligibility API ----------
async function checkEligibility(payload){
  const res = await fetch('/api/eligibility', {
    method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(payload)
  });
  const data = await res.json();
  if (!data.ok) throw new Error("Eligibility API error");
  elig.checked = true;
  elig.eligible = !!data.eligible;
  elig.reasons = data.reasons || [];
  elig.next = data.next_eligible_date || null;
  return data;
}
function paintEligBadge(){
  const b = document.getElementById('eligBadge');
  if (!b) return;
  if (!elig.checked){
    b.style.display='none';
    updateButtonState();
    return;
  }
  b.style.display='inline-block';
  if (elig.eligible){
    b.textContent = 'Eligible';
    b.style.background = 'rgba(40,167,69,.18)';
    b.style.color = '#48d089';
    b.style.border = '1px solid rgba(40,167,69,.35)';
  } else {
    b.textContent = 'Not eligible';
    b.style.background = 'rgba(255,45,85,.15)';
    b.style.color = '#ff8aa0';
    b.style.border = '1px solid rgba(255,45,85,.35)';
  }
  updateButtonState();
}

// ---------- city → coordinates (DC, NC, NY, MD) ----------
const CITY_COORDS = {
  // District of Columbia
  "washington, dc": [38.9072,-77.0369], "washington dc": [38.9072,-77.0369],

  // North Carolina (sample major/med cities)
  "charlotte, nc":[35.2271,-80.8431], "raleigh, nc":[35.7796,-78.6382], "greensboro, nc":[36.0726,-79.7920],
  "durham, nc":[35.9940,-78.8986], "winston-salem, nc":[36.0999,-80.2442], "fayetteville, nc":[35.0527,-78.8784],
  "cary, nc":[35.7915,-78.7811], "wilmington, nc":[34.2257,-77.9447], "high point, nc":[35.9557,-80.0053],
  "asheville, nc":[35.5951,-82.5515], "greenville, nc":[35.6127,-77.3664], "concord, nc":[35.4088,-80.5795],
  "gastonia, nc":[35.2621,-81.1873], "jacksonville, nc":[34.7541,-77.4302], "chapel hill, nc":[35.9132,-79.0558],
  "rocky mount, nc":[35.9382,-77.7905], "huntersville, nc":[35.4107,-80.8428], "apex, nc":[35.7327,-78.8503],
  "hickory, nc":[35.7345,-81.3444], "boone, nc":[36.2168,-81.6746], "new bern, nc":[35.1085,-77.0441],
  "goldsboro, nc":[35.3849,-77.9928], "mooresville, nc":[35.5849,-80.8101],

  // New York (sample)
  "new york, ny":[40.7128,-74.0060], "nyc, ny":[40.7128,-74.0060], "buffalo, ny":[42.8864,-78.8784],
  "rochester, ny":[43.1566,-77.6088], "syracuse, ny":[43.0481,-76.1474], "albany, ny":[42.6526,-73.7562],
  "yonkers, ny":[40.9312,-73.8987], "utica, ny":[43.1009,-75.2327], "binghamton, ny":[42.0987,-75.9180],
  "new rochelle, ny":[40.9115,-73.7824], "white plains, ny":[41.0330,-73.7629],

  // Maryland (sample)
  "baltimore, md":[39.2904,-76.6122], "columbia, md":[39.2037,-76.8610], "germantown, md":[39.1732,-77.2717],
  "silver spring, md":[38.9907,-77.0261], "gaithersburg, md":[39.1434,-77.2014], "rockville, md":[39.0839,-77.1528],
  "bethesda, md":[38.9847,-77.0947], "towson, md":[39.4015,-76.6019], "annapolis, md":[38.9784,-76.4922],
  "hagerstown, md":[39.6418,-77.7199], "frederick, md":[39.4143,-77.4105], "salibury, md":[38.3607,-75.5994],
  "laurel, md":[39.0993,-76.8483], "college park, md":[38.9807,-76.9369],
};

// Normalize "City[, ST]" to a key
function normCityKey(raw) {
  if (!raw) return "";

  // lower-case & tidy comma spacing: "Charlotte,NC" -> "charlotte, nc"
  const s = raw.trim().toLowerCase().replace(/\s*,\s*/g, ", ");

  // If user already typed "city, st", use it as-is
  if (s.includes(",")) return s;

  // Try preferred states if city alone
  const candidates = [
    `${s}, nc`,
    `${s}, ny`,
    `${s}, md`,
    `${s}, dc`,
    `${s}, d.c.`
  ];

  for (const c of candidates) {
    if (CITY_COORDS[c]) return c;
  }
  return s; // fallback as-is
}

function coordsFromCityLocal(city) {
  const key = normCityKey(city);
  return CITY_COORDS[key] || null;
}


// ---------- UI wiring ----------
document.addEventListener("DOMContentLoaded", () => {
  const btnAvail = document.getElementById("btnAvailable");
  const result   = document.getElementById("result");
  const form     = document.getElementById("donorForm");

  // ---- Modal wiring ----
  const modal   = document.getElementById("eligModal");
  const btnOpen = document.getElementById("btnEligibility");
  const btnClose= document.getElementById("eligClose");
  const btnRun  = document.getElementById("eligRun");
  const box     = document.getElementById("eligResult");

  // tiny helpers
  const num = (v, d=0) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : d;
  };
  const isOn = (id) => !!document.getElementById(id)?.checked;

  btnOpen?.addEventListener("click", () => {
    // copy age from main form into modal as a convenience
    const dAge  = document.getElementById("dAge")?.value?.trim() ?? "";
    const elAge = document.getElementById("elAge");
    if (elAge) elAge.value = dAge;
    if (modal) show(modal);
  });

  btnClose?.addEventListener("click", () => {
    if (modal) hide(modal);
  });

  btnRun?.addEventListener("click", async () => {
    if (!box) return;
    box.innerHTML = `<div class="text-muted">Checking…</div>`;

    try {
      const payload = {
        age:                   num(document.getElementById("elAge")?.value, 0),
        weight_kg:             num(document.getElementById("elWeight")?.value, 0),
        last_donation_2m:      document.getElementById("elLast2m")?.checked ?? true, // default true if control missing
        fever_or_illness:      isOn("elIll"),
        tattoo_piercing_recent:isOn("elTat"),
        pregnancy:             isOn("elPreg"),
        meds_high_risk:        isOn("elMed"),
      };

      const data = await checkEligibility(payload);

      if (data?.eligible) {
        box.innerHTML = `
          <div class="alert alert-success">✅ Eligible to donate now.</div>
        `;
      } else {
        const reasons = (data?.reasons ?? []).map(r => `<li>${r}</li>`).join("");
        const next = data?.next_eligible_date
          ? `<div class="mt-1">Next eligible: <strong>${data.next_eligible_date}</strong></div>`
          : "";
        box.innerHTML = `
          <div class="alert alert-warning">⚠️ Not eligible at this time.</div>
          <ul class="mb-0">${reasons}</ul>
          ${next}
        `;
      }

      // refresh badge/button state after a run
      paintEligBadge?.();
    } catch (err) {
      box.innerHTML = `<div class="alert alert-danger">❌ Failed to check eligibility: ${err?.message || err}</div>`;
    }
  });

  // (the rest of your existing submit logic can follow here…)
});



  // Re-validate form on any input to gate the button
  form?.addEventListener("input", updateButtonState);
  form?.addEventListener("change", updateButtonState);

  // Submit donor availability (gated by eligibility + form validity)
if (btnAvail) btnAvail.addEventListener("click", async (ev) => {
  ev.preventDefault();

  // Must run the quick eligibility first
  if (!elig.checked) {
    alert("Please run the Eligibility Check first.");
    document.getElementById("btnEligibility")?.focus();
    return;
  }

  // Block if not eligible
  if (!elig.eligible) {
    const reasons = (elig.reasons || []).join("\n");
    const nextStr = elig.next ? `\nNext eligible: ${elig.next}` : "";
    const msg = `You're currently not eligible.
${reasons}${nextStr}`;
    alert(msg);
    return;
  }

  // Validate the form (name/age/phone/email etc. — whatever formIsValid checks)
  if (!formIsValid()) {
    // Trigger native validation bubbles if available
    form.reportValidity?.();
    updateButtonState();
    return;
  }

  // Try to grab coords once more if we still don't have them
  if (geo.lat == null || geo.lon == null) {
    try { await requestGeolocationOnce(); } catch {}
  }

  const payload = {
    name: val("dName") || "Anonymous",
    age: val("dAge"),
    gender: val("dGender") || "Other",
    blood_type: val("dBT") || "O+",
    city: val("dCity") || "",
    phone: val("dPhone") || "",
    email: val("dEmail") || "",
    availability_status: "Available",
    latitude: geo.lat ?? null,   // send coords if we have them
    longitude: geo.lon ?? null
  };

  try {
    const data = await postJSON("/api/donors", payload);
    result.classList.remove("d-none", "alert-info");
    result.classList.add("alert-success");
    result.textContent = `Thanks, ${data.donor.name}! You’re now visible near ${data.donor.city || "your city"}.`;

    // Optionally lock the button after success
    btnAvail.setAttribute("disabled", "true");
  } catch (err) {
    result.classList.remove("d-none", "alert-success");
    result.classList.add("alert-info");
    result.textContent = "Issue checking in: " + err.message;
  }
});

paintEligBadge();
updateButtonState();





function updateButtonState() {
  const btn = document.getElementById("btnAvailable");
  if (!btn) return;
  if (elig.checked && elig.eligible && formIsValid()) {
    btn.removeAttribute("disabled");
  } else {
    btn.setAttribute("disabled","true");
  }
}

// ---------- eligibility API ----------
async function checkEligibility(payload){
  const res = await fetch('/api/eligibility', {
    method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(payload)
  });
  const data = await res.json();
  if (!data.ok) throw new Error("Eligibility API error");
  elig.checked = true;
  elig.eligible = !!data.eligible;
  elig.reasons = data.reasons || [];
  elig.next = data.next_eligible_date || null;
  return data;
}
function paintEligBadge(){
  const b = document.getElementById('eligBadge');
  if (!b) return;
  if (!elig.checked){
    b.style.display='none';
    updateButtonState();
    return;
  }
  b.style.display='inline-block';
  if (elig.eligible){
    b.textContent = 'Eligible';
    b.style.background = 'rgba(40,167,69,.18)';
    b.style.color = '#48d089';
    b.style.border = '1px solid rgba(40,167,69,.35)';
  } else {
    b.textContent = 'Not eligible';
    b.style.background = 'rgba(255,45,85,.15)';
    b.style.color = '#ff8aa0';
    b.style.border = '1px solid rgba(255,45,85,.35)';
  }
  updateButtonState();
}

/* ---------- push-like helpers (no backend/service worker) ---------- */
function ensureNotifyPermission() {
  try {
    if ("Notification" in window && Notification.permission === "default") {
      Notification.requestPermission().catch(()=>{});
    }
  } catch {}
}

function buzz(ms = 120) { try { navigator.vibrate?.([ms]); } catch {} }

function toast(msg) {
  const el = document.createElement("div");
  el.textContent = msg;
  el.style.cssText = "position:fixed;right:12px;bottom:12px;background:#1b1b24;color:#fff;padding:10px 12px;border-radius:10px;z-index:9999;box-shadow:0 4px 16px rgba(0,0,0,.35)";
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 3500);
}

function notify(title, body) {
  buzz(120);
  try {
    if ("Notification" in window && Notification.permission === "granted") {
      new Notification(title, { body });
      return;
    }
  } catch {}
  toast(`${title} — ${body}`);
}

/* compatibility + distance (mirrors dashboard) */
function rbcCompatible(donorBT, patientBT) {
  const clean = (s) => String(s || "").trim().toUpperCase();
  const d = clean(donorBT), p = clean(patientBT);
  if (!/^(O|A|B|AB)[+-]$/.test(d) || !/^(O|A|B|AB)[+-]$/.test(p)) return false;
  const [dABO, dRh] = [d.replace(/[+-]/, ""), d.endsWith("+") ? "+" : "-"];
  const [pABO, pRh] = [p.replace(/[+-]/, ""), p.endsWith("+") ? "+" : "-"];
  const aboOK =
    dABO === "O" ||
    (dABO === "A"  && (pABO === "A" || pABO === "AB")) ||
    (dABO === "B"  && (pABO === "B" || pABO === "AB")) ||
    (dABO === "AB" && pABO === "AB");
  const rhOK = dRh === "-" || (dRh === "+" && pRh === "+");
  return aboOK && rhOK;
}
function haversineKm(lat1, lon1, lat2, lon2) {
  const toRad = (x) => (x * Math.PI) / 180, R = 6371;
  const dLat = toRad(lat2 - lat1), dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat/2)**2 + Math.cos(toRad(lat1))*Math.cos(toRad(lat2))*Math.sin(dLon/2)**2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
}

/* realtime listener (starts after donor is Available) */
let rtPatientsChannel = null;
function startRealtimePatientListener(donorCtx, maxKm = 50) {
  if (!supabaseClient || rtPatientsChannel) return;
  ensureNotifyPermission();

  rtPatientsChannel = supabaseClient
    .channel("patients-insert")
    .on("postgres_changes",
      { event: "INSERT", schema: "public", table: "patients" },
      ({ new: p }) => {
        try {
          // must be compatible by blood type
          if (!rbcCompatible(donorCtx.blood_type, p.blood_type)) return;

          // distance filter if both sides have coords
          let ok = true;
          if (Number.isFinite(+donorCtx.latitude) && Number.isFinite(+donorCtx.longitude) &&
              Number.isFinite(+p.latitude)      && Number.isFinite(+p.longitude)) {
            const d = haversineKm(+donorCtx.latitude, +donorCtx.longitude, +p.latitude, +p.longitude);
            ok = d <= maxKm;
          }
          if (!ok) return;

          const city = p.city || "nearby";
          notify(`⚠️ ${p.blood_type} needed`, `${city} — You may be a match`);
        } catch (e) { console.warn("notify handler error", e); }
      }
    )
    .subscribe((status) => {
      if (status !== "SUBSCRIBED") console.log("Realtime status:", status);
    });
}

// ---------- UI wiring ----------
document.addEventListener("DOMContentLoaded", async () => {
  await initSupabase();          // Supabase ready for insert + realtime
  requestGeolocationOnce();      // try to fetch coords early
  ensureNotifyPermission();      // ask once so we can show system notifications

  const btnAvail = document.getElementById("btnAvailable");
  const result = document.getElementById("result");
  const form = document.getElementById("donorForm");

  // Modal
  const modal   = document.getElementById('eligModal');
  const btnOpen = document.getElementById('btnEligibility');
  const btnClose= document.getElementById('eligClose');
  const btnRun  = document.getElementById('eligRun');
  const box     = document.getElementById('eligResult');

  if (btnOpen) btnOpen.addEventListener("click", () => { show(modal); });
  if (btnClose) btnClose.addEventListener("click", () => hide(modal));

  if (btnRun) btnRun.addEventListener("click", async () => {
    box.innerHTML = `<div class="text-muted">Checking…</div>`;
    try {
      const payload = {
        age: parseInt(document.getElementById("elAge").value || "0", 10),
        weight_kg: parseFloat(document.getElementById("elWeight").value || "0"),
        last_donation_2m: document.getElementById("elLast2m")?.checked ?? true, // default true if missing
        fever_or_illness: !!document.getElementById("elIll")?.checked,
        tattoo_piercing_recent: !!document.getElementById("elTat")?.checked,
        pregnancy: !!document.getElementById("elPreg")?.checked,
        meds_high_risk: !!document.getElementById("elMed")?.checked,
      };
      const data = await checkEligibility(payload);

      if (data.eligible) {
        box.innerHTML = `<div class="alert alert-success">✅ Eligible to donate now.</div>`;
      } else {
        const reasons = (data.reasons || []).map(r => `<li>${r}</li>`).join("");
        const next = data.next_eligible_date ? `<div class="mt-1">Next eligible: <strong>${data.next_eligible_date}</strong></div>` : "";
        box.innerHTML = `<div class="alert alert-warning">⚠ Not eligible at this time.</div><ul class="mb-0">${reasons}</ul>${next}`;
      }
      paintEligBadge();
    } catch (e) {
      box.innerHTML = `<div class="alert alert-danger">Error: ${e.message}</div>`;
    }
  });

  // Gate the button on input
  form?.addEventListener("input", updateButtonState);
  form?.addEventListener("change", updateButtonState);

  // Submit donor availability (gated)
  if (btnAvail) btnAvail.addEventListener("click", async (ev) => {
    ev.preventDefault();

    if (!elig.checked) {
      alert("Please run the Eligibility Check first.");
      document.getElementById("btnEligibility")?.focus();
      return;
    }
    if (!elig.eligible) {
      const reasons = (elig.reasons || []).join("\n");
      const nextStr = elig.next ? `\nNext eligible: ${elig.next}` : "";
      alert(`You're currently not eligible.\n${reasons}${nextStr}`);
      return;
    }
    if (!formIsValid()) {
      form.reportValidity?.();
      updateButtonState();
      return;
    }

    if (geo.lat == null || geo.lon == null) requestGeolocationOnce();
    const lat = Number(geo.lat ?? 39.2904);
    const lon = Number(geo.lon ?? -76.6122);

    const payload = {
      name:  val("dName") || "Anonymous",
      age:   val("dAge"),
      gender: val("dGender") || "Other",
      blood_type: val("dBT") || "O+",
      city:  val("dCity") || "",
      phone: val("dPhone") || "",
      email: val("dEmail") || "",
      availability_status: "Available",
      latitude:  lat,
      longitude: lon
    };

    try {
      // 1) Your Flask path (kept for CSV/log/socket)
      const data = await postJSON("/api/donors", payload);

      // 2) Also write to Supabase so the dashboard sees it (and triggers Realtime)
      const supaPayload = {
        ...payload,
        age: payload.age ? Number(payload.age) : null,
        created_at: new Date().toISOString()
      };
      const { error } = await supabaseClient.from("donors").insert([supaPayload]);
      if (error) console.warn("Supabase insert error:", error.message);

      // UI success
      result.classList.remove("d-none", "alert-info");
      result.classList.add("alert-success");
      result.textContent = `Thanks, ${data.donor.name}! You’re now visible near ${data.donor.city || "your city"}.`;
      btnAvail.setAttribute("disabled", "true");

      // Start listening for compatible patient alerts for THIS donor (50km radius)
      try {
        const donorCtx = {
          blood_type: payload.blood_type,
          latitude: payload.latitude,
          longitude: payload.longitude
        };
        startRealtimePatientListener(donorCtx); // begins immediately; works while page is open
      } catch (e) { console.warn("realtime listener error:", e); }
    } catch (err) {
      result.classList.remove("d-none", "alert-success");
      result.classList.add("alert-info");
      result.textContent = "Issue checking in: " + err.message;
    }
  });

  paintEligBadge();
  updateButtonState();
});
