import os
import csv as _csv
from datetime import datetime
from dotenv import load_dotenv
from flask import Flask, render_template, request, jsonify
from flask_socketio import SocketIO
from geopy.distance import geodesic
from werkzeug.exceptions import HTTPException
from pymongo import MongoClient  # optional

load_dotenv()

MONGODB_URI = os.getenv("MONGODB_URI", "").strip()
DB_NAME = os.getenv("DB_NAME", "bloodmatch")
PORT = int(os.getenv("PORT", "5000"))
DEBUG = bool(int(os.getenv("DEBUG", "1")))

app = Flask(__name__, template_folder="templates", static_folder="static")
socketio = SocketIO(app, cors_allowed_origins="*", async_mode="threading")

# ---------- JSON error handler ----------
@app.errorhandler(Exception)
def json_error_handler(e):
  code = e.code if isinstance(e, HTTPException) else 500
  return jsonify({"ok": False, "error": f"{type(e).__name__}: {e}"}), code

# ---------- Storage (Mongo optional, in-memory fallback) ----------
mongo_client = None
db = None
use_mongo = False

if MONGODB_URI:
  try:
    mongo_client = MongoClient(MONGODB_URI, serverSelectionTimeoutMS=4000)
    mongo_client.server_info()
    db = mongo_client[DB_NAME]
    use_mongo = True
    print("[Mongo] Connected.")
  except Exception as e:
    print(f"[Mongo] Failed, falling back to memory: {e}")
    use_mongo = False

memory = {"donors": [], "patients": [], "alerts": []}

def store(coll, doc):
  if use_mongo:
    db[coll].insert_one(doc)
    return {"inserted_id": str(doc.get("_id", ""))}
  memory[coll].append(doc)
  return {"inserted_id": len(memory[coll])}

def fetch_all(coll, query=None):
  query = query or {}
  if use_mongo:
    return list(db[coll].find(query, {"_id": 0}))
  res = []
  for d in memory[coll]:
    if all(d.get(k) == v for k, v in query.items()):
      res.append(d)
  return res

def replace_all(coll, docs):
  if use_mongo:
    db[coll].delete_many({})
    if docs:
      db[coll].insert_many(docs)
  else:
    memory[coll] = docs[:] if docs else []

def haversine_km(a, b):
  return geodesic(a, b).km

def compatibility(donor_bt, patient_bt):
  receivable = {
    "O-": ["O-"],
    "O+": ["O-", "O+"],
    "A-": ["O-", "A-"],
    "A+": ["O-", "O+", "A-", "A+"],
    "B-": ["O-", "B-"],
    "B+": ["O-", "O+", "B-", "B+"],
    "AB-": ["O-", "A-", "B-", "AB-"],
    "AB+": ["O-", "O+", "A-", "A+", "B-", "B+", "AB-", "AB+"],
  }
  return donor_bt in receivable.get(patient_bt, [])

def empathy_story(patient):
  name = patient.get("name", "a patient")
  city = patient.get("city", "")
  bt = patient.get("blood_type", "?")
  return f"Urgent: {name} needs {bt} blood" + (f" in {city}" if city else "") + ". Nearby donors can save a life today."

# ---------- Pages ----------
@app.route("/")
def index():
  return render_template("index.html")

@app.route("/donor")
def donor_page():
  return render_template("donor.html")

# ---------- Eligibility ----------
@app.route("/api/eligibility", methods=["POST"])
def api_eligibility():
  """
  Simple whole-blood screen:
  - Age >= 16
  - Weight >= 50 kg (110 lb)
  - No fever/illness
  - No tattoo/piercing within last 3 months
  - Not pregnant
  - No high-risk meds
  - Last donation >= 56 days (boolean flag: last_donation_2m)
  """
  data = request.get_json(force=True, silent=True) or {}
  reasons = []

  def as_bool(x):
    if isinstance(x, bool): return x
    if isinstance(x, (int, float)): return bool(x)
    if isinstance(x, str): return x.strip().lower() in ("1","true","yes","y","on")
    return False

  age = int(data.get("age") or 0)
  weight_kg = float(data.get("weight_kg") or 0)
  last_donation_2m = as_bool(data.get("last_donation_2m", True))  # default True if omitted
  fever_or_illness = as_bool(data.get("fever_or_illness"))
  tattoo_recent = as_bool(data.get("tattoo_piercing_recent"))
  pregnancy = as_bool(data.get("pregnancy"))
  meds_high_risk = as_bool(data.get("meds_high_risk"))

  if age < 16:
    reasons.append("Must be at least 16 years old.")
  if weight_kg and weight_kg < 50:
    reasons.append("Must weigh at least 50 kg (110 lb).")
  if fever_or_illness:
    reasons.append("Not feeling well / fever today.")
  if tattoo_recent:
    reasons.append("Tattoo/piercing within the last 3 months.")
  if pregnancy:
    reasons.append("Currently pregnant.")
  if meds_high_risk:
    reasons.append("On a high-risk medication (temporary deferral).")
  if not last_donation_2m:
    reasons.append("Last donation must be ≥ 56 days ago.")

  eligible = len(reasons) == 0

  return jsonify({"ok": True, "eligible": eligible, "reasons": reasons, "next_eligible_date": None})

