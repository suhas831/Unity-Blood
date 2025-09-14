# BloodMatch AI — Real-Time Donor–Patient Matching (Demo)

This is a **no-Node, Python-only** demo that runs locally with Flask + Socket.IO and uses Leaflet + Chart.js via CDNs.
It showcases **ETL**, **real-time streaming**, **live map + charts**, and an **AI empathy layer (simulated)**.

## Quick Start

### 1) Create a virtual environment and install deps
```bash
cd backend
python -m venv .venv
# macOS/Linux:
source .venv/bin/activate
# Windows (PowerShell):
# .venv\Scripts\Activate.ps1

pip install -r requirements.txt
```

### 2) Configure (optional MongoDB Atlas)
- Copy `.env.sample` to `.env`. If you have a MongoDB URI, paste it. Otherwise leave blank to use **in-memory** mode.

### 3) Run the server
```bash
python app.py
```
Open http://localhost:5000

### 4) Demo flow
1. **Load donor CSV (ETL)**: on the dashboard, click **"Load 500 Donors"** to ingest `data/fake_donor_dataset.csv`.
2. **Add a patient**: fill the small form on the right (e.g., blood type `O-` near Baltimore).
3. **Donor check-in**: open **/donor** page → tap "**I'm available**" and submit.
4. Watch **pins light up** on the map and **charts update** in real time. No refresh needed.

## Project Structure
```
backend/
  app.py                  # Flask + Socket.IO server, ETL endpoints, optional Mongo
  requirements.txt
  .env.sample
  data/fake_donor_dataset.csv
  templates/
    index.html            # Clinic dashboard (map, charts, KPIs)
    donor.html            # Donor check-in page (mobile-friendly)
  static/js/
    dashboard.js
    donor.js
  static/css/
    styles.css
```

## Notes
- If `MONGODB_URI` is provided, data is persisted in MongoDB (`donors`, `patients`, `alerts`).
- If not, the app falls back to in-memory stores so it **works out of the box**.
- The "AI empathy layer" is simulated on the backend for demo purposes.
- For live demo: keep the dashboard open and add donors/patients — judges will see everything update live.
