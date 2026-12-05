/* ============================================================
   core/dom.js — cached element references + shared app state
   Exposes: FuelRoute.els, FuelRoute.state
   ============================================================ */

(function (FR) {
  'use strict';

  var U = FR.util;
  var $ = U.$;

  /* ------------------------------------------------------------------
   * Element refs
   * ------------------------------------------------------------------ */
  var els = {
    start: $('#input-start'),
    finish: $('#input-finish'),
    startAc: $('#ac-start'),
    finishAc: $('#ac-finish'),
    startField: $('#field-start'),
    finishField: $('#field-finish'),
    plan: $('#plan-btn'),
    results: $('#results'),
    stops: $('#stop-list'),
    stopCount: $('#stop-count'),
    totalInt: $('#total-int'),
    totalFrac: $('#total-frac'),
    savePill: $('#save-pill'),
    saveAmount: $('#save-amount'),
    stFuel: $('#stat-fuel'),
    stDistance: $('#stat-distance'),
    stDuration: $('#stat-duration'),
    stAvg: $('#stat-avg'),
    emptyOverlay: $('#map-empty'),
    loadingOverlay: $('#map-loading'),
    footerMeta: $('#footer-meta'),
    apiBadge: $('#api-badge'),
    apiBadgeText: $('#api-badge-text'),
    svgHost: $('#map-svg'),
    mapCol: $('#map'),
    tripChips: $('#trip-chips')
  };

  var state = {
    loading: false,
    result: null,
    selected: null,
    mockMode: !!(window.FUELROUTE_DEMO),
    hasLeaflet: false
  };

  FR.els = els;
  FR.state = state;

})(window.FuelRoute = window.FuelRoute || {});