# ---------- CSV bulk loader (optional) ----------
@app.route("/api/load_csv", methods=["POST"])
def load_csv():
  fname = request.json.get("filename", "data/fake_donor_dataset.csv")
  base = os.path.dirname(__file__)
  path = fname if os.path.isabs(fname) else os.path.join(base, fname)
  if not os.path.isfile(path):
    return jsonify({"ok": False, "error": f"File not found: {path}"}), 404
  donors = []
  with open(path, newline="") as f:
    reader = _csv.DictReader(f)
    for row in reader:
      row["age"] = int(row.get("age", 0)) if row.get("age") else None
      row["latitude"] = float(row.get("latitude", 0.0))
      row["longitude"] = float(row.get("longitude", 0.0))
      row["availability_status"] = row.get("availability_status", "Available")
      donors.append(dict(row))
  replace_all("donors", donors)
  socketio.emit("bulk_donors_loaded", {"count": len(donors)})
  return jsonify({"ok": True, "count": len(donors)})

# ---------- Donors ----------
@app.route("/api/donors", methods=["POST"])
def add_donor():
  data = request.json or {}

  def sfloat(v, default=None):
    try:
      if v is None or (isinstance(v, str) and v.strip() == ""):
        return default
      return float(v)
    except Exception:
      return default

  lat = sfloat(data.get("latitude"), 39.2904)
  lon = sfloat(data.get("longitude"), -76.6122)

  if lat is None or not (-90.0 <= lat <= 90.0):
    lat = 39.2904
  if lon is None or not (-180.0 <= lon <= 180.0):
    lon = -76.6122

  donor = {
    "name": data.get("name", "Anonymous"),
    "age": int(data.get("age", 0)) if str(data.get("age", "")).strip() != "" else None,
    "gender": data.get("gender", "Other"),
    "blood_type": str(data.get("blood_type", "O+")).upper(),
    "city": data.get("city", ""),
    "phone": data.get("phone", ""),
    "email": data.get("email", ""),
    "latitude": lat,
    "longitude": lon,
    "availability_status": data.get("availability_status", "Available"),
    "ts": datetime.utcnow().isoformat()
  }

  store("donors", donor)

  # CSV log (no last_donation_date)
  base = os.path.dirname(__file__)
  csv_dir = os.path.join(base, "data")
  os.makedirs(csv_dir, exist_ok=True)
  csv_file = os.path.join(csv_dir, "donors_log.csv")
  file_exists = os.path.isfile(csv_file)

  with open(csv_file, "a", newline="") as f:
    writer = _csv.DictWriter(
      f,
      fieldnames=[
        "ts","name","age","gender","blood_type",
        "city","phone","email","latitude","longitude","availability_status"
      ]
    )
    if not file_exists:
      writer.writeheader()
    writer.writerow({
      "ts": donor["ts"],
      "name": donor["name"],
      "age": donor["age"] if donor["age"] is not None else "",
      "gender": donor["gender"],
      "blood_type": donor["blood_type"],
      "city": donor["city"],
      "phone": donor["phone"],
      "email": donor["email"],
      "latitude": donor["latitude"],
      "longitude": donor["longitude"],
      "availability_status": donor["availability_status"]
    })

  socketio.emit("donor_added", donor)
  return jsonify({"ok": True, "donor": donor})

