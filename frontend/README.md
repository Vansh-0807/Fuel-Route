# FuelRoute — Frontend

Frontend for the *Backend Django Engineer* assessment: pick a start and finish inside the
USA, see the driving route, the optimal fuel stops, and the total fuel cost.

Stack: **Django template + vanilla JS/CSS**, **Leaflet** map, no build step, no npm.

```
frontend/
├── templates/
│   └── route_planner/
│       └── index.html              # markup only — no inline CSS/JS
├── static/
│   └── route_planner/
│       ├── css/
│       │   ├── tokens.css          # design tokens: dark + light palettes
│       │   ├── base.css            # reset, typography, scrollbars, keyframes
│       │   ├── layout.css          # app shell, top bar, panel frame
│       │   ├── components.css      # cards, trip form, results, stop list
│       │   ├── map.css             # map, markers, overlays, tracker, car
│       │   └── responsive.css      # breakpoints (loaded last)
│       └── js/
│           ├── mock.js             # offline stand-in API — delete when backend is live
│           ├── core/
│           │   ├── utils.js        # formatters, DOM + storage helpers
│           │   ├── dom.js          # cached element refs + shared state
│           │   └── theme.js        # dark / light toggle + persistence
│           ├── api/
│           │   └── client.js       # GET /api/route/ + demo fallback
│           ├── map/
│           │   ├── map-view.js     # Leaflet view + SVG fallback, markers, car
│           │   └── tracker.js      # distance-covered slider / play
│           ├── ui/
│           │   ├── autocomplete.js # US city suggestions
│           │   ├── results.js      # cost summary, stop list, skeleton
│           │   └── planner.js      # plan flow: validate → fetch → render
│           └── main.js             # wiring + boot (loaded last)
├── tools/
│   └── build_preview.py            # inlines the above into ../fuelroute-preview.html
└── README.md
```

`fuelroute-preview.html` (in the workspace root) is a **single self-contained file** built
from the above — open it in any browser to see the finished UI with generated demo data.

### How the JS is organised

Every file is a plain IIFE that hangs its public surface on one global namespace,
`window.FuelRoute` (aliased `FR` inside each file):

```js
(function (FR) {
  'use strict';
  /* ... */
  FR.Tracker = { init: init, load: load, reset: reset };
})(window.FuelRoute = window.FuelRoute || {});
```

| File | Exposes | Responsibility |
| --- | --- | --- |
| `core/utils.js` | `FR.util` | `$`, `esc`, `money`, `num`, `miles`, `duration`, `cssVar`, `debounce`, `toast` |
| `core/dom.js` | `FR.els`, `FR.state` | element lookups + `{ loading, result, selected, mockMode }` |
| `core/theme.js` | `FR.Theme` | `init / apply / current`, `data-theme`, `localStorage` |
| `api/client.js` | `FR.api` | `fetchRoute()` → `/api/route/`, falls back to `mock.js` |
| `map/map-view.js` | `FR.MapView` | `init / render / select / focus / setCar`, Leaflet **or** SVG |
| `map/tracker.js` | `FR.Tracker` | `init / load / reset`, slider + play + passed stops |
| `ui/autocomplete.js` | `FR.Autocomplete.setup()` | city suggestions, keyboard nav |
| `ui/results.js` | `FR.Results` | `render / showSkeleton / restoreShell / bindRows / countUp` |
| `ui/planner.js` | `FR.Planner` | `run / validate / setLoading` |
| `main.js` | — | event wiring + boot |

There is **no bundler**: load order matters and is fixed in `index.html`
(`mock.js` → core → api → map → ui → `main.js`), each with `defer`. Same for CSS
(`tokens` → `base` → `layout` → `components` → `map` → `responsive`). To add a feature,
pick the file that owns that concern and call across modules through `FR.*` — nothing is
shared through bare globals.

---

## 1. Drop it into the Django project

**Settings** (`settings.py`)

```python
TEMPLATES = [{
    "BACKEND": "django.template.backends.django.DjangoTemplates",
    "DIRS": [BASE_DIR / "templates"],        # <- add this
    "APP_DIRS": True,
    "OPTIONS": {"context_processors": [...]},
}]

STATIC_URL = "static/"
STATICFILES_DIRS = [BASE_DIR / "static"]     # <- add this (dev)
```

