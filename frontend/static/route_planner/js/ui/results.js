/* ============================================================
   ui/results.js — summary + refueling plan rendering
   Exposes: FuelRoute.Results
   ============================================================ */

(function (FR) {
  'use strict';

  var U = FR.util;
  var $ = U.$, esc = U.esc, money = U.money, num = U.num, miles = U.miles, duration = U.duration;
  var els = FR.els, state = FR.state;

  /* ------------------------------------------------------------------
   * Static markup that gets restored after skeletons
   * ------------------------------------------------------------------ */
  var SHELL_HTML = [
    '<div class="card summary-card">',
    '  <div class="total-label"><span class="live-dot"></span>Total fuel cost</div>',
    '  <div class="total"><span class="cur">$</span><span class="int" id="total-int">0</span><span class="frac" id="total-frac">.00</span></div>',
    '  <div><span class="save-pill" id="save-pill" hidden>',
    '    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M5 15l7-7 7 7"/></svg>',
    '    saved <b id="save-amount">$0.00</b>',
    '  </span><span class="save-note">vs. unoptimized stops</span></div>',
    '  <dl class="stat-grid">',
    '    <div class="stat"><dt>Fuel used</dt><dd id="stat-fuel">—</dd></div>',
    '    <div class="stat"><dt>Distance</dt><dd id="stat-distance">—</dd></div>',
    '    <div class="stat"><dt>Drive time</dt><dd id="stat-duration">—</dd></div>',
    '    <div class="stat"><dt>Avg price</dt><dd id="stat-avg">—</dd></div>',
    '  </dl>',
    '</div>',
    '<div class="card stops-card">',
    '  <div class="card-head"><h2>Refueling plan</h2><span class="spacer"></span><span class="chip-count" id="stop-count">0 stops</span></div>',
    '  <ol class="stops" id="stop-list"></ol>',
    '</div>'
  ].join('');

  /* ------------------------------------------------------------------
   * Rendering
   * ------------------------------------------------------------------ */
  function countUp(node, from, to, ms, format) {
    if (!node) return;
    var t0 = null;
    var dur = ms || 520;
    function frame(now) {
      if (t0 === null) t0 = now;
      var p = Math.min(1, (now - t0) / dur);
      var eased = 1 - Math.pow(1 - p, 3);
      node.textContent = format(from + (to - from) * eased);
      if (p < 1) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }

  function showSkeleton() {
    els.results.hidden = false;
    els.results.innerHTML =
      '<div class="card"><div class="skeleton">' +
      '<div class="sk-line" style="width:44%;height:9px"></div>' +
      '<div class="sk-line" style="width:62%;height:34px;border-radius:9px"></div>' +
      '<div class="sk-block"></div>' +
      '</div></div>' +
      '<div class="card"><div class="skeleton">' +
      '<div class="sk-line" style="width:38%;height:9px"></div>' +
      '<div class="sk-row"></div><div class="sk-row"></div><div class="sk-row"></div><div class="sk-row"></div>' +
      '</div></div>';
  }

  function restoreResultsShell() {
    // rebuild the results DOM shell if it was replaced by the skeleton
    if ($('#total-int')) return;
    els.results.innerHTML = SHELL_HTML;
    els.totalInt = $('#total-int');
    els.totalFrac = $('#total-frac');
    els.savePill = $('#save-pill');
    els.saveAmount = $('#save-amount');
    els.stFuel = $('#stat-fuel');
    els.stDistance = $('#stat-distance');
    els.stDuration = $('#stat-duration');
    els.stAvg = $('#stat-avg');
    els.stops = $('#stop-list');
    els.stopCount = $('#stop-count');
  }

  function renderResult(data) {
    restoreResultsShell();

    var s = data.summary;
    var stops = data.fuel_stops.filter(function (x) { return x.type !== 'start'; });
    var departure = data.fuel_stops.filter(function (x) { return x.type === 'start'; })[0];

    // Total cost, animated
    var target = s.total_fuel_cost;
    countUp(els.totalInt, 0, Math.floor(target), 620, function (v) { return Math.floor(v).toLocaleString('en-US'); });
    if (els.totalFrac) els.totalFrac.textContent = (target % 1).toFixed(2).slice(1);

    // Savings pill
    if (s.estimated_savings && s.estimated_savings > 0) {
      els.savePill.hidden = false;
      els.saveAmount.textContent = money(s.estimated_savings);
    } else {
      els.savePill.hidden = true;
    }

    els.stFuel.innerHTML = num(s.total_gallons, 1) + '<small>gal</small>';
    els.stDistance.innerHTML = num(s.total_distance_miles, 0) + '<small>mi</small>';
    els.stDuration.innerHTML = duration(data.route.duration_hours);
    els.stAvg.innerHTML = '$' + s.avg_price_per_gallon.toFixed(3) + '<small>/gal</small>';
    els.stopCount.textContent = stops.length + (stops.length === 1 ? ' stop' : ' stops');

    // Stops list
    var min = s.min_price_per_gallon;
    var max = s.max_price_per_gallon;
    var cheapest = stops.reduce(function (a, b) {
      return !a || b.price_per_gallon < a.price_per_gallon ? b : a;
    }, null);

    var rows = [];

    if (departure) {
      rows.push(
        '<li class="stop is-departure" data-key="start" data-mile="0">' +
        '<div class="stop-badge depart"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 19V5M6 11l6-6 6 6"/></svg></div>' +
        '<div class="stop-main">' +
        '<div class="stop-name">Departure fuel · ' + esc(departure.station.city || data.route.start.label) + '</div>' +
        '<div class="stop-meta">Fill for the first leg · <b>' + miles(departure.leg_miles) + '</b></div>' +
        '</div>' +
        '<div class="stop-price">$' + departure.price_per_gallon.toFixed(3).slice(0, 5) +
        '<span>/gal</span><span class="stop-cost">' + money(departure.cost) + '</span></div>' +
        '</li>'
      );
    }

    stops.forEach(function (stop, i) {
      var t = max > min ? (stop.price_per_gallon - min) / (max - min) : 0.5;
      var tier = t < 0.34 ? 'cheap' : t < 0.68 ? 'mid' : 'high';
      var badgeClass = tier === 'cheap' ? '' : tier;
      var isCheapest = cheapest && stop.sequence === cheapest.sequence;

      rows.push(
        '<li class="stop' + (isCheapest ? '' : '') + '" data-key="stop-' + stop.sequence +
        '" data-mile="' + stop.at_mile + '" style="animation-delay:' + (i * 34) + 'ms">' +
        '<div class="stop-badge ' + badgeClass + '">' + stop.sequence + '</div>' +
        '<div class="stop-main">' +
        '<div class="stop-name"><span class="stop-name-text">' + esc(stop.station.name) + '</span>' +
        (isCheapest ? '<span class="tag">cheapest</span>' : '') + '</div>' +
        '<div class="stop-meta">' + esc([stop.station.city, stop.station.state].filter(Boolean).join(', ')) +
        ' · mile <b>' + num(stop.at_mile) + '</b> · <b>' + num(stop.gallons, 1) + ' gal</b></div>' +
        '<div class="price-bar ' + tier + '"><i style="width:' + (26 + t * 74).toFixed(1) + '%"></i></div>' +
        '</div>' +
        '<div class="stop-price">$' + stop.price_per_gallon.toFixed(3).slice(0, 5) +
        '<span>/gal</span><span class="stop-cost">' + money(stop.cost) + '</span></div>' +
        '</li>'
      );
    });

    els.stops.innerHTML = rows.join('');

    // Footer meta
    var meta = data.meta || {};
    els.footerMeta.innerHTML =
      '<span>' + esc(meta.algorithm || 'range-aware optimizer') + '</span>' +
      '<span class="dotsep"></span>' +
      '<span>' + (meta.source === 'mock' ? 'mock' : num(meta.stations_in_dataset || 0) + ' stn') + '</span>' +
      '<span class="dotsep"></span>' +
      '<span>' + (meta.generated_ms != null ? meta.generated_ms + ' ms' : '—') + '</span>';

    // map + distance tracker
    FR.MapView.render(data);
    FR.Tracker.load(data);

    // api badge
    var mock = meta.source === 'mock';
    state.mockMode = mock;
    if (els.apiBadge && els.apiBadgeText) {
      els.apiBadge.classList.toggle('is-mock', mock);
      els.apiBadge.classList.toggle('is-live', !mock);
      els.apiBadgeText.textContent = mock ? 'Mock data' : 'Live API';
    }

    // trip chips over the map
    if (els.tripChips) {
      els.tripChips.innerHTML =
        '<div class="trip-chip"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 18h16M4 6h16M8 14l4-4 4 4"/></svg>' +
        num(data.route.distance_miles, 0) + ' mi <span>·</span> ' + duration(data.route.duration_hours) + '</div>' +
        '<div class="trip-chip"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 3v18M5 8h14"/><circle cx="12" cy="12" r="9"/></svg>' +
        stops.length + ' fuel ' + (stops.length === 1 ? 'stop' : 'stops') + '</div>' +
        '<button type="button" class="trip-chip trip-chip-btn" id="route-weather-btn" title="Check weather along the entire route">' +
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/></svg>' +
        'Route weather</button>';

      var rwBtn = $('#route-weather-btn');
      if (rwBtn && FR.MapView && FR.MapView.toggleRouteWeather) {
        rwBtn.addEventListener('click', FR.MapView.toggleRouteWeather);
      }
    }

    els.emptyOverlay.hidden = true;
    els.loadingOverlay.hidden = true;

    // re-bind hover/click on rows
    bindStopRows();
  }

  function bindStopRows() {
    els.stops.querySelectorAll('.stop').forEach(function (row) {
      var key = row.getAttribute('data-key');
      row.addEventListener('mouseenter', function () { FR.MapView.select(key); });
      row.addEventListener('mouseleave', function () { FR.MapView.select(state.selected, true); });
      row.addEventListener('click', function () {
        if (key === 'start') { FR.MapView.focus('start'); return; }
        state.selected = key;
        FR.MapView.select(key);
        FR.MapView.focus(key);
      });
    });
  }

  FR.Results = {
    render: renderResult,
    showSkeleton: showSkeleton,
    restoreShell: restoreResultsShell,
    bindRows: bindStopRows,
    countUp: countUp
  };

})(window.FuelRoute = window.FuelRoute || {});
