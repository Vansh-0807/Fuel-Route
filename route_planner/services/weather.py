from concurrent.futures import ThreadPoolExecutor

import requests
from django.core.cache import cache


class WeatherError(Exception):
    """Raised when all upstream weather providers fail."""


def _describe_wmo_code(code: int) -> tuple[str, str, str]:
    if code == 0:
        return ('Clear sky', '☀️', 'clear')
    if code in (1, 2):
        return ('Partly cloudy', '⛅', 'cloud')
    if code == 3:
        return ('Overcast', '☁️', 'cloud')
    if code in (45, 48):
        return ('Foggy', '🌫️', 'cloud')
    if 51 <= code <= 57:
        return ('Drizzle', '🌦️', 'rain')
    if 61 <= code <= 67 or 80 <= code <= 82:
        return ('Rain', '🌧️', 'rain')
    if 71 <= code <= 77 or code in (85, 86):
        return ('Snow', '❄️', 'snow')
    if 95 <= code <= 99:
        return ('Thunderstorm', '⛈️', 'storm')
    return ('Fair', '🌤️', 'clear')


def _describe_text(desc: str) -> tuple[str, str]:
    lower = desc.lower()
    if 'thunder' in lower or 'storm' in lower:
        return ('⛈️', 'storm')
    if 'snow' in lower or 'sleet' in lower or 'ice' in lower:
        return ('❄️', 'snow')
    if 'rain' in lower or 'drizzle' in lower or 'shower' in lower:
        return ('🌧️', 'rain')
    if 'fog' in lower or 'mist' in lower or 'haze' in lower:
        return ('🌫️', 'cloud')
    if 'overcast' in lower or 'cloud' in lower:
        return ('⛅', 'cloud')
    return ('☀️', 'clear')


def _from_open_meteo(lat: float, lon: float) -> dict:
    resp = requests.get(
        'https://api.open-meteo.com/v1/forecast',
        params={
            'latitude': lat,
            'longitude': lon,
            'current': 'temperature_2m,precipitation,weather_code,wind_speed_10m',
            'temperature_unit': 'fahrenheit',
            'wind_speed_unit': 'mph',
        },
        headers={'User-Agent': 'FuelRouteAPI/1.0'},
        timeout=5.0,
    )
    resp.raise_for_status()
    data = resp.json()
    cur = data.get('current')
    if not cur:
        raise ValueError('Missing current weather in Open-Meteo response')

    code = int(cur.get('weather_code', 0))
    label, icon, tone = _describe_wmo_code(code)
    return {
        'ok': True,
        'temp_f': round(float(cur['temperature_2m'])),
        'wind_mph': round(float(cur['wind_speed_10m'])),
        'precip_in': round(float(cur.get('precipitation') or 0.0), 2),
        'label': label,
        'icon': icon,
        'tone': tone,
        'source': 'open-meteo',
    }


def _from_wttr(lat: float, lon: float) -> dict:
    resp = requests.get(
        f'https://wttr.in/{lat},{lon}',
        params={'format': 'j1'},
        headers={'User-Agent': 'FuelRouteAPI/1.0'},
        timeout=5.0,
    )
    resp.raise_for_status()
    data = resp.json()
    current_list = data.get('current_condition') or []
    if not current_list:
        raise ValueError('Missing current_condition in wttr.in response')
    cur = current_list[0]
    desc = ((cur.get('weatherDesc') or [{}])[0].get('value') or 'Fair').strip()
    icon, tone = _describe_text(desc)
    return {
        'ok': True,
        'temp_f': round(float(cur['temp_F'])),
        'wind_mph': round(float(cur['windspeedMiles'])),
        'precip_in': round(float(cur.get('precipInches') or 0.0), 2),
        'label': desc,
        'icon': icon,
        'tone': tone,
        'source': 'wttr.in',
    }


def fetch_station_weather(lat: float, lon: float) -> dict:
    """
    Fetch current weather for a US station coordinate with 10-minute caching.
    Tries Open-Meteo first, then falls back to wttr.in.
    """
    rlat, rlon = round(lat, 2), round(lon, 2)
    cache_key = f'weather_{rlat}_{rlon}'
    cached = cache.get(cache_key)
    if cached is not None:
        return cached

    for provider in (_from_open_meteo, _from_wttr):
        try:
            result = provider(rlat, rlon)
            cache.set(cache_key, result, timeout=600)
            return result
        except Exception:
            continue

    raise WeatherError('Weather service is unreachable.')


def fetch_route_weather(points: list[tuple[float, float]]) -> list[dict]:
    """
    Fetch current weather for a sequence of (lat, lon) points along a route
    in parallel, returning one status dict per point.
    """
    if not points:
        return []

    def _one(pt: tuple[float, float]) -> dict:
        lat, lon = pt
        try:
            data = fetch_station_weather(lat, lon)
            return {'lat': lat, 'lon': lon, **data}
        except WeatherError as exc:
            return {'lat': lat, 'lon': lon, 'ok': False, 'error': str(exc)}

    with ThreadPoolExecutor(max_workers=min(6, len(points))) as pool:
        return list(pool.map(_one, points))