Copy `templates/route_planner/` and `static/route_planner/` into the project (or into a
`route_planner` app — the paths above assume project-level `templates/` and `static/`).

**Views** (`views.py`)

```python
from django.shortcuts import render
from django.http import JsonResponse


def planner_page(request):
    """Renders the single-page UI."""
    return render(request, "route_planner/index.html")


def route_api(request):
    """The UI calls GET /api/route/?start=...&finish=... and expects the JSON below."""
    start = request.GET.get("start", "").strip()
    finish = request.GET.get("finish", "").strip()
    if not start or not finish:
        return JsonResponse({"ok": False, "error": "start and finish are required"}, status=400)
    payload = build_route_payload(start, finish)   # <- your optimizer
    return JsonResponse(payload)
```

**URLs** (`urls.py`)

```python
from django.urls import path
from . import views

urlpatterns = [
    path("", views.planner_page, name="planner"),
    path("api/route/", views.route_api, name="route-api"),
]
```

Nothing else is required — the page loads Leaflet from the CDN, the rest is local static
files.

---

## 2. API contract the frontend expects

```
GET /api/route/?start=Los%20Angeles%2C%20CA&finish=New%20York%2C%20NY
Content-Type: application/json
```

```json
{
  "ok": true,
  "route": {
    "start":  { "query": "Los Angeles, CA", "label": "Los Angeles, CA", "lat": 34.0522, "lon": -118.2437 },
    "finish": { "query": "New York, NY",    "label": "New York, NY",    "lat": 40.7128, "lon": -74.0060 },
    "distance_miles": 2836.9,
    "duration_hours": 47.67,
    "geometry": { "type": "LineString", "coordinates": [[-118.24, 34.05], [-96.1, 39.2], [-74.0, 40.71]] }
  },
  "vehicle": { "max_range_miles": 500, "mpg": 10, "tank_gallons": 50 },

  "fuel_stops": [
    {
      "sequence": 0,                        // 0 = departure fuel, 1..n = planned stops
      "type": "start",                      // "start" | "stop"
      "station": {
        "opis_id": 900123, "name": "Departure fuel — Los Angeles",
        "address": "City average, CA", "city": "Los Angeles", "state": "CA",
        "lat": 34.0522, "lon": -118.2437
      },
      "price_per_gallon": 3.762,
      "at_mile": 0,
      "leg_miles": 394.0,                   // miles covered until the next stop / finish
      "gallons": 39.4,
      "cost": 148.07
    },
    {
      "sequence": 1, "type": "stop",
      "station": { "opis_id": 123456, "name": "Sheetz #512", "address": "I-40 Exit 198",
                   "city": "Flagstaff", "state": "AZ", "lat": 35.19, "lon": -111.65 },
      "price_per_gallon": 3.533,
      "at_mile": 394.0, "leg_miles": 377.5, "gallons": 37.75, "cost": 133.37
    }
  ],

  "summary": {
    "total_fuel_cost": 860.89,
    "total_gallons": 264.7,
    "total_distance_miles": 2647.0,
    "stop_count": 6,
    "avg_price_per_gallon": 3.253,
    "min_price_per_gallon": 2.988,          // used for marker colour scale
    "max_price_per_gallon": 3.533,
    "estimated_savings": 103.26             // optional -> renders the "saved" pill
  },

  "meta": {                                  // optional
    "source": "api",                         // "api" | "mock"
    "generated_ms": 84.0,                    // shown in the panel footer
    "stations_in_dataset": 6738,
    "algorithm": "range-aware greedy with look-ahead"
  }
}
```

**Field notes**

| Field | Used for |
| --- | --- |
| `route.geometry.coordinates` | `[lon, lat]` pairs (GeoJSON order). Route polyline + map fit. |
| `fuel_stops[].type` | `"start"` renders as the dashed *Departure fuel* row (not a map marker). Omit it if you don't model departure fuel; the total still works. |
| `fuel_stops[].at_mile` | “mile 1,229” in the stop list and popups. |
| `leg_miles`, `gallons`, `cost` | Per-stop detail. Always return them — the row layout depends on them. |
| `summary.min/max_price_per_gallon` | Colour scale for markers/rows (cheap = green, mid = amber, expensive = red). |
| `meta.source` | `"mock"` flips the header badge to *Mock data*; anything else shows *Live API*. |

