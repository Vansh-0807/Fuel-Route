import requests
from django.core.cache import cache

METERS_PER_MILE = 1609.344


class RoutingError(Exception):
    """Raised when the external routing API fails or returns no route."""


def fetch_driving_route(start: dict, finish: dict) -> dict:
    """
    Fetch driving route geometry, distance (miles), and duration (hours)
    in a single external call to OSRM.
    """
    lat1, lon1 = round(start['lat'], 5), round(start['lon'], 5)
    lat2, lon2 = round(finish['lat'], 5), round(finish['lon'], 5)
    cache_key = f'route_{lat1}_{lon1}_{lat2}_{lon2}'
    cached = cache.get(cache_key)
    if cached is not None:
        return cached

    url = (
        f'https://router.project-osrm.org/route/v1/driving/'
        f'{lon1},{lat1};{lon2},{lat2}'
    )
    try:
        resp = requests.get(
            url,
            params={'overview': 'full', 'geometries': 'geojson'},
            headers={'User-Agent': 'FuelRouteAPI/1.0'},
            timeout=4.0,
        )
    except requests.RequestException as exc:
        raise RoutingError('Routing service is unreachable.') from exc

    if resp.status_code != 200:
        raise RoutingError(f'Routing service returned HTTP {resp.status_code}.')

    data = resp.json()
    routes = data.get('routes') or []
    if data.get('code') != 'Ok' or not routes:
        raise RoutingError('No driving route found between the specified locations.')

    best = routes[0]
    result = {
        'distance_miles': round(best['distance'] / METERS_PER_MILE, 2),
        'duration_hours': round(best['duration'] / 3600.0, 2),
        'geometry': best['geometry'],
    }
    cache.set(cache_key, result, timeout=3600)
    return result
