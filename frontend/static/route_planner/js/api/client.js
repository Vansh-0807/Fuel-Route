/* ============================================================
   api/client.js — talks to GET /api/route/, falls back to mock.js
   Exposes: FuelRoute.api
   ============================================================ */

(function (FR) {
  'use strict';

  var U = FR.util;
  var toast = U.toast;

  /* ------------------------------------------------------------------
   * API
   * ------------------------------------------------------------------ */
  function mockPayload(startQ, finishQ) {
    if (!window.FUELROUTE_MOCK) throw new Error('mock.js not loaded');
    return window.FUELROUTE_MOCK.buildRoute(startQ, finishQ);
  }

  function fetchRoute(startQ, finishQ) {
    if (window.FUELROUTE_DEMO) {
      return Promise.resolve(mockPayload(startQ, finishQ));
    }
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 2600);
    var url = '/api/route/?start=' + encodeURIComponent(startQ) + '&finish=' + encodeURIComponent(finishQ);

    return fetch(url, { headers: { Accept: 'application/json' }, signal: ctrl ? ctrl.signal : undefined })
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        var ct = res.headers.get('content-type') || '';
        if (ct.indexOf('json') === -1) throw new Error('Not JSON — endpoint not wired yet');
        return res.json();
      })
      .then(function (data) {
        if (!data || !data.route || !data.fuel_stops) throw new Error('Unexpected payload shape');
        if (!data.meta) data.meta = { source: 'api' };
        return data;
      })
      .catch(function () {
        toast('API not reachable — showing demo data', 'warn');
        return mockPayload(startQ, finishQ);
      })
      .then(function (data) {
        clearTimeout(timer);
        return data;
      });
  }

  FR.api = { fetchRoute: fetchRoute, mock: mockPayload };

})(window.FuelRoute = window.FuelRoute || {});