Notes:

* Extra fields are ignored, so it's safe to return more (e.g. `baseline_cost`, computed route legs).
* Coordinates must be numbers, not strings — Leaflet and the SVG fallback both consume them directly.
* One request per plan; the UI never calls the routing API twice.

---

## 3. Running without a backend (demo mode)

`mock.js` mirrors the contract above so the UI can be demoed and reviewed before the API
exists. It generates a corridor route through real US cities, places a stop every
~390–490 miles (never above the 500-mile limit), prices each one, and computes the totals
so the screens are fully populated.

`api/client.js` behaviour:

1. Calls `GET /api/route/` with a 2.6 s timeout.
2. On any failure (404/HTML, network error, wrong shape) it falls back to mock data and
   shows a *“API not reachable — showing demo data”* toast + the amber **Mock data** badge.
3. If `window.FUELROUTE_DEMO === true` is set before `api/client.js` loads, it skips the request
   entirely (used by the self-contained preview build).

**When the backend is live**, remove one line from `index.html`:

```html
<script src="{% static 'route_planner/js/mock.js' %}"></script>   <!-- delete -->
```

Deep links work too: `/?start=Chicago,%20IL&finish=Dallas,%20TX` auto-runs on load.

---

## 4. Map

* **Primary:** Leaflet 1.9 + Esri *Dark Gray Canvas* base + reference (labels) layer.
  Both are **free and keyless**, and the dark basemap matches the UI. Attribution is
  rendered bottom-right.
  *Heads-up:* CARTO's dark basemap (`basemaps.cartocdn.com`) now answers
  `API KEY REQUIRED`, so it is intentionally **not** used.
* To swap providers, edit the two `L.tileLayer(...)` calls in `map/map-view.js` (`MapView.init`).
  Any `{z}/{x}/{y}` XYZ endpoint works.
* **Offline fallback:** if Leaflet can't load (blocked CDN, sandboxed iframe, no network),
  `map/map-view.js` renders a self-contained SVG map instead — continental-US silhouette, graticule,
  dashed route, and numbered markers with hover/click sync. A small *"Map tiles offline"*
  pill explains the switch. This is why the in-app preview still looks right.

---

## 5. What the UI does

* **Trip form** — US city autocomplete (start/finish, keyboard navigable), swap button,
  clear buttons, vehicle spec strip (500 mi / 10 MPG / 50 gal).
* **Results summary** — animated total fuel cost, savings-vs-unoptimized pill, and
  fuel used / distance / drive time / average price.
* **Refueling plan** — ordered stop list with station name, city & state, distance at
  which you refuel, gallons bought, cost, and a price bar per stop; the cheapest stop is
  tagged. Hovering a row highlights its map marker; clicking pans/opens its popup.
* **Dark / light theme toggle** (top right) — see §5.2.
* **Distance covered tracker** (on the map) — see §5.1.
* **Map overlays** — legend, distance/duration chips, stop count, provider attribution.
* **States** — empty (with three example trips), loading (skeletons + radar), error toast,
  mock-vs-live badge.
* **Responsive** — sidebar + map on desktop; map-first stacked layout under 860 px.

### 5.1 Distance-covered tracker

A panel docked to the bottom of the map answers *“how far has the car gone?”* at any
point of the trip.

* **Big readout** — miles covered + % of the route, with `Remaining`, `Next stop`
  (city and distance to it), `Range left` (miles of fuel since the last refuel) and
  `Time to go`.
* **Scrubber** — drag the slider (mouse, touch or arrow keys) to move the car anywhere on
  the route. Nothing is sent to the server; it's computed from the returned geometry.
* **Play** — the ▶ button drives the route at a readable pace (~13 s for the whole trip),
  moving the car marker, updating every stat, and ticking off stops.
* **Stops already passed** dim in the refueling plan list, and their tick marks on the
  progress bar turn lime, so the driver can see at a glance which stops are behind them.
* **Car marker** — a heading arrow on the route that rotates to follow the road. It works
  in both map modes (Leaflet `divIcon`, and an SVG group in the fallback), and re-orients
  when the map is zoomed or resized.

