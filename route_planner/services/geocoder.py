import hashlib
import requests
from django.core.cache import cache

from route_planner.models import FuelStation
from route_planner.services.constants import US_MAJOR_CITIES, is_in_usa


class LocationError(Exception):
    """Raised when a location cannot be geocoded or is outside the USA."""


def geocode_us_location(query: str) -> dict:
    """Resolve a US location string to {'query', 'label', 'lat', 'lon'}."""
    cleaned = ' '.join((query or '').split())
    if not cleaned:
        raise LocationError('Location query cannot be empty.')

    norm = cleaned.lower()
    digest = hashlib.sha256(norm.encode('utf-8')).hexdigest()[:16]
    cache_key = f'geocode_{digest}'
    cached = cache.get(cache_key)
    if cached is not None:
        return cached

    # 1. Fast local major-city lookup (0 external calls)
    if norm in US_MAJOR_CITIES:
        label, lat, lon = US_MAJOR_CITIES[norm]
        result = {'query': cleaned, 'label': label, 'lat': lat, 'lon': lon}
        cache.set(cache_key, result, timeout=86400)
        return result

    # 2. Local DB lookup by "City, ST" (0 external calls)
    if ',' in cleaned:
        parts = [p.strip() for p in cleaned.split(',')]
        if len(parts) >= 2 and len(parts[1]) == 2:
            city_q, state_q = parts[0], parts[1].upper()
            station = (
                FuelStation.objects.filter(
                    city__iexact=city_q,
                    state=state_q,
                    lat__isnull=False,
                    lon__isnull=False,
                )
                .first()
            )
            if station:
                result = {
                    'query': cleaned,
                    'label': f'{station.city}, {station.state}',
                    'lat': station.lat,
                    'lon': station.lon,
                }
                cache.set(cache_key, result, timeout=86400)
                return result

    # 3. External geocoder fallback (Photon -> Nominatim, max 1 call)
    result = _geocode_external(cleaned)
    cache.set(cache_key, result, timeout=86400)
    return result


def _geocode_external(query: str) -> dict:
    headers = {'User-Agent': 'FuelRouteAPI/1.0'}

    # Try Photon first (fast, no strict 1-req/s throttle)
    try:
        resp = requests.get(
            'https://photon.komoot.io/api/',
            params={'q': f'{query}, USA', 'limit': 3},
            headers=headers,
            timeout=2.0,
        )
        if resp.status_code == 200:
            for feat in resp.json().get('features') or []:
                props = feat.get('properties') or {}
                country_code = (props.get('countrycode') or '').upper()
                lon, lat = feat['geometry']['coordinates']
                lat, lon = float(lat), float(lon)
                if (not country_code or country_code == 'US') and is_in_usa(lat, lon):
                    label = _format_photon_label(props, query)
                    return {'query': query, 'label': label, 'lat': lat, 'lon': lon}
    except requests.RequestException:
        pass

    # Fallback to Nominatim
    try:
        resp = requests.get(
            'https://nominatim.openstreetmap.org/search',
            params={'q': query, 'format': 'json', 'limit': 1, 'countrycodes': 'us'},
            headers=headers,
            timeout=2.5,
        )
        if resp.status_code == 200:
            items = resp.json() or []
            if items:
                lat = float(items[0]['lat'])
                lon = float(items[0]['lon'])
                if is_in_usa(lat, lon):
                    display = items[0].get('display_name', query)
                    label = ', '.join(display.split(',')[:2]).strip() or query
                    return {'query': query, 'label': label, 'lat': lat, 'lon': lon}
    except requests.RequestException as exc:
        raise LocationError(f'Geocoding service unavailable for "{query}".') from exc

    raise LocationError(f'Location "{query}" was not found within the USA.')


def _format_photon_label(props: dict, fallback: str) -> str:
    name = props.get('name') or props.get('city')
    state = props.get('state')
    if name and state:
        return f'{name}, {state}'
    return name or fallback
