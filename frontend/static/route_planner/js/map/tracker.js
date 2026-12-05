/* ============================================================
   map/tracker.js — distance-covered tracker (scrub + play)
   Exposes: FuelRoute.Tracker
   ============================================================ */

(function (FR) {
  'use strict';

  var U = FR.util;
  var $ = U.$, num = U.num, duration = U.duration;

  /* ------------------------------------------------------------------
   * Distance-covered tracker
   * Turns the route geometry into a cumulative mile scale so the driver
   * can scrub (or play) along the trip and read off how far the car has
   * travelled, what's left, which stop is next and the range remaining.
   * ------------------------------------------------------------------ */
  function havMiles(a, b) {
    var R = 3958.8;
    function rad(d) { return (d * Math.PI) / 180; }
    var dLat = rad(b.lat - a.lat);
    var dLon = rad(b.lon - a.lon);
    var s = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
  }

  var Tracker = (function () {
    var el = {};
    var st = { data: null, cum: null, total: 0, miles: 0, playing: false, raf: 0, last: 0 };
    var rangeMiles = 500;

    function init() {
      el.root = $('#tracker');
      if (!el.root) return;
      el.range = $('#trk-range');
      el.fill = $('#trk-fill');
      el.knob = $('#trk-knob');
      el.ticks = $('#trk-ticks');
      el.covered = $('#trk-covered');
      el.pct = $('#trk-pct');
      el.remaining = $('#trk-remaining');
      el.next = $('#trk-next');
      el.rangeLeft = $('#trk-range-left');
      el.timeToGo = $('#trk-time-to-go');
      el.play = $('#trk-play');

      el.range.addEventListener('input', function () {
        pause();
        set(parseFloat(el.range.value));
      });
      el.play.addEventListener('click', function () {
        if (st.playing) pause(); else play();
      });
    }

    function stops() {
      return (st.data && st.data.fuel_stops ? st.data.fuel_stops : []).filter(function (s) {
        return s.type !== 'start';
      });
    }

    function pointAt(miles) {
      var coords = st.data.route.geometry.coordinates;
      var cum = st.cum;
      var total = cum[cum.length - 1] || 1;
      miles = Math.max(0, Math.min(total, miles));

      var lo = 0, hi = cum.length - 1;
      while (lo < hi - 1) {
        var mid = (lo + hi) >> 1;
        if (cum[mid] <= miles) lo = mid; else hi = mid;
      }
      var span = cum[hi] - cum[lo] || 1;
      var f = (miles - cum[lo]) / span;

      function at(i) { return { lat: coords[i][1], lon: coords[i][0] }; }
      var p = at(lo), q = at(hi);
      var here = { lat: p.lat + (q.lat - p.lat) * f, lon: p.lon + (q.lon - p.lon) * f };

      // heading: aim at the end of the current segment, falling back to the
      // previous one when the car sits exactly on a vertex
      var ahead = q;
      if (here.lat === q.lat && here.lon === q.lon && lo > 0) ahead = at(lo - 1);
      if (here.lat === ahead.lat && here.lon === ahead.lon && hi + 1 < coords.length) ahead = at(hi + 1);
      return { here: here, ahead: ahead };
    }

    function buildScale(data) {
      var coords = data.route.geometry.coordinates;
      var cum = [0];
      for (var i = 1; i < coords.length; i++) {
        cum.push(cum[i - 1] + havMiles(
          { lat: coords[i - 1][1], lon: coords[i - 1][0] },
          { lat: coords[i][1], lon: coords[i][0] }
        ));
      }
      var geomTotal = cum[cum.length - 1] || 1;
      var scale = (data.route.distance_miles || geomTotal) / geomTotal;
      for (var j = 0; j < cum.length; j++) cum[j] *= scale;
      st.cum = cum;
      st.total = cum[cum.length - 1] || 0;
    }

    function load(data) {
      if (!el.root) return;
      pause();
      st.data = data;
      buildScale(data);
      rangeMiles = (data.vehicle && data.vehicle.max_range_miles) || 500;

      el.range.max = String(Math.max(1, Math.round(st.total)));
      el.ticks.innerHTML = stops().map(function (s) {
        var pct = st.total ? (s.at_mile / st.total) * 100 : 0;
        return '<i class="trk-tick" data-mile="' + s.at_mile + '" style="left:' + pct.toFixed(2) + '%" ' +
          'title="Stop ' + s.sequence + ' · mile ' + num(s.at_mile) + '"></i>';
      }).join('');

      el.root.hidden = !(st.total > 0);
      set(0);
    }

    function set(miles) {
      if (!st.data || !st.total) return;
      var m = Math.max(0, Math.min(st.total, miles));
      st.miles = m;
      var pct = (m / st.total) * 100;
      var list = stops();

      el.range.value = String(m);
      el.fill.style.width = pct + '%';
      el.knob.style.left = pct + '%';
      el.covered.textContent = num(Math.round(m));
      el.pct.textContent = Math.round(pct) + '%';
      el.remaining.textContent = num(Math.round(st.total - m)) + ' mi';

      // range left since the last place we refuelled
      var lastRefuel = 0;
      for (var i = 0; i < list.length; i++) {
        if (list[i].at_mile <= m + 0.5) lastRefuel = list[i].at_mile;
      }
      var left = Math.max(0, rangeMiles - (m - lastRefuel));
      el.rangeLeft.textContent = num(Math.round(left)) + ' mi';
      el.rangeLeft.classList.toggle('low', left < 80);

      // next stop ahead
      var nextStop = null;
      for (var k = 0; k < list.length; k++) {
        if (list[k].at_mile > m + 0.5) { nextStop = list[k]; break; }
      }
      if (nextStop) {
        el.next.textContent = nextStop.station.city + ' · ' + num(Math.round(nextStop.at_mile - m)) + ' mi';
        el.next.title = nextStop.station.name + ' · $' + nextStop.price_per_gallon.toFixed(3) + '/gal';
      } else if (st.total - m < 1) {
        el.next.textContent = 'Arrived at destination';
        el.next.removeAttribute('title');
      } else {
        el.next.textContent = 'Finish · ' + num(Math.round(st.total - m)) + ' mi';
        el.next.removeAttribute('title');
      }

      el.timeToGo.textContent = st.total - m < 1
        ? 'Arrived'
        : duration((st.data.route.duration_hours || 0) * (1 - m / st.total));

      var pt = pointAt(m);
      FR.MapView.setCar({ here: pt.here, next: pt.ahead });

      el.ticks.querySelectorAll('.trk-tick').forEach(function (t) {
        t.classList.toggle('passed', parseFloat(t.getAttribute('data-mile')) <= m + 0.5);
      });
      document.querySelectorAll('.stop[data-mile]').forEach(function (row) {
        row.classList.toggle('is-passed', parseFloat(row.getAttribute('data-mile')) <= m + 0.5);
      });
    }

    function play() {
      if (!st.total) return;
      if (st.miles >= st.total - 0.5) set(0);
      st.playing = true;
      st.last = 0;
      el.play.classList.add('is-playing');
      st.raf = requestAnimationFrame(tick);
    }

    function pause() {
      st.playing = false;
      if (el.play) el.play.classList.remove('is-playing');
      if (st.raf) cancelAnimationFrame(st.raf);
      st.raf = 0;
    }

    function tick(ts) {
      if (!st.playing) return;
      if (!st.last) st.last = ts;
      var dt = Math.min(0.12, (ts - st.last) / 1000);
      st.last = ts;
      set(st.miles + (st.total / 13) * dt); // a full route plays in ~13s
      if (st.miles >= st.total) { set(st.total); pause(); return; }
      st.raf = requestAnimationFrame(tick);
    }

    function reset() {
      pause();
      st.data = null;
      st.total = 0;
      st.miles = 0;
      if (el.root) el.root.hidden = true;
      FR.MapView.setCar(null);
    }

    return { init: init, load: load, reset: reset };
  })();

  FR.Tracker = Tracker;

})(window.FuelRoute = window.FuelRoute || {});
