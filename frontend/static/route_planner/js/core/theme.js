/* ============================================================
   core/theme.js — dark / light theme controller
   Persisted in localStorage, falls back to the OS preference.
   Exposes: FuelRoute.Theme
   ============================================================ */

(function (FR) {
  'use strict';

  var U = FR.util;
  var $ = U.$;

  /* ------------------------------------------------------------------
   * Theme (dark / light)
   * Persisted in localStorage; falls back to the OS preference.
   * ------------------------------------------------------------------ */
  var Theme = (function () {
    var KEY = 'fuelroute-theme';
    var current = 'dark';
    var btn = null;

    function stored() {
      try { return localStorage.getItem(KEY); } catch (e) { return null; }
    }

    function apply(mode, persist) {
      current = mode === 'light' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', current);
      if (persist) {
        try { localStorage.setItem(KEY, current); } catch (e) {}
      }
      if (btn) {
        var label = current === 'light' ? 'Switch to dark mode' : 'Switch to light mode';
        btn.setAttribute('aria-label', label);
        btn.setAttribute('title', label);
        btn.setAttribute('aria-pressed', current === 'light' ? 'true' : 'false');
      }
      var meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.setAttribute('content', current === 'light' ? '#eef1f5' : '#06090c');
      FR.MapView.applyTheme(current);
    }

    function init() {
      btn = $('#theme-toggle');
      var prefers = window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches
        ? 'light'
        : 'dark';
      apply(stored() || prefers, false);

      if (btn) {
        btn.addEventListener('click', function () {
          apply(current === 'light' ? 'dark' : 'light', true);
        });
      }

      if (window.matchMedia) {
        var mq = window.matchMedia('(prefers-color-scheme: light)');
        var onChange = function (e) {
          if (!stored()) apply(e.matches ? 'light' : 'dark', false);
        };
        if (mq.addEventListener) mq.addEventListener('change', onChange);
        else if (mq.addListener) mq.addListener(onChange);
      }
    }

    return { init: init, apply: apply, current: function () { return current; } };
  })();

  FR.Theme = Theme;

})(window.FuelRoute = window.FuelRoute || {});
