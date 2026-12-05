/* ============================================================
   map/weather.js — live station weather lookup via Open-Meteo
   Free, keyless, CORS-enabled current weather for US coordinates.
   Exposes: FuelRoute.Weather
   ============================================================ */

(function (FR) {
  'use strict';

  var U = FR.util;
  var esc = U.esc;

  var cache = {};

  function describeCode(code) {
    if (code === 0) return { label: 'Clear sky', icon: '☀️', tone: 'clear' };
    if (code === 1 || code === 2) return { label: 'Partly cloudy', icon: '⛅', tone: 'cloud' };
    if (code === 3) return { label: 'Overcast', icon: '☁️', tone: 'cloud' };
    if (code === 45 || code === 48) return { label: 'Foggy', icon: '🌫️', tone: 'cloud' };
    if (code >= 51 && code <= 57) return { label: 'Drizzle', icon: '🌦️', tone: 'rain' };
    if (code >= 61 && code <= 67) return { label: 'Rain', icon: '🌧️', tone: 'rain' };
    if (code >= 71 && code <= 77) return { label: 'Snow', icon: '❄️', tone: 'snow' };
    if (code >= 80 && code <= 82) return { label: 'Rain showers', icon: '🌧️', tone: 'rain' };
    if (code === 85 || code === 86) return { label: 'Snow showers', icon: '❄️', tone: 'snow' };
    if (code >= 95 && code <= 99) return { label: 'Thunderstorm', icon: '⛈️', tone: 'storm' };
    return { label: 'Fair', icon: '🌤️', tone: 'clear' };
  }

  function cacheKey(lat, lon) {
    return Number(lat).toFixed(2) + ',' + Number(lon).toFixed(2);
  }

  function fetchDirectOpenMeteo(lat, lon, signal) {
    var url =
      'https://api.open-meteo.com/v1/forecast?latitude=' + encodeURIComponent(lat) +
      '&longitude=' + encodeURIComponent(lon) +
      '&current=temperature_2m,precipitation,weather_code,wind_speed_10m' +
      '&temperature_unit=fahrenheit&wind_speed_unit=mph';

    return window.fetch(url, { signal: signal })
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function (json) {
        if (!json || !json.current) throw new Error('Missing current weather');
        var cur = json.current;
        var info = describeCode(Number(cur.weather_code));
        return {
          tempF: Math.round(Number(cur.temperature_2m)),
          windMph: Math.round(Number(cur.wind_speed_10m)),
          precipIn: Number(cur.precipitation || 0),
          label: info.label,
          icon: info.icon,
          tone: info.tone
        };
      });
  }

  function fetchWeather(lat, lon) {
    var key = cacheKey(lat, lon);
    if (cache[key]) return Promise.resolve(cache[key]);

    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 8000);
    var signal = ctrl ? ctrl.signal : undefined;

    var req;
    if (window.FUELROUTE_DEMO) {
      req = fetchDirectOpenMeteo(lat, lon, signal);
    } else {
      var apiUrl = '/api/weather/?lat=' + encodeURIComponent(lat) + '&lon=' + encodeURIComponent(lon);
      req = window.fetch(apiUrl, { headers: { Accept: 'application/json' }, signal: signal })
        .then(function (res) {
          if (!res.ok) throw new Error('HTTP ' + res.status);
          return res.json();
        })
        .then(function (data) {
          if (!data || !data.ok) throw new Error('Bad weather payload');
          return {
            tempF: Math.round(Number(data.temp_f)),
            windMph: Math.round(Number(data.wind_mph)),
            precipIn: Number(data.precip_in || 0),
            label: data.label,
            icon: data.icon,
            tone: data.tone
          };
        });
    }

    return req
      .then(function (result) {
        cache[key] = result;
        clearTimeout(timer);
        return result;
      })
      .catch(function (err) {
        clearTimeout(timer);
        throw err;
      });
  }

  function renderPopupWeather(state) {
    if (!state || state.loading) {
      return '<div class="pop-weather is-loading">Checking live weather…</div>';
    }
    if (state.error) {
      return '<div class="pop-weather is-error">Weather unavailable offline</div>';
    }
    var w = state.data;
    return (
      '<div class="pop-weather tone-' + esc(w.tone) + '">' +
      '<span class="pw-ic" aria-hidden="true">' + w.icon + '</span>' +
      '<span class="pw-temp">' + w.tempF + '°F</span>' +
      '<span class="pw-desc">' + esc(w.label) + '</span>' +
      '<span class="pw-wind">Wind ' + w.windMph + ' mph</span>' +
      '</div>'
    );
  }

  function renderCardHtml(stationLabel, state) {
    var header =
      '<div class="wc-head">' +
      '<span class="wc-kicker">Station weather</span>' +
      '<button class="wc-close" type="button" aria-label="Close weather card" title="Close">×</button>' +
      '</div>' +
      '<div class="wc-place">' + esc(stationLabel) + '</div>';

    if (!state || state.loading) {
      return header + '<div class="wc-body is-loading">Checking live weather…</div>';
    }
    if (state.error) {
      return header + '<div class="wc-body is-error">Weather unavailable offline</div>';
    }
    var w = state.data;
    return (
      header +
      '<div class="wc-body">' +
      '<span class="wc-ic" aria-hidden="true">' + w.icon + '</span>' +
      '<div class="wc-main">' +
      '<strong>' + w.tempF + '°F · ' + esc(w.label) + '</strong>' +
      '<small>Wind ' + w.windMph + ' mph' + (w.precipIn > 0 ? ' · Precip ' + w.precipIn.toFixed(2) + ' in' : '') + '</small>' +
      '</div>' +
      '</div>'
    );
  }

  function fetchRouteWeather(points) {
    if (!points || !points.length) return Promise.resolve([]);

    if (window.FUELROUTE_DEMO) {
      return Promise.all(
        points.map(function (pt) {
          return fetchWeather(pt.lat, pt.lon)
            .then(function (w) { return { ok: true, data: w }; })
            .catch(function () { return { ok: false }; });
        })
      );
    }

    var encoded = points.map(function (pt) {
      return Number(pt.lat).toFixed(4) + ',' + Number(pt.lon).toFixed(4);
    }).join('|');

    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 10000);
    var url = '/api/route-weather/?points=' + encodeURIComponent(encoded);

    return window.fetch(url, { headers: { Accept: 'application/json' }, signal: ctrl ? ctrl.signal : undefined })
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function (payload) {
        clearTimeout(timer);
        if (!payload || !payload.ok || !Array.isArray(payload.points)) {
          throw new Error('Bad route weather payload');
        }
        return payload.points.map(function (item) {
          if (!item || !item.ok) return { ok: false };
          return {
            ok: true,
            data: {
              tempF: Math.round(Number(item.temp_f)),
              windMph: Math.round(Number(item.wind_mph)),
              precipIn: Number(item.precip_in || 0),
              label: item.label,
              icon: item.icon,
              tone: item.tone
            }
          };
        });
      })
      .catch(function (err) {
        clearTimeout(timer);
        throw err;
      });
  }

  function routeSummaryText(results) {
    var okItems = results.filter(function (r) { return r && r.ok && r.data; }).map(function (r) { return r.data; });
    if (!okItems.length) return { text: 'Weather unavailable', alert: false };

    var temps = okItems.map(function (w) { return w.tempF; });
    var minT = Math.min.apply(null, temps);
    var maxT = Math.max.apply(null, temps);
    var range = minT === maxT ? (minT + '°F') : (minT + '°F – ' + maxT + '°F');

    var hasStorm = okItems.some(function (w) { return w.tone === 'storm'; });
    var hasSnow = okItems.some(function (w) { return w.tone === 'snow'; });
    var hasRain = okItems.some(function (w) { return w.tone === 'rain'; });

    if (hasStorm) return { text: range + ' · Thunderstorms on route', alert: true };
    if (hasSnow) return { text: range + ' · Snow on route', alert: true };
    if (hasRain) return { text: range + ' · Rain along route', alert: true };
    return { text: range + ' · Clear to cloudy', alert: false };
  }

  function renderRouteCardHtml(waypoints, stateObj) {
    var header =
      '<div class="wc-head">' +
      '<span class="wc-kicker">Route weather (start → end)</span>' +
      '<button class="wc-close" type="button" aria-label="Close route weather" title="Close">×</button>' +
      '</div>';

    if (!stateObj || stateObj.loading) {
      return header + '<div class="wc-body is-loading">Checking weather along entire route…</div>';
    }
    if (stateObj.error) {
      return header + '<div class="wc-body is-error">Route weather unavailable</div>';
    }

    var results = stateObj.results || [];
    var sum = routeSummaryText(results);
    var rows = waypoints.map(function (wp, idx) {
      var res = results[idx];
      var badgeCls = wp.badge === 'A' ? 'a' : wp.badge === 'B' ? 'b' : wp.badge === 'M' ? 'm' : '';
      var rightHtml = res && res.ok && res.data
        ? '<span class="rw-ic" aria-hidden="true">' + res.data.icon + '</span>' +
          '<span class="rw-temp">' + res.data.tempF + '°F</span>' +
          '<span class="rw-cond">' + esc(res.data.label) + '</span>'
        : '<span class="rw-na">N/A</span>';

      return (
        '<button type="button" class="rw-row' + (wp.key ? ' is-clickable' : '') + '"' +
        (wp.key ? ' data-key="' + esc(wp.key) + '"' : '') + '>' +
        '<span class="rw-badge ' + badgeCls + '">' + esc(wp.badge) + '</span>' +
        '<span class="rw-place">' +
          '<strong>' + esc(wp.label) + '</strong>' +
          '<small>' + esc(wp.mileText) + '</small>' +
        '</span>' +
        '<span class="rw-weather">' + rightHtml + '</span>' +
        '</button>'
      );
    }).join('');

    return (
      header +
      '<div class="rw-summary' + (sum.alert ? ' is-alert' : '') + '">' + esc(sum.text) + '</div>' +
      '<div class="rw-list">' + rows + '</div>'
    );
  }

  FR.Weather = {
    fetch: fetchWeather,
    fetchRoute: fetchRouteWeather,
    renderPopup: renderPopupWeather,
    renderCard: renderCardHtml,
    renderRouteCard: renderRouteCardHtml
  };

})(window.FuelRoute = window.FuelRoute || {});
