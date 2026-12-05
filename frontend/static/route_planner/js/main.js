/* ============================================================
   main.js — wiring and boot
   Loaded last: expects every other module on window.FuelRoute.
   ============================================================ */

(function (FR) {
  'use strict';

  var U = FR.util;
  var $ = U.$;
  var els = FR.els, state = FR.state;

  /* ------------------------------------------------------------------
   * Wiring
   * ------------------------------------------------------------------ */
  function wire() {
    FR.Autocomplete.setup(els.start, els.startAc, els.startField);
    FR.Autocomplete.setup(els.finish, els.finishAc, els.finishField);

    els.plan.addEventListener('click', FR.Planner.run);

    $('#swap-btn').addEventListener('click', function () {
      var a = els.start.value;
      els.start.value = els.finish.value;
      els.finish.value = a;
      els.startField.classList.remove('is-invalid');
      els.finishField.classList.remove('is-invalid');
    });

    document.querySelectorAll('.ghost-x').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var input = btn.parentElement.querySelector('input');
        input.value = '';
        input.focus();
        btn.parentElement.parentElement.classList.remove('is-invalid');
      });
    });

    document.querySelectorAll('.example-trip').forEach(function (btn) {
      btn.addEventListener('click', function () {
        els.start.value = btn.getAttribute('data-start');
        els.finish.value = btn.getAttribute('data-finish');
        FR.Planner.run();
      });
    });

    // Route summary chips are re-rendered; delegate nothing else here.
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        FR.MapView.select(null);
      }
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') FR.Planner.run();
    });

    els.results.hidden = true;
  }

  /* ------------------------------------------------------------------
   * Boot
   * ------------------------------------------------------------------ */
  function boot() {
    FR.MapView.init();
    FR.Tracker.init();
    FR.Theme.init();
    wire();

    // Prefill from ?start=&finish= so the page is shareable.
    try {
      var params = new URLSearchParams(window.location.search);
      var pre = window.FUELROUTE_PREFILL || null;
      var startVal = params.get('start') || (pre && pre.start) || '';
      var finishVal = params.get('finish') || (pre && pre.finish) || '';
      if (startVal) els.start.value = startVal;
      if (finishVal) els.finish.value = finishVal;
      if (startVal && finishVal) setTimeout(FR.Planner.run, 260);
    } catch (err) { /* URLSearchParams unsupported — ignore */ }


    if (window.FUELROUTE_DEMO && els.apiBadge && els.apiBadgeText) {
      els.apiBadge.classList.add('is-mock');
      els.apiBadgeText.textContent = 'Mock data';
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }

})(window.FuelRoute = window.FuelRoute || {});
