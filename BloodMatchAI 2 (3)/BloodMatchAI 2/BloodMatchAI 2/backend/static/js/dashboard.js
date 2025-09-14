// RED STREAM dashboard: map + KPIs + live ticker (+ nearbox) with Supabase + Realtime alerts

let map;
const donorMarkers = [];
let lastPatient = null;
let cachedDonors = [];
let cachedPatients = [];

/* ------------ Supabase config (yours) ------------ */
const SUPABASE_URL = "https://bufydbaxmjnzeywusbap.supabase.co";
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJ1ZnlkYmF4bWpuemV5d3VzYmFwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NTc3NDgwNDAsImV4cCI6MjA3MzMyNDA0MH0.xT3Z4UrpvsQ8zC0fE_oEziAXbq4I7pY4eIYkxE4BwBY";
let supabaseClient = null;

/* Dynamically load supabase-js (no HTML edits) */
async function initSupabase() {
  if (window.supabase) {
    supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
    return;
  }
  await new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2";
    s.onload = resolve; s.onerror = reject; document.head.appendChild(s);
  });
  supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
}

/* ------------ utils ------------ */
function safeNum(v, d) { const n = parseFloat(v); return Number.isFinite(n) ? n : d; }

/* ------------ validation helpers (JS-only, no HTML edits) ------------ */
const PHONE_RE = /^[+]?[\d\s().-]{7,}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function requireField(id, { type = null, pattern = null, inputmode = null } = {}) {
  const el = document.getElementById(id);
  if (!el) return;
  el.setAttribute("required", "true");
  if (type) el.setAttribute("type", type);
  if (inputmode) el.setAttribute("inputmode", inputmode);
  if (pattern) el.setAttribute("pattern", pattern);
  const lbl = el.previousElementSibling;
  if (lbl && !lbl.innerHTML.includes("text-danger")) {
    lbl.innerHTML = lbl.textContent.trim() + ' <span class="text-danger">*</span>';
  }
  el.addEventListener("input", () => el.classList.remove("is-invalid"));
  el.addEventListener("change", () => el.classList.remove("is-invalid"));
}
function setupRequiredFields() {
  requireField("pName");
  requireField("pBT");
  requireField("pCity");
  requireField("pPhone", { type: "tel", inputmode: "tel", pattern: PHONE_RE.source });
  requireField("pEmail", { type: "email" });
  requireField("pEmerName");
  requireField("pEmerPhone", { type: "tel", inputmode: "tel", pattern: PHONE_RE.source });
}
function validateRequiredFields() {
  const ids = ["pName","pBT","pCity","pPhone","pEmail","pEmerName","pEmerPhone"];
  for (const id of ids) {
    const el = document.getElementById(id);
    if (!el) continue;
    if (!el.checkValidity()) {
      el.classList.add("is-invalid");
      el.reportValidity?.();
      el.focus();
      return false;
    }
  }
  const phone = document.getElementById("pPhone");
  const email = document.getElementById("pEmail");
  const emPh  = document.getElementById("pEmerPhone");
  if (phone && !PHONE_RE.test(phone.value.trim())) { phone.classList.add("is-invalid"); phone.reportValidity?.(); phone.focus(); return false; }
  if (email && !EMAIL_RE.test(email.value.trim())) { email.classList.add("is-invalid"); email.reportValidity?.(); email.focus(); return false; }
  if (emPh && !PHONE_RE.test(emPh.value.trim()))   { emPh.classList.add("is-invalid");  emPh.reportValidity?.();  emPh.focus();  return false; }
  return true;
}

/* ------------ blood matching + distance (for nearbox) ------------ */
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

/* ------------ map ------------ */
function initMap() {
  if (typeof L === "undefined") { console.error("Leaflet not loaded"); return; }
  map = L.map("map").setView([39.5, -98.35], 4);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    attribution: "&copy; OpenStreetMap contributors",
  }).addTo(map);
}
function addDonorMarker(d) {
  if (!map) return;
  const lat = safeNum(d.latitude, null), lon = safeNum(d.longitude, null);
  if (lat == null || lon == null) return;
  const marker = L.marker([lat, lon]).addTo(map);
  marker.bindPopup(`<strong>${d.name || "Anonymous"}</strong><br/>${(d.blood_type || "?").toUpperCase()}`);
  donorMarkers.push(marker);
}
function addPatientMarker(p) {
  if (!map) return;
  const lat = safeNum(p.latitude, null), lon = safeNum(p.longitude, null);
  if (lat == null || lon == null) return;
  const marker = L.circleMarker([lat, lon], {
    radius: 7, weight: 2, color: "#ff2d55", fillColor: "#ff2d55", fillOpacity: 0.8
  }).addTo(map);
  marker.bindPopup(
    `<strong>${p.name || "Patient"}</strong><br/>
     needs ${(p.blood_type || "?").toUpperCase()} (patient)<br/>
     ${p.city ? `📍 ${p.city}<br/>` : ""}
     ${p.phone ? `📞 ${p.phone}<br/>` : ""}
     ${p.email ? `✉️ ${p.email}<br/>` : ""}
     ${p.emergency_contact_name || p.emergency_contact_phone ? `🆘 ${p.emergency_contact_name || "N/A"}${p.emergency_contact_phone ? " (" + p.emergency_contact_phone + ")" : ""}` : ""}`
  );
  donorMarkers.push(marker);
}
function clearMarkers() { donorMarkers.forEach(m => { try { map.removeLayer(m); } catch {} }); donorMarkers.length = 0; }

