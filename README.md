🌐 [English](README.md) | [Español](README.es.md)

# ⚡ LuzAlerts

> Real-time power outage tracker for Paraguay — official ANDE data + crowdsourced reports, in your pocket.

**Get it:** [Google Play](https://play.google.com/store/apps/details?id=com.luzalerts.app) · [APK](https://luzalerts.lat/luzalerts.apk) · [iPhone (web app)](https://luzalerts.lat/app/)

Paraguay has frequent unannounced power cuts. ANDE publishes planned outage notices on their website — but only as raw HTML you have to scan by eye, with no map and no notification system. LuzAlerts scrapes that data every hour, enriches it with GPS coordinates, and puts it on an interactive map. When the official data has gaps, users fill them in by tapping "Report" from wherever they are.

---

## What it does

| | |
|---|---|
| 🗺 **Live map** | Color-coded markers — planned (yellow), active (red), resolved (green), crowdsourced (purple) |
| 📡 **Official data** | Scrapes ANDE's website every 60 minutes, geocodes zones automatically |
| 👥 **Crowdsourcing** | Users report outages in one tap; 3+ neighbours in the same city (in Asunción, the same or an adjacent barrio) auto-confirm the area |
| 🔔 **Push notifications** | Notified when a new outage appears within your radius (1–20 km, 5 km by default) — and again when the lights come back. Android via Expo/FCM, iPhone via Web Push |
| 📍 **My places** | Your own zone plus up to 2 more places (parents' house, office), even in another city |
| 🍎 **iPhone (PWA)** | Same app as a web app at [luzalerts.lat/app](https://luzalerts.lat/app/) — add it to the Home Screen and get push alerts (iOS 16.4+), no App Store needed |
| ✋ **"Me too" and closing reports** | Neighbors confirm someone else's report in one tap; authors can close their own report (a push 24 h later asks them whether the power is back), and stale reports close automatically after 96 h |
| 📣 **Claim to ANDE** | From your report (or one you confirmed) the app builds a ready-to-paste complaint for an ANDE operator: address, map link, outage start time and, optionally, your NIS. One tap copies it and opens ANDE's WhatsApp (0962 160 160); or call 160. The NIS stays on the phone |
| 🔗 **Share a report** | Short link `luzalerts.lat/r/{code}` with a WhatsApp preview card; on Android it opens straight in the app (App Links) |
| 📦 **Distribution** | [Google Play](https://play.google.com/store/apps/details?id=com.luzalerts.app) build updates through the store. The site APK checks `dl/latest.json` itself and shows the update prompt in the app |
| 📊 **Scraper health** | `/status` shows scraper attempts, ANDE ID gaps and coverage; `/events.json` is a public feed of outage events |
| 💬 **Neighbor comments** | Anonymous comments per outage — useful when the official notice is wrong |
| 🚀 **Onboarding** | Seven slides (welcome, map, legend, my places, WhatsApp sharing, ANDE claim with optional NIS, notifications) + permission flow on first launch |
| 🌙 **Dark mode** | Default dark UI — useful when the lights are already out |
| 🌐 **Landing page** | Static marketing site at [luzalerts.lat](https://luzalerts.lat) — privacy policy, terms of use, 404 |

---

## Tech stack

| Layer | Tech |
|---|---|
| Mobile | React Native (Expo), TypeScript; iPhone PWA via react-native-web + Leaflet |
| Backend | Python 3.12, FastAPI, async SQLAlchemy, Alembic, slowapi (rate-limit) |
| Database | PostgreSQL 16 + PostGIS 3.4 |
| Scraper | httpx, BeautifulSoup4, pdfplumber, APScheduler |
| Geocoding | OpenStreetMap Nominatim |
| Push | Expo Push Notifications → FCM (Android), Web Push / VAPID via pywebpush (iPhone PWA) |
| Infra | Docker Compose, Caddy (reverse proxy + TLS) |
| Landing | HTML/CSS/JS + React (CDN) — static, served by Caddy |

---

## Running locally

**Prerequisites:** Docker, Node.js 18+, Expo Go or a simulator.

### 1. Start the backend

```bash
docker-compose up --build
```

This starts three services:

| Service | URL |
|---|---|
| PostgreSQL + PostGIS | `localhost:5432` |
| FastAPI (REST + Swagger) | `http://localhost:8000/docs` |
| Scraper | Runs on startup, then every 60 min |

### 2. Run the mobile app

```bash
cd mobile
npm install
npx expo start
```

Scan the QR code with **Expo Go**, or press `i` / `a` for simulators.

> The app points to `https://luzalerts.lat` in production.

### 3. iOS PWA (Web Push)

iOS gets the same `mobile/` code built for the web (`expo export -p web`) and served at `https://luzalerts.lat/app/` (`experiments.baseUrl`; the old `app.luzalerts.lat` redirects there). Push goes through Web Push (VAPID) in parallel to Expo Push on Android. Requires iOS 16.4+ and the app installed to the Home Screen (Safari → Share → Add to Home Screen).

One-time setup:

1. DNS: `A` record `app.luzalerts.lat` → the VPS, kept only for the redirect (Caddy gets the TLS certificate itself).
2. Generate VAPID keys (`npx web-push generate-vapid-keys`) and put `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` into `.env` on the VPS. Without them the PWA cannot subscribe (`GET /config/vapid-public-key` → 503).
3. Rebuild `backend` and `scraper` (both need `pywebpush`), run migrations (`0007` adds `users.web_push_subscription`) and restart Caddy.
4. Map: the PWA uses MapLibre GL with vector tiles from [OpenFreeMap](https://openfreemap.org) (free, no key, no request limit), recolored to the app palette. They stay sharp on retina screens. For another style (MapTiler, your own server) set `EXPO_PUBLIC_MAP_STYLE_URL` at build time.
5. Deploy: `VPS=user@host ./scripts/deploy-pwa.sh`, or put `VPS=user@host` into `scripts/.deploy.env` (git-ignored) and run `./scripts/deploy-pwa.sh`.

Local dev: `cd mobile && npx expo start --web`. Pushes only reach users who have a known location, so allow geolocation in the app.

---

## How it works

```
ANDE website
     │
     ▼
 Scraper (every 60 min)
     │  parse HTML → normalize → Nominatim geocoding
     ▼
PostgreSQL + PostGIS ──► FastAPI ──► React Native app
     │                                   │
     │    push token + GPS location ◄────┘
     ▼
Expo Push Service → FCM → Android phone
Web Push (VAPID) → Apple Push → iPhone PWA (luzalerts.lat/app)
```

**Crowdsourced reports:**
`User taps "Report" → POST /reports → if 3+ neighbours in the same zone (city; barrio + neighbours in Asunción) → area confirmed`

**Push notifications:**
`New outage saved → PostGIS finds users within their radius → Expo Push API / Web Push → notification`

**Claim to ANDE (client-only):**
`Report or confirmation → message built on the phone (mobile/src/ande/claimMessage.ts) → copied + wa.me/595962160160 → user pastes it when an operator takes over`

**Sharing:**
`Report → share code → luzalerts.lat/r/{code} (server-rendered page with og tags for WhatsApp) → Android opens the app, others see the page`

---

## Project layout

```
├── backend/
│   ├── alembic/                # Database migrations (baseline 0001_initial)
│   ├── app/
│   │   ├── models.py           # Users, Outages, Reports, Subscriptions, Comments
│   │   ├── routers/            # REST endpoints
│   │   ├── security.py         # Admin authentication
│   │   ├── crowdsource.py      # Auto-confirmation logic
│   │   ├── geocoding.py        # Nominatim integration
│   │   ├── sharing.py          # Share codes for reports
│   │   ├── public_report.py    # Public /r/{code} page (og tags for WhatsApp)
│   │   ├── templates/          # HTML for the public report page
│   │   └── notifications.py    # Expo push + Web Push dispatch
│   ├── scripts/
│   │   └── migration_smoke.sh  # upgrade head → downgrade base on temp DB
│   └── tests/                  # parser, comments, REST endpoints
│
├── scraper/
│   ├── ande_parser.py          # Planned outages — HTML + PDF fallback
│   ├── consultas_parser.py     # Emergency outages (WIP)
│   └── processor.py            # Normalize → save → notify (+ resolve detection)
│
├── mobile/
│   ├── app/(tabs)/
│   │   ├── index.tsx           # Map
│   │   ├── list.tsx            # Outage list
│   │   └── reports.tsx         # Report form
│   ├── app/onboarding.tsx      # Seven-slide intro + permission requests
│   ├── app/report/[id].tsx     # Report detail
│   ├── app/r/[code].tsx        # Shared report link
│   ├── public/                 # PWA shell: index.html, manifest.json, sw.js, icons
│   └── src/
│       ├── ande/               # ANDE claim: message builder, card, NIS field
│       ├── api/                # Axios client + types
│       ├── hooks/              # useDeviceSetup (push + location)
│       ├── maps/               # Native maps / Leaflet on web
│       ├── push/               # Web Push subscription for the PWA
│       ├── share/              # Share sheet for reports
│       ├── update/             # APK self-update check
│       └── theme/              # Colors, spacing
│
├── scripts/
│   ├── release-apk.sh          # Publish APK + dl/latest.json (in that order)
│   └── deploy-pwa.sh           # Build the web app and upload it to luzalerts.lat/app
│
├── web/                        # Static landing site (served by Caddy at luzalerts.lat)
│   ├── index.html              # Main landing page
│   ├── novedades.html          # News page, built from GitHub Releases
│   ├── privacy.html            # Privacy policy
│   ├── terms.html              # Terms of use
│   ├── 404.html                # Custom 404
│   ├── luzicons.jsx            # Shared icon components
│   ├── luzscreens*.jsx         # App screen previews (rendered via React CDN)
│   └── favicon.*               # Favicons (16, 32, 192, apple-touch)
│
└── docs/
    └── design/                 # Design specs (<feature>.md) + screenshots: source of truth for UI
```

---

## Site news

The [luzalerts.lat/novedades](https://luzalerts.lat/novedades) page is not edited by hand: it reads this repository's [GitHub Releases](https://github.com/Snowfox21/LuzAlerts/releases) in the browser. Every published release becomes an entry; drafts and prereleases are skipped.

- **Title:** the release name (falls back to the tag).
- **Version:** the tag, e.g. `v1.2.0`.
- **Date:** the date of the commit the tag points to (Paraguay time), not the publish date, so a release added later for an old version keeps its real date.
- **Body:** Spanish text (voseo). Text before the first section is the summary; changes are bullets under `## Nuevo` and `## Corregido`. A bullet can also be marked inline: `- Nuevo: …` / `- Corregido: …`. Bullets outside a section are shown without a label.

To publish: `gh release create v1.2.0 --title "Avisamos cuando vuelve la luz" --notes-file notas.md`. The page caches the response for 10 minutes per visitor.

---

## API

Full interactive docs available at `http://localhost:8000/docs` when running locally.

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/outages/` | List outages — filter by status, barrio, or GPS radius |
| `GET` | `/outages/{id}` | Outage detail |
| `GET` | `/outages/{id}/comments` | List comments on an outage |
| `POST` | `/outages/{id}/comments` | Post a comment (≤500 chars) |
| `POST` | `/reports/` | Submit a user report |
| `GET` | `/reports/` | Active reports (optional radius filter) |
| `GET` | `/reports/{id}` | Report detail |
| `POST` | `/reports/{id}/corroborate` | Confirm a neighbor's report ("me too") |
| `POST` | `/reports/{id}/resolve` | Author closes their own report |
| `GET` | `/reports/by-code/{code}` | Resolve a share code (no author address) |
| `POST` | `/reports/{id}/shared` | Count a share |
| `GET` | `/r/{code}` | Public report page with WhatsApp preview |
| `POST` | `/users/` | Register device (push token or Web Push subscription + location) |
| `DELETE` | `/users/{device_id}/web-push` | Remove the PWA Web Push subscription |
| `GET` / `POST` | `/users/{device_id}/places` | List / add tracked places (up to 2) |
| `PATCH` / `DELETE` | `/users/{device_id}/places/{place_id}` | Change a tracked place's radius or turn it on/off / remove it |
| `DELETE` | `/users/{device_id}/data` | Erase the device's reports, places, comments and settings |
| `GET` | `/config/vapid-public-key` | Public VAPID key for PWA push subscription |
| `POST` | `/subscriptions/` | Subscribe to outages near a custom location |
| `GET` / `DELETE` | `/subscriptions/` | List / remove custom-location subscriptions |
| `GET` | `/status` | Scraper attempt/success, ANDE ID diff, coverage validity, and 30-day confirmed misses |
| `GET` | `/events.json` | Public structured event feed for downstream consumers |

Database schema is managed by **Alembic** — run `alembic upgrade head` (or just `docker-compose up`, the entrypoint does it). To smoke-test migrations on a temp DB: `./backend/scripts/migration_smoke.sh`.

---

## Roadmap

- [x] Official ANDE outage scraping
- [x] Crowdsourced reports with auto-confirmation
- [x] Push notifications — geo-targeted, adjustable radius (1–20 km), plus a follow-up when power is restored
- [x] Per-outage comments
- [x] Onboarding flow (7 slides) + dark mode
- [x] Alembic migrations + protected admin endpoints
- [x] Tests: parser, comments, REST endpoints, migration smoke
- [x] Landing page live at [luzalerts.lat](https://luzalerts.lat) — privacy policy, terms, 404, favicon
- [x] Multi-source outage aggregation with ANDE priority
- [x] "Me too" confirmations, author-closed reports, 24 h "¿Volvió la luz?" reminder, auto-close after 96 h
- [x] Report sharing with WhatsApp preview + Android App Links
- [x] APK self-update outside Google Play
- [x] Scraper observability (`/status`) and public event feed (`/events.json`)
- [x] iPhone via PWA at [luzalerts.lat/app](https://luzalerts.lat/app/) with Web Push
- [x] Google Play release (Android) — [store listing](https://play.google.com/store/apps/details?id=com.luzalerts.app), November 2026
- [x] Ready-to-paste claim to ANDE (WhatsApp / 160) with optional NIS
- [ ] Native iOS / App Store release
- [ ] Emergency outage API (`consultas.ande.gov.py`)
- [ ] NIS number → feeder mapping

---

## Contributing

Pull requests are welcome. For major changes, open an issue first to discuss what you'd like to change.

1. Fork the repo
2. Create a branch: `git checkout -b feature/your-feature`
3. Make your changes and commit
4. Open a PR against `develop`

---

## License

© 2026 LuzAlerts. All rights reserved.
