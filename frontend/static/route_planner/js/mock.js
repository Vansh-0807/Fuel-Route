/* ============================================================
 * mock.js — offline stand-in for the Django API.
 *
 * The real backend exposes:
 *   GET /api/route/?start=<place>&finish=<place>
 * and returns the payload produced by buildRoute() below.
 * This file exists only so the UI can be exercised before the
 * Django endpoint is wired up. Remove the <script> tag to go live.
 * ============================================================ */
(function (global) {
  'use strict';

  var MPG = 10;
  var MAX_RANGE = 500;      // miles
  var TANK_GAL = 50;        // 500 mi / 10 mpg
  var SAFETY_MARGIN = 28;   // keep a small reserve between stops

  var CITIES = [
    ['Chicago', 'IL', 41.8781, -87.6298],
    ['Dallas', 'TX', 32.7767, -96.797],
    ['Los Angeles', 'CA', 34.0522, -118.2437],
    ['New York', 'NY', 40.7128, -74.006],
    ['Denver', 'CO', 39.7392, -104.9903],
    ['Atlanta', 'GA', 33.749, -84.388],
    ['Seattle', 'WA', 47.6062, -122.3321],
    ['Miami', 'FL', 25.7617, -80.1918],
    ['Phoenix', 'AZ', 33.4484, -112.074],
    ['Salt Lake City', 'UT', 40.7608, -111.891],
    ['Kansas City', 'MO', 39.0997, -94.5786],
    ['Nashville', 'TN', 36.1627, -86.7816],
    ['Portland', 'OR', 45.5152, -122.6784],
    ['San Antonio', 'TX', 29.4241, -98.4936],
    ['Las Vegas', 'NV', 36.1699, -115.1398],
    ['Minneapolis', 'MN', 44.9778, -93.265],
    ['Detroit', 'MI', 42.3314, -83.0458],
    ['Houston', 'TX', 29.7604, -95.3698],
    ['Boston', 'MA', 42.3601, -71.0589],
    ['San Francisco', 'CA', 37.7749, -122.4194],
    ['St. Louis', 'MO', 38.627, -90.1994],
    ['Indianapolis', 'IN', 39.7684, -86.1581],
    ['Columbus', 'OH', 39.9612, -82.9988],
    ['Charlotte', 'NC', 35.2271, -80.8431],
    ['Albuquerque', 'NM', 35.0844, -106.6504],
    ['Omaha', 'NE', 41.2565, -95.9345],
    ['Oklahoma City', 'OK', 35.4676, -97.5164],
    ['Memphis', 'TN', 35.1495, -90.049],
    ['New Orleans', 'LA', 29.9511, -90.0715],
    ['Orlando', 'FL', 28.5383, -81.3792],
    ['Cleveland', 'OH', 41.4993, -81.6944],
    ['Pittsburgh', 'PA', 40.4406, -79.9959],
    ['Buffalo', 'NY', 42.8864, -78.8784],
    ['Boise', 'ID', 43.615, -116.2023],
    ['Cheyenne', 'WY', 41.14, -104.8202],
    ['Flagstaff', 'AZ', 35.1983, -111.6513],
    ['Sacramento', 'CA', 38.5816, -121.4944],
    ['San Diego', 'CA', 32.7157, -117.1611],
    ['El Paso', 'TX', 31.7619, -106.485],
    ['Spokane', 'WA', 47.6588, -117.426],
    ['Billings', 'MT', 45.7833, -108.5007],
    ['Des Moines', 'IA', 41.5868, -93.625],
    ['Little Rock', 'AR', 34.7465, -92.2896],
    ['Louisville', 'KY', 38.2527, -85.7585],
    ['Reno', 'NV', 39.5296, -119.8138],
    ['Tucson', 'AZ', 32.2226, -110.9747],
    ['Wichita', 'KS', 37.6872, -97.3301],
    ['Fargo', 'ND', 46.8772, -96.7898],
    ['Richmond', 'VA', 37.5407, -77.436],
    ['Savannah', 'GA', 32.0809, -81.0912]
  ].map(function (c) {
    return { city: c[0], state: c[1], lat: c[2], lon: c[3], label: c[0] + ', ' + c[1] };
  });

  var BRANDS = [
    "Pilot Travel Center", "Love's Travel Stop", "TA Travel Center", "Flying J Travel Plaza",
    "QuikTrip", "Buc-ee's", "Sapp Bros Travel Center", "Casey's General Store",
    "Sheetz", "Circle K", "Kwik Trip", "TravelCenters of America"
  ];

  /* ---------- geo helpers ---------- */
  function toRad(d) { return (d * Math.PI) / 180; }

  function haversine(a, b) {
    var R = 3958.8;
    var dLat = toRad(b.lat - a.lat);
    var dLon = toRad(b.lon - a.lon);
    var s =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
  }

  function hash(str) {
    var h = 2166136261 >>> 0;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h >>> 0;
  }

  function rngFrom(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function nearestCity(lat, lon, exclude) {
    var best = CITIES[0], bestD = Infinity;
    for (var i = 0; i < CITIES.length; i++) {
      var c = CITIES[i];
      if (exclude && exclude.indexOf(c.label) > -1) continue;
      var d = haversine({ lat: lat, lon: lon }, c);
      if (d < bestD) { bestD = d; best = c; }
    }
    return best;
  }

  /* ---------- public: city search for the autocomplete ---------- */
  function searchCities(q, limit) {
    q = (q || '').trim().toLowerCase();
    limit = limit || 7;
    if (!q) {
      return CITIES.slice(0, limit);
    }
    var starts = [], contains = [];
    for (var i = 0; i < CITIES.length; i++) {
      var c = CITIES[i];
      var hay = (c.city + ' ' + c.state).toLowerCase();
      if (hay.indexOf(q) === 0) starts.push(c);
      else if (hay.indexOf(q) > -1 || c.label.toLowerCase().indexOf(q) > -1) contains.push(c);
    }
    return starts.concat(contains).slice(0, limit);
  }

  function resolvePlace(query) {
    var q = String(query || '').trim();
    var lower = q.toLowerCase().replace(/,\s*/, ' ');
    var match = null;
    for (var i = 0; i < CITIES.length; i++) {
      var c = CITIES[i];
      var full = (c.city + ', ' + c.state).toLowerCase();
      var cityOnly = c.city.toLowerCase();
      if (lower === full || lower === cityOnly || lower === (c.city + ' ' + c.state).toLowerCase()) { match = c; break; }
    }
    if (!match) {
      var hits = searchCities(q, 1);
      match = hits.length ? hits[0] : null;
    }
    if (match) {
      return { query: q, label: match.label, city: match.city, state: match.state, lat: match.lat, lon: match.lon, resolved: true };
    }
    // Unknown text: place it somewhere plausible in the lower 48 (mock only).
    var h = hash(q || 'usa');
    var r = rngFrom(h);
    var lat = 30 + r() * 14;
    var lon = -121 + r() * 44;
    return { query: q, label: q, city: q, state: '', lat: lat, lon: lon, resolved: false };
  }

  /* ---------- price model (illustrative only) ---------- */
  function priceAt(lat, lon, rnd) {
    var west = lon < -117 ? 0.55 : lon < -110 ? 0.18 : 0;
    var northeast = lon > -80 && lat > 38 ? 0.32 : 0;
    var midwest = lon > -98 && lon < -84 && lat > 35 && lat < 45 ? -0.16 : 0;
    var base = 3.02 + west + northeast + midwest + Math.sin(lon / 4.1) * 0.09 - Math.sin(lat / 3.2) * 0.07;
    var p = base + rnd() * 0.6 - 0.2;
    return Math.round(Math.max(2.56, Math.min(4.42, p)) * 1000) / 1000;
  }

  /* ---------- route geometry ----------
   * Cheap corridor search: bucket the trip into slices and pull in the city
   * closest to the straight line inside each slice. Smoothing the result
   * gives a polyline that reads like a highway instead of a ruler line.
   */
  function chaikin(pts, passes) {
    var p = pts;
    for (var k = 0; k < passes; k++) {
      var out = [p[0]];
      for (var i = 0; i < p.length - 1; i++) {
        var a = p[i], b = p[i + 1];
        out.push({ lat: a.lat + (b.lat - a.lat) * 0.25, lon: a.lon + (b.lon - a.lon) * 0.25 });
        out.push({ lat: a.lat + (b.lat - a.lat) * 0.75, lon: a.lon + (b.lon - a.lon) * 0.75 });
      }
      out.push(p[p.length - 1]);
      p = out;
    }
    return p;
  }

  function corridorCities(a, b) {
    var dLat = b.lat - a.lat;
    var dLon = b.lon - a.lon;
    var len2 = dLat * dLat + dLon * dLon || 1e-9;
    var buckets = {};

    for (var i = 0; i < CITIES.length; i++) {
      var c = CITIES[i];
      var t = ((c.lat - a.lat) * dLat + (c.lon - a.lon) * dLon) / len2;
      if (t < 0.06 || t > 0.94) continue;
      var pl = a.lat + dLat * t;
      var pn = a.lon + dLon * t;
      var perp = haversine({ lat: c.lat, lon: c.lon }, { lat: pl, lon: pn });
      if (perp > 155) continue;
      var bucket = Math.round(t / 0.08);
      var cur = buckets[bucket];
      if (!cur || perp < cur.perp) buckets[bucket] = { city: c, perp: perp, t: t };
    }

    return Object.keys(buckets)
      .map(Number)
      .sort(function (x, y) { return x - y; })
      .map(function (k) { return buckets[k].city; });
  }

  function buildGeometry(a, b) {
    var raw = [{ lat: a.lat, lon: a.lon }];
    corridorCities(a, b).forEach(function (c) { raw.push({ lat: c.lat, lon: c.lon }); });
    raw.push({ lat: b.lat, lon: b.lon });
    return chaikin(raw, 2);
  }

  function cumulative(pts) {
    var cum = [0];
    for (var i = 1; i < pts.length; i++) {
      cum.push(cum[i - 1] + haversine(pts[i - 1], pts[i]));
    }
    return cum;
  }

  function pointAt(pts, cum, miles) {
    var total = cum[cum.length - 1];
    if (miles <= 0) return pts[0];
    if (miles >= total) return pts[pts.length - 1];
    var lo = 0, hi = cum.length - 1;
    while (lo < hi - 1) {
      var mid = (lo + hi) >> 1;
      if (cum[mid] <= miles) lo = mid; else hi = mid;
    }
    var span = cum[hi] - cum[lo] || 1;
    var f = (miles - cum[lo]) / span;
    return {
      lat: pts[lo].lat + (pts[hi].lat - pts[lo].lat) * f,
      lon: pts[lo].lon + (pts[hi].lon - pts[lo].lon) * f
    };
  }

  /* ---------- main mock builder ---------- */
  function buildRoute(startQuery, finishQuery) {
    var t0 = (global.performance && performance.now) ? performance.now() : Date.now();
    var start = resolvePlace(startQuery);
    var finish = resolvePlace(finishQuery);

    // Real road distance runs a little longer than the city-to-city polyline.
    var geom = buildGeometry(start, finish);
    var cum = cumulative(geom);
    var polyLen = cum[cum.length - 1] || 1;
    var distance = Math.max(38, polyLen * 1.04);
    var scale = distance / polyLen;
    cum = cum.map(function (d) { return d * scale; });

    var seed = hash(start.label + '|' + finish.label);
    var rnd = rngFrom(seed);

    /* --- choose stop positions: every stop within max range --- */
    var usable = MAX_RANGE - SAFETY_MARGIN;
    var stops = [];
    var pos = 0;
    var guard = 0;
    while (distance - pos > usable && guard++ < 60) {
      var step = usable * (0.78 + rnd() * 0.2); // 390–490 mi
      pos += step;
      if (distance - pos < 45) break; // pointless stop right before the finish
      stops.push(pos);
    }

    /* --- build station records --- */
    var usedBrands = {};
    var stations = stops.map(function (mile, idx) {
      var pt = pointAt(geom, cum, mile);
      var near = nearestCity(pt.lat, pt.lon, [start.label, finish.label]);
      var brand = BRANDS[Math.floor(rnd() * BRANDS.length)];
      if (usedBrands[brand]) brand = "Travel Center";
      usedBrands[brand] = true;
      var cityName = near.city;
      var offset = (rnd() - 0.5) * 0.06;
      var stLat = pt.lat + offset;
      var stLon = pt.lon + offset * 1.3;
      return {
        sequence: idx + 1,
        type: 'stop',
        station: {
          opis_id: 100000 + Math.floor(rnd() * 899999),
          name: brand + ' #' + (100 + Math.floor(rnd() * 899)),
          address: 'I-' + (10 + Math.floor(rnd() * 80)) + ' Exit ' + (1 + Math.floor(rnd() * 320)),
          city: cityName,
          state: near.state,
          lat: Math.round(stLat * 1e6) / 1e6,
          lon: Math.round(stLon * 1e6) / 1e6
        },
        price_per_gallon: priceAt(pt.lat, pt.lon, rnd),
        at_mile: Math.round(mile * 10) / 10
      };
    });

    /* --- departure stop: fuel for the first leg is bought at the origin --- */
    var departure = {
      sequence: 0,
      type: 'start',
      station: {
        opis_id: 900000 + Math.floor(rnd() * 99999),
        name: 'Departure fuel — ' + start.city,
        address: 'City average, ' + (start.state || 'USA'),
        city: start.city,
        state: start.state,
        lat: start.lat,
        lon: start.lon
      },
      price_per_gallon: priceAt(start.lat, start.lon, rnd),
      at_mile: 0
    };

    var plan = [departure].concat(stations);
    var totalCost = 0, totalGal = 0;

    for (var i = 0; i < plan.length; i++) {
      var from = plan[i].at_mile;
      var to = i === plan.length - 1 ? distance : plan[i + 1].at_mile;
      var leg = Math.max(0, to - from);
      var gallons = leg / MPG;
      var cost = gallons * plan[i].price_per_gallon;
      plan[i].leg_miles = Math.round(leg * 10) / 10;
      plan[i].gallons = Math.round(gallons * 100) / 100;
      plan[i].cost = Math.round(cost * 100) / 100;
      totalCost += cost;
      totalGal += gallons;
    }

    // "Unoptimized" baseline for the savings badge: same gallons, ~13% worse pricing.
    var baseline = totalCost * (1.11 + rnd() * 0.07);
    // Price scale describes the fuel stops themselves (departure isn't plotted).
    var prices = (stations.length ? stations : plan).map(function (s) { return s.price_per_gallon; });
    var avgPrice = totalCost / totalGal;

    var durationHours = distance / 58 + stations.length * 0.34;

    var coordinates = geom.map(function (p) {
      return [Math.round(p.lon * 1e6) / 1e6, Math.round(p.lat * 1e6) / 1e6];
    });

    var t1 = (global.performance && performance.now) ? performance.now() : Date.now();

    return {
      ok: true,
      route: {
        start: { query: start.query, label: start.label, lat: start.lat, lon: start.lon },
        finish: { query: finish.query, label: finish.label, lat: finish.lat, lon: finish.lon },
        distance_miles: Math.round(distance * 10) / 10,
        duration_hours: Math.round(durationHours * 100) / 100,
        geometry: { type: 'LineString', coordinates: coordinates }
      },
      vehicle: { max_range_miles: MAX_RANGE, mpg: MPG, tank_gallons: TANK_GAL },
      fuel_stops: plan,
      summary: {
        total_fuel_cost: Math.round(totalCost * 100) / 100,
        total_gallons: Math.round(totalGal * 100) / 100,
        total_distance_miles: Math.round(distance * 10) / 10,
        stop_count: stations.length,
        avg_price_per_gallon: Math.round(avgPrice * 1000) / 1000,
        min_price_per_gallon: Math.min.apply(null, prices),
        max_price_per_gallon: Math.max.apply(null, prices),
        baseline_cost: Math.round(baseline * 100) / 100,
        estimated_savings: Math.round((baseline - totalCost) * 100) / 100
      },
      meta: {
        source: 'mock',
        generated_ms: Math.round((t1 - t0) * 10) / 10,
        stations_in_dataset: 6738,
        max_range_miles: MAX_RANGE,
        algorithm: 'range-aware greedy with price look-ahead'
      }
    };
  }

  global.FUELROUTE_MOCK = {
    cities: CITIES,
    searchCities: searchCities,
    resolvePlace: resolvePlace,
    buildRoute: buildRoute
  };
})(window);