# ---------- Patients ----------
@app.route("/api/patients", methods=["POST"])
def add_patient():
  data = request.json or {}

  def safe_float(v, default):
    try:
      if v is None or (isinstance(v, str) and v.strip() == ""):
        return float(default)
      return float(v)
    except Exception:
      return float(default)

  def safe_int(v, default=None):
    try:
      if v is None or (isinstance(v, str) and v.strip() == ""):
        return default
      return int(v)
    except Exception:
      return default

  lat = safe_float(data.get("latitude"), 39.2904)
  lon = safe_float(data.get("longitude"), -76.6122)

  patient = {
    "name": data.get("name", "Unknown"),
    "age": safe_int(data.get("age"), None),
    "blood_type": str(data.get("blood_type", "O+")).upper(),
    "latitude": lat,
    "longitude": lon,
    "city": data.get("city", ""),
    "symptoms": data.get("symptoms", ""),
    "phone": data.get("phone", ""),
    "email": data.get("email", ""),
    "ts": datetime.utcnow().isoformat()
  }
  store("patients", patient)

  # CSV log
  base = os.path.dirname(__file__)
  csv_dir = os.path.join(base, "data")
  os.makedirs(csv_dir, exist_ok=True)
  csv_file = os.path.join(csv_dir, "patients_log.csv")
  file_exists = os.path.isfile(csv_file)
  with open(csv_file, "a", newline="") as f:
    writer = _csv.DictWriter(
      f,
      fieldnames=["ts","name","age","blood_type","city","latitude","longitude","symptoms","phone","email"]
    )
    if not file_exists:
      writer.writeheader()
    writer.writerow({
      "ts": patient["ts"],
      "name": patient["name"],
      "age": patient["age"] if patient["age"] is not None else "",
      "blood_type": patient["blood_type"],
      "city": patient["city"],
      "latitude": patient["latitude"],
      "longitude": patient["longitude"],
      "symptoms": patient["symptoms"],
      "phone": patient["phone"],
      "email": patient["email"]
    })

  # Nearby matches
  donors = fetch_all("donors")
  ranked = []
  for d in donors:
    try:
      if d.get("availability_status", "Available") != "Available":
        continue
      if not compatibility(str(d.get("blood_type", "O+")).upper(), patient["blood_type"]):
        continue
      dist = haversine_km((patient["latitude"], patient["longitude"]),
                          (float(d["latitude"]), float(d["longitude"])))
      ranked.append((dist, d))
    except Exception:
      continue
  ranked.sort(key=lambda x: x[0])
  top5 = [dict(d[1], distance_km=round(d[0], 2)) for d in ranked[:5]]

  alert = {
    "patient": patient,
    "top_matches": top5,
    "message": empathy_story(patient),
    "created_at": datetime.utcnow().isoformat()
  }
  store("alerts", alert)
  socketio.emit("patient_added", {"patient": patient, "alert": alert})
  return jsonify({"ok": True, "patient": patient, "alert": alert})

# ---------- Nearby ----------
@app.route("/api/nearby", methods=["POST"])
def api_nearby():
  data = request.json or {}

  def safe_float(v, default):
    try:
      if v is None or (isinstance(v, str) and v.strip() == ""):
        return float(default)
      return float(v)
    except Exception:
      return float(default)

  lat = safe_float(data.get("latitude"), 39.2904)
  lon = safe_float(data.get("longitude"), -76.6122)
  patient_bt = str(data.get("blood_type", "O+")).upper()

  donors = fetch_all("donors")
  ranked = []
  for d in donors:
    try:
      if d.get("availability_status", "Available") != "Available":
        continue
      if not compatibility(str(d.get("blood_type", "O+")).upper(), patient_bt):
        continue
      dist = haversine_km((lat, lon), (float(d["latitude"]), float(d["longitude"])))
      ranked.append((dist, d))
    except Exception:
      continue

  ranked.sort(key=lambda x: x[0])
  top = [dict(d[1], distance_km=round(d[0], 2)) for d in ranked]
  return jsonify({"ok": True, "matches": top})

# ---------- Summary ----------
@app.route("/api/summary")
def summary():
  donors = fetch_all("donors")
  patients = fetch_all("patients")
  total_donors = len(donors)
  total_patients = len(patients)
  bt_counts = {}
  for d in donors:
    bt = str(d.get("blood_type", "?")).upper()
    bt_counts[bt] = bt_counts.get(bt, 0) + 1
  shortages = {}
  for p in patients:
    bt = str(p.get("blood_type", "?")).upper()
    shortages[bt] = shortages.get(bt, 0) + 1
  for bt, cnt in bt_counts.items():
    shortages[bt] = shortages.get(bt, 0) - cnt
  return jsonify({
    "donors": donors,
    "patients": patients,
    "kpis": {
      "total_donors": total_donors,
      "total_patients": total_patients,
      "by_blood_type": bt_counts,
      "shortages": shortages
    }
  })

if __name__ == "__main__":
  print(f"Starting BloodMatch AI demo on http://localhost:{PORT}")
  socketio.run(app, host="0.0.0.0", port=PORT, debug=DEBUG)