/* ------------ live ticker + alerts panel ------------ */
function pushTick(kind, title, detail) {
  const t = document.getElementById("ticker"); if (!t) return;
  const row = document.createElement("div");
  row.className = "bm-tick";
  row.innerHTML = `
    <span class="bm-dot ${kind}"></span>
    <div>
      <div><strong>${title}</strong></div>
      <div class="bm-meta">${detail || ""}</div>
    </div>`;
  if (t.firstElementChild && t.firstElementChild.classList.contains("text-muted")) t.innerHTML = "";
  t.prepend(row);
  while (t.childElementCount > 20) t.lastElementChild.remove();
}
function appendAlert(msg) {
  const el = document.getElementById("alerts"); if (!el) return;
  const card = document.createElement("div");
  card.className = "alert alert-danger"; card.innerText = msg; el.prepend(card);
}

/* ------------ nearbox (from cached donors) ------------ */
function updateNearbox(patient){
  const box = document.getElementById("nearbox"); if (!box) return;
  if (!patient) {
    box.classList.remove("d-none");
    box.innerHTML = `<div class="title">Nearby donors</div>
      <div class="meta">Add a patient to see compatible donors ranked by distance.</div>`;
    return;
  }
  const lat = safeNum(patient.latitude, null), lon = safeNum(patient.longitude, null);
  if (lat == null || lon == null) {
    box.classList.remove("d-none");
    box.innerHTML = `<div class="title">Nearby donors</div>
      <div class="meta">Set latitude/longitude to see matches.</div>`;
    return;
  }
  const matches = (cachedDonors || [])
    .filter(d => Number.isFinite(+d.latitude) && Number.isFinite(+d.longitude) && rbcCompatible(d.blood_type, patient.blood_type))
    .map(d => ({ ...d, distance_km: haversineKm(lat, lon, +d.latitude, +d.longitude) }))
    .sort((a,b) => a.distance_km - b.distance_km)
    .slice(0, 3);

  if (!matches.length) {
    box.classList.remove("d-none");
    box.innerHTML = `<div class="title">Nearby donors</div>
      <div class="meta">No compatible donors yet near ${patient.city || "this patient"}.</div>`;
    return;
  }
  const items = matches.map(d => `
      <div class="rowitem">
        <div>
          <span class="name">${d.name || "Anonymous"}</span>
          <span class="bt">${(d.blood_type || "?").toUpperCase()}</span>
          <div class="meta">${d.city ? d.city + " • " : ""}lat ${(+d.latitude).toFixed(3)}, lon ${(+d.longitude).toFixed(3)}</div>
        </div>
        <div class="dist">${Number(d.distance_km).toFixed(1)} km</div>
      </div>`).join("");
  box.classList.remove("d-none");
  box.innerHTML = `<div class="title">Closest compatible donors${patient.city ? " (to " + patient.city + ")" : ""}</div>${items}`;
}

/* ------------ Supabase data ops ------------ */
async function supaInsertPatient(payload) {
  const { error } = await supabaseClient.from("patients").insert([payload]);
  if (error) throw error;
}
async function supaFetchSummary() {
  const { data: donors, error: e1 } = await supabaseClient
    .from("donors").select("*").order("ts", { ascending: false }).limit(500);
  if (e1) throw e1;
  const { data: patients, error: e2 } = await supabaseClient
    .from("patients").select("*").order("created_at", { ascending: false }).limit(500);
  if (e2) throw e2;
  return { donors: donors || [], patients: patients || [] };
}

/* ------------ summary ------------ */
async function refreshSummary() {
  try {
    const { donors, patients } = await supaFetchSummary();
    cachedDonors = donors; cachedPatients = patients;
    document.getElementById("kpiDonors").innerText = donors.length;
    document.getElementById("kpiPatients").innerText = patients.length;
    clearMarkers();
    (donors || []).forEach(addDonorMarker);
    (patients || []).forEach(addPatientMarker);
  } catch (e) {
    console.error("summary error", e);
  }
}