How the position is derived:

1. `route.geometry.coordinates` are turned into a cumulative-mile array with the haversine
   formula, rescaled so the last value equals `route.distance_miles`.
2. A binary search finds the segment containing the requested mile and interpolates the
   `{lat, lon}` inside it (plus a point ahead for the heading).
3. `MapView.setCar()` places/moves the marker; `Tracker` updates the numbers and the
   `is-passed` state of `[data-mile]` rows.

`Range left` assumes the tank is full at the origin and topped up at each stop — i.e.
`max_range_miles − (miles covered since that stop)`. With `vehicle.max_range_miles` from the
payload it adapts automatically if the backend uses a different range.

The whole feature is inert until a route exists: the panel stays hidden in the empty state.

### 5.2 Dark / light theme

The sun/moon button in the top bar swaps palettes instantly — no reload, nothing lost.

* **First visit** follows the OS (`prefers-color-scheme`); once the user picks a side, that
  choice is stored in `localStorage` under `fuelroute-theme` and wins from then on.
  It also keeps following the OS if the user never touched the toggle.
* **Flash-free startup** — a tiny inline script in `<head>` sets
  `<html data-theme="light|dark">` before the first paint. Keep that snippet if you edit
  the template, otherwise light-mode users see a dark flash.
* **Everything follows, including the map:**
  * Leaflet swaps between Esri *Dark Gray Canvas* and *Light Gray Canvas* tile layers and
    restyles the route polylines (Leaflet bakes colours into the path at creation time).
  * The SVG fallback redraws with theme-aware route / marker / car colours.
  * The distance tracker, results list, popovers and legends all restyle through tokens.
* Accessible: a real `<button>` with `aria-pressed` and a label that flips between
  “Switch to light mode” / “Switch to dark mode”; works with Enter/Space.

**How the tokens work** (`css/tokens.css`): two blocks — `:root` (dark) and
`:root[data-theme="light"]` — define the same variable names, so no component needs a
light-mode override. Two tricks keep it small:

1. `--ink-rgb` holds `255, 255, 255` in dark and `15, 23, 32` in light. Every hairline,
   hover wash and chip is `rgba(var(--ink-rgb), .07)`, so tints invert automatically.
2. `--accent-rgb` / `--shadow-rgb` / `--route-*` / `--map-*` do the same for the lime
   accent, shadows, and the map (silhouette, graticule, route, car).

To add a colour: define it in **both** blocks and use `var(--your-token)` — never hard-code
a hex in a component, or it will be wrong in the other theme.

---

## 6. Design tokens

* **Dark (default):** `#06090c` page, `#0b1117` cards, lime `#c8f75c` for money/route,
  amber `#ffb020` for fuel, green/amber/red price tiers.
* **Light:** `#eef1f5` page, `#ffffff` cards, deep green `#4d7c0f` for money/route,
  `#d97706` for fuel — chosen so text and map strokes keep WCAG-ish contrast on white.

Type is a system sans stack with tabular mono for every number. Both palettes live in
`:root` / `:root[data-theme="light"]` at the top of `css/tokens.css`.

---

## 7. Rebuilding the preview

```bash
python3 tools/build_preview.py      # -> ../fuelroute-preview.html
```

It reads `templates/route_planner/index.html`, then inlines every `<link>`/`<script>`
tag in the order listed in the file (so the module list lives in the template, not in the
build script) and strips the Leaflet CDN tags, which a sandboxed preview iframe cannot
fetch. Re-run it after any edit under `static/`.

---

## 8. Assumptions

* Fuel is bought at each stop **for the leg that follows it** (gallons = leg miles / 10).
  The first leg is bought at the origin and appears as the *Departure fuel* row, so
  `sum(gallons) == total_distance / 10` and `sum(cost) == total_fuel_cost`.
* Stops in the mock generator never exceed 500 miles apart; the frontend does not
  re-validate that — it renders whatever the API returns, so it's on the backend to
  enforce the range constraint.
* `estimated_savings` is illustrative; omit it and the pill simply disappears.
* Mock station names/prices/coordinates are **generated** and labelled as such in the UI —
  they are not from `fuel-prices-for-be-assessment.csv`.
