/* ============================================================
   core/utils.js — DOM + formatting helpers, toasts
   Exposes: FuelRoute.util
   ============================================================ */

(function (FR) {
  'use strict';

  /* ------------------------------------------------------------------
   * Helpers
   * ------------------------------------------------------------------ */
  var $ = function (sel, root) { return (root || document).querySelector(sel); };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function money(n) {
    var v = Number(n) || 0;
    return '$' + v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function num(n, digits) {
    var v = Number(n) || 0;
    return v.toLocaleString('en-US', { minimumFractionDigits: digits || 0, maximumFractionDigits: digits || 0 });
  }

  function miles(n) { return num(n, 0) + ' mi'; }

  function duration(hours) {
    var h = Math.floor(hours);
    var m = Math.round((hours - h) * 60);
    if (m === 60) { h += 1; m = 0; }
    return h + 'h' + (m ? ' ' + m + 'm' : '');
  }

  function cssVar(name, fallback) {
    var v = getComputedStyle(document.documentElement).getPropertyValue(name);
    v = (v || '').trim();
    return v || fallback || '';
  }

  function debounce(fn, wait) {
    var t;
    return function () {
      var args = arguments, self = this;
      clearTimeout(t);
      t = setTimeout(function () { fn.apply(self, args); }, wait);
    };
  }

  function toast(msg, kind) {
    var host = $('#toast-host');
    if (!host) return;
    var node = document.createElement('div');
    node.className = 'toast' + (kind ? ' ' + kind : '');
    node.innerHTML =
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16.5v.01"/></svg>' +
      '<span>' + esc(msg) + '</span>';
    host.appendChild(node);
    setTimeout(function () {
      node.style.transition = 'opacity .25s ease, transform .25s ease';
      node.style.opacity = '0';
      node.style.transform = 'translateY(6px)';
      setTimeout(function () { node.remove(); }, 280);
    }, 3400);
  }

  FR.util = {
    $: $,
    esc: esc,
    money: money,
    num: num,
    miles: miles,
    duration: duration,
    cssVar: cssVar,
    debounce: debounce,
    toast: toast
  };

})(window.FuelRoute = window.FuelRoute || {});