/* ------------ Browser notifications + Realtime ------------ */
async function ensureNotifyPermission() {
  if (!("Notification" in window)) return;
  if (Notification.permission === "default") {
    try { await Notification.requestPermission(); } catch {}
  }
}
function showBrowserNotification(title, body) {
  if (!("Notification" in window)) return;
  if (Notification.permission === "granted") {
    new Notification(title, { body, icon: "/static/img/blood-drop.png" });
  }
}
function subscribeRealtimeDashboard() {
  // Make sure Realtime is enabled for public.patients & public.donors (INSERT) in Supabase
  return supabaseClient
    .channel("dashboard-alerts")
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "patients" }, async (payload) => {
      const p = payload.new;
      pushTick("patient", `Patient needs ${p.blood_type}`, `${p.city || "Unknown"} • lat ${p.latitude}, lon ${p.longitude}`);
      appendAlert(`⚠️ New patient: ${p.blood_type} needed${p.city ? " in " + p.city : ""}.`);
      showBrowserNotification(`Patient needs ${p.blood_type}`, p.city ? `Location: ${p.city}` : "New request");
      await refreshSummary();
      if (lastPatient) updateNearbox(lastPatient);
    })
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "donors" }, async (payload) => {
      const d = payload.new;
      pushTick("donor", `${d.name || "Anonymous"} is available (${(d.blood_type || "?").toUpperCase()})`,
               `${d.city || ""} ${d.city ? "• " : ""}lat ${d.latitude}, lon ${d.longitude}`);
      showBrowserNotification(`New donor: ${d.blood_type}`, d.city ? `Location: ${d.city}` : "Availability added");
      await refreshSummary();
      if (lastPatient) updateNearbox(lastPatient);
    })
    .subscribe();
}

/* ------------ startup ------------ */
window.addEventListener("DOMContentLoaded", async () => {
  await initSupabase();
  initMap();
  await refreshSummary();
  updateNearbox(lastPatient);
  setupRequiredFields();

  // Optional: ask once (or bind to a button in your UI)
  // await ensureNotifyPermission();

  // Supabase realtime alerts
  subscribeRealtimeDashboard();

  // Add patient
  const btnAddPatient = document.getElementById("btnAddPatient");
  if (btnAddPatient) {
    btnAddPatient.addEventListener("click", async () => {
      if (!validateRequiredFields()) return;
      const payload = {
        name: (document.getElementById("pName").value || "Unknown").trim(),
        blood_type: document.getElementById("pBT").value,
        city: (document.getElementById("pCity").value || "").trim(),
        latitude: safeNum(document.getElementById("pLat").value, 39.2904),
        longitude: safeNum(document.getElementById("pLon").value, -76.6122),
        phone: (document.getElementById("pPhone").value || "").trim(),
        email: (document.getElementById("pEmail").value || "").trim(),
        emergency_contact_name: (document.getElementById("pEmerName").value || "").trim(),
        emergency_contact_phone: (document.getElementById("pEmerPhone").value || "").trim()
      };
      try {
        await supaInsertPatient(payload);
        const alertMsg = `⚠️ Patient added: ${payload.blood_type} needed in ${payload.city || "Unknown city"}`;
        const alertBox = document.getElementById("alertBox");
        alertBox.classList.remove("d-none");
        alertBox.innerText = alertMsg;
        pushTick("patient", `Patient needs ${payload.blood_type}`,
          `${payload.city || "Unknown city"} • lat ${payload.latitude}, lon ${payload.longitude}`);
        lastPatient = { ...payload };
        updateNearbox(lastPatient);
        await refreshSummary();
      } catch (e) {
        alert("Error saving patient: " + e.message);
        console.error(e);
      }
    });
  }

  // (If you still have Socket.IO server, these remain safe)
  try {
    const socket = io && io();
    socket?.on("bulk_donors_loaded", () => refreshSummary());
    socket?.on("donor_added", (d) => {
      addDonorMarker(d);
      pushTick("donor", `${d.name || "Anonymous"} is available (${(d.blood_type || "?").toUpperCase()})`,
               `${d.city || ""} ${d.city ? "• " : ""}lat ${d.latitude}, lon ${d.longitude}`);
      if (lastPatient) updateNearbox(lastPatient);
      refreshSummary();
    });
    socket?.on("patient_added", (payload) => {
      const p = payload.patient;
      appendAlert(payload.alert?.message || "Patient added");
      pushTick("patient", `Patient needs ${p.blood_type}`,
               `${p.city || "Unknown city"} • lat ${p.latitude}, lon ${p.longitude}`);
      lastPatient = p;
      updateNearbox(lastPatient);
      refreshSummary();
    });
  } catch {}
});
