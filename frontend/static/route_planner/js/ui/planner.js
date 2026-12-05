/* ============================================================
   ui/planner.js — validation, loading state, request lifecycle
   Exposes: FuelRoute.Planner
   ============================================================ */

(function (FR) {
  'use strict';

  var U = FR.util;
  var $ = U.$, toast = U.toast;
  var els = FR.els, state = FR.state;

  /* ------------------------------------------------------------------
   * Plan flow
   * ------------------------------------------------------------------ */
  function validate() {
    var ok = true;
    [els.start, els.finish].forEach(function (input, i) {
      var field = i === 0 ? els.startField : els.finishField;
      if (!input.value.trim()) {
        field.classList.add('is-invalid');
        ok = false;
      } else {
        field.classList.remove('is-invalid');
      }
    });
    return ok;
  }

  function setLoading(on) {
    state.loading = on;
    els.plan.disabled = on;
    els.plan.classList.toggle('is-loading', on);
    els.plan.querySelector('.cta-label').textContent = on ? 'Optimizing…' : 'Optimize fuel stops';
    els.loadingOverlay.hidden = !on;
    if (on) els.emptyOverlay.hidden = true;
  }

  function run() {
    if (state.loading) return;
    if (!validate()) {
      toast('Enter both a start and a finish inside the USA', 'warn');
      return;
    }
    var startQ = els.start.value.trim();
    var finishQ = els.finish.value.trim();

    setLoading(true);
    FR.Results.showSkeleton();

    FR.api.fetchRoute(startQ, finishQ)
      .then(function (data) {
        state.result = data;
        state.selected = null;
        FR.Results.render(data);
      })
      .catch(function (err) {
        els.results.hidden = true;
        els.emptyOverlay.hidden = false;
        FR.Tracker.reset();
        toast('Could not build a route: ' + (err && err.message ? err.message : 'unknown error'), 'warn');
      })
      .then(function () {
        setLoading(false);
      });
  }

  FR.Planner = { run: run, validate: validate, setLoading: setLoading };

})(window.FuelRoute = window.FuelRoute || {});
