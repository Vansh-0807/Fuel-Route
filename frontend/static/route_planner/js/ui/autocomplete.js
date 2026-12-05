/* ============================================================
   ui/autocomplete.js — US city suggestions for the trip form
   Exposes: FuelRoute.Autocomplete
   ============================================================ */

(function (FR) {
  'use strict';

  var U = FR.util;
  var $ = U.$, esc = U.esc;
  var state = FR.state, els = FR.els;

  /* ------------------------------------------------------------------
   * Autocomplete
   * ------------------------------------------------------------------ */
  function setupAutocomplete(input, listEl, fieldWrap) {
    var lib = window.FUELROUTE_MOCK;
    if (!lib || !input) return;
    var items = [], active = -1;

    function close() {
      listEl.classList.remove('open');
      listEl.innerHTML = '';
      items = [];
      active = -1;
    }

    function paint() {
      if (!items.length) {
        listEl.innerHTML = '<li class="ac-empty">No US cities match — try another city or state code.</li>';
        listEl.classList.add('open');
        return;
      }
      listEl.innerHTML = items.map(function (c, i) {
        return '<li data-i="' + i + '" class="' + (i === active ? 'active' : '') + '">' +
          '<span class="ac-ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 21s7-5.5 7-11a7 7 0 1 0-14 0c0 5.5 7 11 7 11z"/><circle cx="12" cy="10" r="2.4"/></svg></span>' +
          '<span>' + esc(c.label) + '</span>' +
          '<span class="ac-sub">' + c.lat.toFixed(2) + ', ' + c.lon.toFixed(2) + '</span>' +
          '</li>';
      }).join('');
      listEl.classList.add('open');
    }

    function suggest() {
      items = lib.searchCities(input.value, 7);
      active = items.length ? 0 : -1;
      paint();
    }

    function choose(i) {
      if (!items[i]) return;
      input.value = items[i].label;
      fieldWrap.classList.remove('is-invalid');
      close();
      input.dispatchEvent(new Event('change'));
    }

    // Suggestions appear only while typing — an always-open list would cover
    // the primary button and swallow the click.
    input.addEventListener('input', function () {
      fieldWrap.classList.remove('is-invalid');
      if (!input.value.trim()) { close(); return; }
      suggest();
    });
    input.addEventListener('blur', function () { setTimeout(close, 140); });

    input.addEventListener('keydown', function (e) {
      var open = listEl.classList.contains('open');
      if (e.key === 'ArrowDown' && open) {
        e.preventDefault();
        active = Math.min(items.length - 1, active + 1);
        paint();
      } else if (e.key === 'ArrowUp' && open) {
        e.preventDefault();
        active = Math.max(0, active - 1);
        paint();
      } else if (e.key === 'Enter') {
        if (open && active > -1 && items[active]) {
          e.preventDefault();
          choose(active);
        } else if (state.result || (els.start.value && els.finish.value)) {
          e.preventDefault();
          close();
          FR.Planner.run();
        }
      } else if (e.key === 'Escape') {
        close();
        input.blur();
      }
    });

    listEl.addEventListener('mousedown', function (e) {
      var li = e.target.closest('li[data-i]');
      if (!li) return;
      e.preventDefault();
      choose(Number(li.getAttribute('data-i')));
    });
  }

  FR.Autocomplete = { setup: setupAutocomplete };

})(window.FuelRoute = window.FuelRoute || {});
