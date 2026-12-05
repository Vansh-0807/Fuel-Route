/* ============================================================
   map/map-view.js — Leaflet map with an inline-SVG fallback
   Exposes: FuelRoute.MapView
   ============================================================ */

(function (FR) {
  'use strict';

  var U = FR.util;
  var $ = U.$, esc = U.esc, money = U.money, num = U.num, miles = U.miles,
      duration = U.duration, cssVar = U.cssVar, debounce = U.debounce;
  var state = FR.state;

  /* ------------------------------------------------------------------
   * Map — Leaflet when available, inline SVG schematic otherwise
   * ------------------------------------------------------------------ */
  var MapView = (function () {
    var KX = Math.cos((39 * Math.PI) / 180); // lon -> x compression

    function palette() {
      return {
        cheap: cssVar('--tier-cheap', '#4ade80'),
        mid: cssVar('--tier-mid', '#ffb020'),
        high: cssVar('--tier-high', '#f8717a'),
        start: cssVar('--lime', '#c8f75c'),
        end: cssVar('--amber', '#ffb020'),
        stroke: cssVar('--mk-stroke', 'rgba(6,10,14,.9)'),
        ink: cssVar('--mk-ink', '#08110a'),
        mapBg: cssVar('--map-bg', '#0a0f14')
      };
    }

    // Coarse continental-US silhouette (lat, lon) — decorative map backdrop.
    var US = [
      [48.4, -124.7], [47.0, -124.2], [46.3, -124.0], [45.5, -123.9], [43.3, -124.4],
      [42.0, -124.3], [40.4, -124.4], [39.0, -123.8], [38.3, -123.0], [37.9, -122.6],
      [37.0, -122.2], [36.3, -121.9], [35.4, -120.9], [34.5, -120.5], [34.0, -118.8],
      [33.6, -117.9], [32.5, -117.1], [32.6, -114.8], [31.4, -111.1], [31.5, -108.2],
      [31.1, -106.4], [31.0, -105.0], [29.8, -104.4], [29.5, -102.4], [29.0, -101.4],
      [28.0, -100.0], [26.9, -99.1], [26.0, -97.1], [27.8, -97.2], [28.6, -96.0],
      [29.2, -94.8], [29.6, -93.5], [29.2, -91.3], [29.0, -90.2], [29.6, -89.4],
      [30.2, -88.5], [30.4, -87.4], [30.3, -86.3], [30.1, -85.2], [29.7, -84.0],
      [28.0, -82.8], [26.7, -82.2], [25.2, -81.1], [25.0, -80.4], [26.3, -80.1],
      [27.8, -80.4], [29.0, -80.9], [30.7, -81.4], [32.0, -80.9], [32.8, -79.9],
      [34.0, -78.0], [35.2, -75.5], [36.5, -75.9], [37.5, -76.0], [38.0, -75.0],
      [38.9, -74.9], [39.5, -74.3], [40.6, -73.8], [41.0, -72.0], [41.5, -70.5],
      [42.4, -70.9], [43.5, -70.2], [44.8, -67.0], [45.9, -67.5], [47.3, -68.0],
      [47.0, -69.0], [45.3, -70.9], [45.0, -71.5], [44.0, -76.5], [43.2, -79.0],
      [42.9, -78.9], [42.3, -82.5], [43.0, -82.4], [43.6, -82.6], [45.0, -83.4],
      [45.8, -84.7], [46.5, -84.4], [46.8, -87.5], [47.9, -89.5], [48.0, -92.0],
      [49.0, -95.0], [49.0, -123.0], [48.4, -124.7]
    ];

    var mode = null;
    var leaflet = null;
    var payload = null;
    var markers = {};
    var svgState = null;
    var carState = null;
    var carMarker = null;

    function px(lat, lon) { return { x: lon * KX, y: -lat }; }

    function hasLeaflet() {
      return typeof window.L !== 'undefined' && !window.__leafletFailed && !!window.L.map;
    }

    function init() {
      var host = $('#map');
      var svg = $('#map-svg');
      var foot = $('#map-foot-note');

      if (hasLeaflet()) {
        mode = 'leaflet';
        svg.style.display = 'none';
        host.style.display = '';
        leaflet = {
          map: window.L.map(host, {
            zoomControl: false,
            minZoom: 3,
            maxZoom: 16,
            worldCopyJump: true,
            zoomSnap: 0.25
          }),
          layer: null
        };
        // Esri "Gray Canvas" basemaps — free, keyless, and available in both tones
        // so the basemap can follow the light/dark theme.
        var ESRI = 'https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/';
        function canvasTiles(kind) {
          return window.L.layerGroup([
            window.L.tileLayer(ESRI + 'World_' + kind + '_Base/MapServer/tile/{z}/{y}/{x}', {
              maxZoom: 16,
              attribution: 'Esri, HERE, Garmin, &copy; OpenStreetMap contributors'
            }),
            window.L.tileLayer(ESRI + 'World_' + kind + '_Reference/MapServer/tile/{z}/{y}/{x}', { maxZoom: 16 })
          ]);
        }
        leaflet.tilesDark = canvasTiles('Dark_Gray');
        leaflet.tilesLight = canvasTiles('Light_Gray');
        var startLight = document.documentElement.getAttribute('data-theme') === 'light';
        (startLight ? leaflet.tilesLight : leaflet.tilesDark).addTo(leaflet.map);
        window.L.control.zoom({ position: 'bottomright' }).addTo(leaflet.map);
        leaflet.map.setView([39.2, -96.5], 4.25);
        leaflet.layer = window.L.layerGroup().addTo(leaflet.map);
        leaflet.map.on('zoomend', paintCarLeaflet);
        if (foot) foot.hidden = true;
      } else {
        mode = 'svg';
        host.style.display = 'none';
        svg.style.display = '';
        if (foot) foot.hidden = false;
        drawBase();
      }
      window.addEventListener('resize', debounce(function () {
        if (mode === 'leaflet' && leaflet) leaflet.map.invalidateSize();
        else if (payload) drawSvg(payload);
        else drawBase();
      }, 160));
    }

    /* ---------------- Leaflet rendering ---------------- */
    function leafletTier(price, min, max) {
      var t = max > min ? (price - min) / (max - min) : 0.5;
      return t < 0.34 ? 'cheap' : t < 0.68 ? 'mid' : 'high';
    }

    function stopIcon(label, tier, isPin) {
      var html = isPin
        ? '<div class="mk-pin ' + (isPin === 'end' ? 'end' : '') + '"><span>' + label + '</span></div>'
        : '<div class="mk ' + tier + '"><span>' + label + '</span></div>';
      return window.L.divIcon({
        className: 'mk-anchor',
        html: html,
        iconSize: isPin ? [28, 28] : [26, 26],
        iconAnchor: isPin ? [14, 14] : [13, 13],
        popupAnchor: [0, -16]
      });
    }

    var weatherSeq = 0;
    var routeWeatherSeq = 0;

    function stationMetaForKey(key) {
      if (!payload || !key) return null;
      if (key === 'start') {
        return {
          lat: payload.route.start.lat,
          lon: payload.route.start.lon,
          label: payload.route.start.label || 'Origin'
        };
      }
      if (key === 'end') {
        return {
          lat: payload.route.finish.lat,
          lon: payload.route.finish.lon,
          label: payload.route.finish.label || 'Destination'
        };
      }
      var stops = payload.fuel_stops || [];
      for (var i = 0; i < stops.length; i++) {
        if ('stop-' + stops[i].sequence === key) {
          var st = stops[i].station;
          return {
            lat: st.lat,
            lon: st.lon,
            label: st.name + (st.city ? ' · ' + st.city + (st.state ? ', ' + st.state : '') : '')
          };
        }
      }
      return null;
    }

    function hideWeatherCard() {
      var card = $('#station-weather');
      if (card) card.hidden = true;
    }

    function hideRouteWeatherCard() {
      var card = $('#route-weather');
      if (card) card.hidden = true;
      var btn = $('#route-weather-btn');
      if (btn) btn.classList.remove('is-active');
    }

    function buildRouteWaypoints() {
      if (!payload) return [];
      var wps = [{
        key: 'start',
        badge: 'A',
        lat: payload.route.start.lat,
        lon: payload.route.start.lon,
        label: payload.route.start.label || 'Origin',
        mileText: '0 mi · Start'
      }];

      var stops = (payload.fuel_stops || []).filter(function (s) { return s.type !== 'start'; });
      if (stops.length > 0) {
        stops.forEach(function (s) {
          var place = [s.station.city, s.station.state].filter(Boolean).join(', ') || s.station.name;
          wps.push({
            key: 'stop-' + s.sequence,
            badge: String(s.sequence),
            lat: s.station.lat,
            lon: s.station.lon,
            label: place,
            mileText: 'mile ' + num(s.at_mile)
          });
        });
      } else {
        var coords = (payload.route.geometry && payload.route.geometry.coordinates) || [];
        if (coords.length >= 3) {
          var mid = coords[Math.floor(coords.length / 2)];
          wps.push({
            key: null,
            badge: 'M',
            lat: mid[1],
            lon: mid[0],
            label: 'Route midpoint',
            mileText: 'mile ' + num(Math.round(payload.route.distance_miles / 2))
          });
        }
      }

      wps.push({
        key: 'end',
        badge: 'B',
        lat: payload.route.finish.lat,
        lon: payload.route.finish.lon,
        label: payload.route.finish.label || 'Destination',
        mileText: num(Math.round(payload.route.distance_miles)) + ' mi · Finish'
      });

      if (wps.length > 30) {
        var sampled = [wps[0]];
        var step = (wps.length - 2) / 28;
        for (var j = 1; j <= 28; j++) {
          sampled.push(wps[Math.round(j * step)]);
        }
        sampled.push(wps[wps.length - 1]);
        return sampled;
      }

      return wps;
    }

    function paintRouteWeatherCard(wps, stateObj) {
      var card = $('#route-weather');
      if (!card || !FR.Weather) return;
      card.innerHTML = FR.Weather.renderRouteCard(wps, stateObj);
      card.hidden = false;
      var closeBtn = card.querySelector('.wc-close');
      if (closeBtn) closeBtn.addEventListener('click', hideRouteWeatherCard);
      card.querySelectorAll('.rw-row[data-key]').forEach(function (row) {
        row.addEventListener('click', function () {
          var k = row.getAttribute('data-key');
          if (k) FR.MapView.focus(k);
        });
      });
    }

    function toggleRouteWeather() {
      var card = $('#route-weather');
      var btn = $('#route-weather-btn');
      if (!card || !payload || !FR.Weather) return;

      if (!card.hidden) {
        hideRouteWeatherCard();
        return;
      }

      if (btn) btn.classList.add('is-active');
      var wps = buildRouteWaypoints();
      var reqId = ++routeWeatherSeq;
      paintRouteWeatherCard(wps, { loading: true });

      FR.Weather.fetchRoute(wps)
        .then(function (results) {
          if (reqId === routeWeatherSeq) {
            paintRouteWeatherCard(wps, { results: results });
          }
        })
        .catch(function () {
          if (reqId === routeWeatherSeq) {
            paintRouteWeatherCard(wps, { error: true });
          }
        });
    }

    function paintWeatherCard(label, stateObj) {
      var card = $('#station-weather');
      if (!card || !FR.Weather) return;
      card.innerHTML = FR.Weather.renderCard(label, stateObj);
      card.hidden = false;
      var closeBtn = card.querySelector('.wc-close');
      if (closeBtn) closeBtn.addEventListener('click', hideWeatherCard);
    }

    function showWeatherForKey(key) {
      if (!FR.Weather) return;
      var meta = stationMetaForKey(key);
      if (!meta || meta.lat == null || meta.lon == null) return;
      var reqId = ++weatherSeq;

      paintWeatherCard(meta.label, { loading: true });

      FR.Weather.fetch(meta.lat, meta.lon)
        .then(function (w) {
          var slot = document.querySelector('.pop-weather-slot[data-weather-key="' + key + '"]');
          if (slot) slot.innerHTML = FR.Weather.renderPopup({ data: w });
          if (reqId === weatherSeq) paintWeatherCard(meta.label, { data: w });
        })
        .catch(function () {
          var slot = document.querySelector('.pop-weather-slot[data-weather-key="' + key + '"]');
          if (slot) slot.innerHTML = FR.Weather.renderPopup({ error: true });
          if (reqId === weatherSeq) paintWeatherCard(meta.label, { error: true });
        });
    }

    function popupHtml(stop, key) {
      var s = stop.station;
      var isStart = stop.type === 'start';
      var weatherSlot = FR.Weather
        ? '<div class="pop-weather-slot" data-weather-key="' + esc(key) + '">' +
          FR.Weather.renderPopup({ loading: true }) + '</div>'
        : '';
      return '<div class="pop-title">' + esc(s.name) + '</div>' +
        '<div class="pop-sub">' + esc([s.city, s.state].filter(Boolean).join(', ')) +
        (isStart ? ' · departure fuel' : ' · mile ' + num(stop.at_mile)) + '</div>' +
        '<div class="pop-grid">' +
        '<span>Price</span><b class="pop-price">$' + stop.price_per_gallon.toFixed(3) + '/gal</b>' +
        '<span>Fuel</span><b>' + stop.gallons.toFixed(1) + ' gal</b>' +
        '<span>Cost</span><b>' + money(stop.cost) + '</b>' +
        (isStart ? '' : '<span>Leg</span><b>' + miles(stop.leg_miles) + '</b>') +
        '</div>' +
        weatherSlot;
    }

    function drawLeaflet(data) {
      var L = window.L;
      var min = data.summary.min_price_per_gallon;
      var max = data.summary.max_price_per_gallon;

      leaflet.layer.clearLayers();
      markers = {};

      var coords = data.route.geometry.coordinates.map(function (c) { return [c[1], c[0]]; });
      leaflet.routeGlow = L.polyline(coords, { color: cssVar('--route-line', '#c8f75c'), weight: 11, opacity: 0.16, lineCap: 'round' }).addTo(leaflet.layer);
      leaflet.routeDash = L.polyline(coords, { color: cssVar('--route-dash', '#e6ff9e'), weight: 2, opacity: 0.8, dashArray: '5 12', className: 'route-dash', lineCap: 'round' }).addTo(leaflet.layer);
      leaflet.routeLine = L.polyline(coords, { color: cssVar('--route-line', '#c8f75c'), weight: 3.5, opacity: 0.95, lineCap: 'round', lineJoin: 'round' }).addTo(leaflet.layer);

      // start + finish pins
      markers['start'] = L.marker([data.route.start.lat, data.route.start.lon], {
        icon: stopIcon('A', null, 'start'), zIndexOffset: 400
      }).addTo(leaflet.layer).bindPopup(
        '<div class="pop-title">' + esc(data.route.start.label) + '</div>' +
        '<div class="pop-sub">Trip origin</div>' +
        '<div class="pop-grid"><span>Distance</span><b>' + miles(data.route.distance_miles) + '</b></div>' +
        (FR.Weather ? '<div class="pop-weather-slot" data-weather-key="start">' + FR.Weather.renderPopup({ loading: true }) + '</div>' : '')
      );
      markers['start'].on('popupopen', function () { showWeatherForKey('start'); });

      markers['end'] = L.marker([data.route.finish.lat, data.route.finish.lon], {
        icon: stopIcon('B', null, 'end'), zIndexOffset: 400
      }).addTo(leaflet.layer).bindPopup(
        '<div class="pop-title">' + esc(data.route.finish.label) + '</div>' +
        '<div class="pop-sub">Trip destination</div>' +
        '<div class="pop-grid"><span>Duration</span><b>' + duration(data.route.duration_hours) + '</b></div>' +
        (FR.Weather ? '<div class="pop-weather-slot" data-weather-key="end">' + FR.Weather.renderPopup({ loading: true }) + '</div>' : '')
      );
      markers['end'].on('popupopen', function () { showWeatherForKey('end'); });

      // fuel stops
      data.fuel_stops.forEach(function (stop) {
        if (stop.type === 'start') {
          markers['start'].bindPopup(popupHtml(stop, 'start'));
          return;
        }
        var tier = leafletTier(stop.price_per_gallon, min, max);
        var key = 'stop-' + stop.sequence;
        markers[key] = L.marker([stop.station.lat, stop.station.lon], {
          icon: stopIcon(String(stop.sequence), tier),
          zIndexOffset: 200
        }).addTo(leaflet.layer).bindPopup(popupHtml(stop, key));
        markers[key].on('popupopen', function () { showWeatherForKey(key); });
      });

      var bounds = L.latLngBounds(coords);
      leaflet.map.fitBounds(bounds, {
        padding: L.point(48, 48),
        animate: true,
        duration: 0.7,
        maxZoom: 11
      });
      setTimeout(function () { leaflet.map.invalidateSize(); }, 60);
      paintCarLeaflet();
    }

    /* ---------------- SVG rendering ---------------- */
    // Base layer: continent + graticule, drawn before (and behind) any route.
    function drawBase() {
      var host = $('#map-svg');
      if (!host) return;
      var pw = host.clientWidth || 900;
      var ph = host.clientHeight || 600;

      var nw = px(49.6, -125.2);
      var se = px(24.2, -66.2);
      var cx = (nw.x + se.x) / 2;
      var cy = (nw.y + se.y) / 2;
      var spanX = Math.abs(se.x - nw.x) * 1.04;
      var spanY = Math.abs(se.y - nw.y) * 1.04;

      var aspect = pw / Math.max(1, ph);
      if (spanX / spanY < aspect) spanX = spanY * aspect; else spanY = spanX / aspect;

      var vbX = cx - spanX / 2, vbY = cy - spanY / 2;

      var grid = '';
      for (var glon = -125; glon <= -65; glon += 5) {
        var gx = px(0, glon).x;
        grid += '<line class="grid-line" x1="' + gx + '" y1="' + (vbY - spanY) + '" x2="' + gx + '" y2="' + (vbY + spanY * 2) + '"/>';
      }
      for (var glat = 25; glat <= 50; glat += 5) {
        var gy = px(glat, 0).y;
        grid += '<line class="grid-line" x1="' + (vbX - spanX) + '" y1="' + gy + '" x2="' + (vbX + spanX * 2) + '" y2="' + gy + '"/>';
      }

      var usPath = US.map(function (p, i) {
        var q = px(p[0], p[1]);
        return (i ? 'L' : 'M') + q.x.toFixed(2) + ' ' + q.y.toFixed(2);
      }).join(' ') + ' Z';

      host.innerHTML =
        '<svg viewBox="' + vbX + ' ' + vbY + ' ' + spanX + ' ' + spanY + '" preserveAspectRatio="xMidYMid slice">' +
        '<rect x="' + (vbX - spanX) + '" y="' + (vbY - spanY) + '" width="' + spanX * 3 + '" height="' + spanY * 3 + '" fill="' + palette().mapBg + '"/>' +
        '<g>' + grid + '</g>' +
        '<path class="us-shape" d="' + usPath + '"/>' +
        '</svg>';
    }

    function drawSvg(data) {
      var host = $('#map-svg');
      var pw = host.clientWidth || 900;
      var ph = host.clientHeight || 600;

      var min = data.summary.min_price_per_gallon;
      var max = data.summary.max_price_per_gallon;
      var PAL = palette();

      var routePts = data.route.geometry.coordinates.map(function (c) { return px(c[1], c[0]); });
      var xs = routePts.map(function (p) { return p.x; });
      var ys = routePts.map(function (p) { return p.y; });
      var minX = Math.min.apply(null, xs), maxX = Math.max.apply(null, xs);
      var minY = Math.min.apply(null, ys), maxY = Math.max.apply(null, ys);

      // keep short routes from zooming in absurdly far
      var minSpanX = 9 * KX * 2, minSpanY = 8;
      var cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
      var spanX = Math.max(maxX - minX, minSpanX) * 1.28;
      var spanY = Math.max(maxY - minY, minSpanY) * 1.28;

      var aspect = pw / Math.max(1, ph);
      if (spanX / spanY < aspect) spanX = spanY * aspect; else spanY = spanX / aspect;

      var vbX = cx - spanX / 2, vbY = cy - spanY / 2;

      var unit = Math.max(spanX / pw, spanY / ph); // user units per CSS px
      var markerR = 11.5 * unit;

      // grid
      var grid = '';
      for (var glon = -130; glon <= -60; glon += 5) {
        var gx = px(0, glon).x;
        grid += '<line class="grid-line" x1="' + gx + '" y1="' + (vbY - spanY) + '" x2="' + gx + '" y2="' + (vbY + spanY * 2) + '"/>';
      }
      for (var glat = 20; glat <= 55; glat += 5) {
        var gy = px(glat, 0).y;
        grid += '<line class="grid-line" x1="' + (vbX - spanX) + '" y1="' + gy + '" x2="' + (vbX + spanX * 2) + '" y2="' + gy + '"/>';
      }

      // US silhouette
      var usPath = US.map(function (p, i) {
        var q = px(p[0], p[1]);
        return (i ? 'L' : 'M') + q.x.toFixed(2) + ' ' + q.y.toFixed(2);
      }).join(' ') + ' Z';

      // route
      var d = routePts.map(function (p, i) { return (i ? 'L' : 'M') + p.x.toFixed(3) + ' ' + p.y.toFixed(3); }).join(' ');

      function markerSvg(key, lat, lon, color, label, isPin) {
        var p = px(lat, lon);
        var r = markerR;
        if (isPin) {
          return '<g class="svg-mk" data-key="' + key + '" transform="translate(' + p.x + ',' + p.y + ')">' +
            '<circle class="halo" r="' + r * 2.1 + '" fill="none" stroke="' + color + '" stroke-width="' + 1.5 * unit + '"/>' +
            '<rect class="bubble" x="' + (-r * 0.82) + '" y="' + (-r * 0.82) + '" width="' + r * 1.64 + '" height="' + r * 1.64 +
            '" rx="' + r * 0.34 + '" fill="' + color + '" stroke="' + PAL.stroke + '" stroke-width="' + 1.6 * unit + '"/>' +
            '<text y="' + r * 0.16 + '" style="font-size:' + r * 0.95 + 'px">' + label + '</text>' +
            '<circle class="hit" r="' + r * 2.1 + '"/>' +
            '</g>';
        }
        return '<g class="svg-mk" data-key="' + key + '" transform="translate(' + p.x + ',' + p.y + ')">' +
          '<circle class="halo" r="' + r * 2.1 + '" fill="none" stroke="' + color + '" stroke-width="' + 1.5 * unit + '"/>' +
          '<circle class="bubble" r="' + r + '" fill="' + color + '" stroke="' + PAL.stroke + '" stroke-width="' + 1.8 * unit + '"/>' +
          '<text y="' + r * 0.18 + '" style="font-size:' + r * 1.02 + 'px">' + label + '</text>' +
          '<circle class="hit" r="' + r * 2 + '"/>' +
          '</g>';
      }

      var pins =
        markerSvg('start', data.route.start.lat, data.route.start.lon, PAL.start, 'A', true) +
        markerSvg('end', data.route.finish.lat, data.route.finish.lon, PAL.end, 'B', true);

      var stopsSvg = data.fuel_stops.filter(function (s) { return s.type !== 'start'; }).map(function (s) {
        var tier = leafletTier(s.price_per_gallon, min, max);
        return markerSvg('stop-' + s.sequence, s.station.lat, s.station.lon, PAL[tier], String(s.sequence));
      }).join('');

      host.innerHTML =
        '<svg viewBox="' + vbX + ' ' + vbY + ' ' + spanX + ' ' + spanY + '" preserveAspectRatio="xMidYMid slice">' +
        '<rect x="' + (vbX - spanX) + '" y="' + (vbY - spanY) + '" width="' + spanX * 3 + '" height="' + spanY * 3 + '" fill="' + PAL.mapBg + '"/>' +
        '<g>' + grid + '</g>' +
        '<path class="us-shape" d="' + usPath + '"/>' +
        '<path class="svg-route-glow" d="' + d + '"/>' +
        '<path class="svg-route" d="' + d + '"/>' +
        '<g id="svg-markers">' + pins + stopsSvg + '</g>' +
        '</svg>';

      svgState = { unit: unit };
      wireSvgMarkers(host, data);
      paintCarSvg();
    }

    function wireSvgMarkers(host, data) {
      host.querySelectorAll('.svg-mk').forEach(function (g) {
        var key = g.getAttribute('data-key');
        g.addEventListener('mouseenter', function () { select(key); });
        g.addEventListener('mouseleave', function () { select(state.selected, true); });
        g.addEventListener('click', function () { select(key); onStopActivate(key); });
      });
    }

    function onStopActivate(key) {
      // scroll the matching sidebar row into view and show weather
      var row = document.querySelector('.stop[data-key="' + key + '"]');
      if (row) {
        row.classList.add('is-active');
        row.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
      showWeatherForKey(key);
    }

    /* ---------------- car (distance-covered marker) ---------------- */
    function paintCarLeaflet() {
      if (!leaflet || mode !== 'leaflet') return;
      var L = window.L;
      if (!carState) {
        if (carMarker) { leaflet.map.removeLayer(carMarker); carMarker = null; }
        return;
      }
      var ll = [carState.here.lat, carState.here.lon];
      if (!carMarker) {
        carMarker = L.marker(ll, {
          icon: L.divIcon({
            className: 'car-anchor',
            html: '<div class="car"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M4 3l16 9-16 9 4.6-9z"/></svg></div>',
            iconSize: [30, 30],
            iconAnchor: [15, 15]
          }),
          interactive: false,
          keyboard: false,
          zIndexOffset: 900
        }).addTo(leaflet.map);
      } else {
        carMarker.setLatLng(ll);
      }
      var node = carMarker.getElement();
      if (!node) return;
      var inner = node.querySelector('.car');
      if (!inner) return;
      var a = leaflet.map.latLngToLayerPoint(L.latLng(carState.here.lat, carState.here.lon));
      var b = leaflet.map.latLngToLayerPoint(L.latLng(carState.next.lat, carState.next.lon));
      var deg = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
      if (isFinite(deg)) inner.style.transform = 'rotate(' + deg.toFixed(1) + 'deg)';
    }

    function paintCarSvg() {
      if (mode !== 'svg') return;
      var host = $('#map-svg');
      var svg = host && host.querySelector('svg');
      if (!svg) return;
      var g = svg.querySelector('.svg-car');
      if (!carState) { if (g) g.remove(); return; }

      var unit = svgState && svgState.unit ? svgState.unit : 1;
      var p = px(carState.here.lat, carState.here.lon);
      var q = px(carState.next.lat, carState.next.lon);
      var deg = (Math.atan2(q.y - p.y, q.x - p.x) * 180) / Math.PI;
      var r = 12 * unit;

      if (!g) {
        g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
        g.setAttribute('class', 'svg-car');
        g.innerHTML =
          '<circle class="car-halo" r="' + r * 1.9 + '" fill="' + cssVar('--route-glow', 'rgba(200,247,92,0.14)') + '"/>' +
          '<circle class="car-dot" r="' + r + '" fill="' + cssVar('--car-fill', '#0b1218') + '" stroke="' +
            cssVar('--car-stroke', '#c8f75c') + '" stroke-width="' + 1.7 * unit + '"/>' +
          '<path d="M' + (-r * 0.42) + ' ' + (-r * 0.5) + 'L' + r * 0.62 + ' 0L' + (-r * 0.42) + ' ' + (r * 0.5) +
          'L' + (-r * 0.12) + ' 0Z" fill="' + cssVar('--car-stroke', '#c8f75c') + '"/>';
        svg.appendChild(g);
      } else {
        // keep the geometry in sync if the map was resized
        var halo = g.querySelector('.car-halo');
        var dot = g.querySelector('.car-dot');
        if (halo) halo.setAttribute('r', r * 1.9);
        if (dot) { dot.setAttribute('r', r); dot.setAttribute('stroke-width', 1.7 * unit); }
      }
      g.setAttribute('transform', 'translate(' + p.x.toFixed(2) + ',' + p.y.toFixed(2) + ') rotate(' + deg.toFixed(1) + ')');
    }

    /* ---------------- public API ---------------- */
    return {
      init: init,
      get mode() { return mode; },

      render: function (data) {
        payload = data;
        hideWeatherCard();
        hideRouteWeatherCard();
        if (mode === 'leaflet') drawLeaflet(data);
        else drawSvg(data);
      },

      applyTheme: function (theme) {
        var light = theme === 'light';
        if (mode === 'leaflet' && leaflet) {
          if (leaflet.tilesDark) leaflet.map[light ? 'removeLayer' : 'addLayer'](leaflet.tilesDark);
          if (leaflet.tilesLight) leaflet.map[light ? 'addLayer' : 'removeLayer'](leaflet.tilesLight);
          // vector layers keep the colour they were created with, so restyle them
          var line = cssVar('--route-line', '#c8f75c');
          var dash = cssVar('--route-dash', '#e6ff9e');
          if (leaflet.routeGlow) leaflet.routeGlow.setStyle({ color: line });
          if (leaflet.routeDash) leaflet.routeDash.setStyle({ color: dash });
          if (leaflet.routeLine) leaflet.routeLine.setStyle({ color: line });
        } else if (mode === 'svg') {
          if (payload) drawSvg(payload);
          else drawBase();
        }
      },

      setCar: function (state) {
        carState = state || null;
        if (mode === 'leaflet') paintCarLeaflet();
        else paintCarSvg();
      },

      clear: function () {
        payload = null;
        markers = {};
        carState = null;
        hideWeatherCard();
        hideRouteWeatherCard();
        if (carMarker && leaflet) { leaflet.map.removeLayer(carMarker); carMarker = null; }
        if (mode === 'leaflet' && leaflet) {
          leaflet.layer.clearLayers();
          leaflet.map.setView([39.2, -96.5], 4.25);
        } else {
          drawBase();
        }
      },

      select: function (key, quiet) {
        if (!key) {
          document.querySelectorAll('.stop.is-active').forEach(function (n) { n.classList.remove('is-active'); });
          if (mode === 'leaflet') {
            Object.keys(markers).forEach(function (k) {
              var node = markers[k].getElement();
              if (node) {
                var mk = node.querySelector('.mk, .mk-pin');
                if (mk) mk.classList.remove('is-active');
              }
            });
          } else {
            document.querySelectorAll('.svg-mk.is-active').forEach(function (n) { n.classList.remove('is-active'); });
          }
          if (!quiet) state.selected = null;
          return;
        }
        if (!quiet) state.selected = key;
        document.querySelectorAll('.stop').forEach(function (n) {
          n.classList.toggle('is-active', n.getAttribute('data-key') === key);
        });
        if (mode === 'leaflet') {
          Object.keys(markers).forEach(function (k) {
            var node = markers[k].getElement();
            if (!node) return;
            var mk = node.querySelector('.mk, .mk-pin');
            if (mk) mk.classList.toggle('is-active', k === key);
          });
        } else {
          document.querySelectorAll('.svg-mk').forEach(function (n) {
            n.classList.toggle('is-active', n.getAttribute('data-key') === key);
          });
        }
      },

      focus: function (key) {
        if (!key || !payload) return;
        if (mode === 'leaflet' && markers[key]) {
          leaflet.map.panTo(markers[key].getLatLng(), { animate: true, duration: 0.5 });
          markers[key].openPopup();
        } else {
          this.select(key);
          showWeatherForKey(key);
        }
      },

      toggleRouteWeather: toggleRouteWeather
    };
  })();

  FR.MapView = MapView;

})(window.FuelRoute = window.FuelRoute || {});
