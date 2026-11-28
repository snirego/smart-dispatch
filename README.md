# Smart Dispatch

Type the caller's zip code, get the best technician and time, press Book. The CRM (Workiz) stays the source of truth.

## What it does

- **Book a call**: zip code or address in, the 3 best times out (technician, day, arrival window, match %), with the route on a map and a Google Maps link.
- **Re-plans routes**: every new lead is tried in every gap of every technician's day, and the whole day is re-ordered when that drives less. Existing customers always stay inside the arrival window they were promised.
- **Move appointment**: from the calendar, finds the best new time and re-plans both days.
- **Sub-contractor**: when nobody fits well (below a set match %), the lead can be sent to a sub-contractor list (and to Workiz as a lead).
- **Preferences** (all soft, they lower the score instead of blocking): longest drive between appointments, jobs per day, driving per day, service radius, sub-contractor threshold, working hours and days, arrival window, job length.
- **Demo mode** with 30 Maryland jobs and 6 technicians.

## Run it

```bash
npm install
cp .env.example .env.local   # set SESSION_SECRET (32+ random characters)
npm run dev
npm test                     # routing engine tests
```

## How it works

- `src/lib/engine.ts`: scheduling engine (insertion + branch-and-bound day re-planning under arrival windows, soft-preference scoring).
- `src/lib/workiz.ts`: Workiz connector (v2 Bearer key, falls back to v1 token). Field names are read tolerantly; untested against a live account until the first customer key.
- `src/lib/geo.ts`: zip codes resolve offline; full addresses use the free US Census geocoder.
- Drive times are estimates from distance (road factor and speed curve). The map draws real road routes from OSRM.
- The Workiz key is stored only inside an AES-256-GCM encrypted, httpOnly cookie.
