import time

from urllib.parse import urlencode

from django.http import JsonResponse
from django.shortcuts import redirect, render
from django.urls import reverse
from django.views.decorators.http import require_GET

from route_planner.services.geocoder import LocationError, geocode_us_location
from route_planner.services.optimizer import (
    MAX_RANGE_MILES,
    MPG,
    TANK_GALLONS,
    OptimizationError,
    optimize_fuel_stops,
)
from route_planner.services.routing import RoutingError, fetch_driving_route
from route_planner.services.spatial import get_station_index
from route_planner.services.weather import (
    WeatherError,
    fetch_route_weather,
    fetch_station_weather,
)


@require_GET
def landing_page(request):
    """Render the FuelRoute landing page, or forward deep-linked trips to the planner."""
    start_q = (request.GET.get('start') or '').strip()
    finish_q = (request.GET.get('finish') or '').strip()
    if start_q and finish_q:
        query = urlencode({'start': start_q, 'finish': finish_q})
        return redirect(f"{reverse('planner')}?{query}")
    return render(request, 'route_planner/landing.html')


@require_GET
def planner_page(request):
    """Render the FuelRoute single-page UI."""
    return render(request, 'route_planner/index.html')


@require_GET
def route_api(request):
    """
    GET /api/route/?start=<location>&finish=<location>
    Returns the driving route, optimal fuel stops within 500-mile range, and total fuel cost.
    """
    t0 = time.perf_counter()

    start_q = (request.GET.get('start') or '').strip()
    finish_q = (request.GET.get('finish') or '').strip()
    if not start_q or not finish_q:
        return JsonResponse(
            {'ok': False, 'error': 'Both "start" and "finish" query parameters are required.'},
            status=400,
        )

    try:
        start_loc = geocode_us_location(start_q)
        finish_loc = geocode_us_location(finish_q)
    except LocationError as exc:
        return JsonResponse({'ok': False, 'error': str(exc)}, status=400)

    try:
        route_data = fetch_driving_route(start_loc, finish_loc)
    except RoutingError as exc:
        return JsonResponse({'ok': False, 'error': str(exc)}, status=502)

    coords = route_data['geometry']['coordinates']
    distance_miles = route_data['distance_miles']
    station_index = get_station_index()

    plan = None
    last_err = None
    for corridor_miles in (10.0, 25.0):
        candidates = station_index.find_corridor_candidates(
            coords, distance_miles, corridor_miles=corridor_miles
        )
        try:
            plan = optimize_fuel_stops(candidates, distance_miles, start_loc)
            break
        except OptimizationError as exc:
            last_err = exc

    if plan is None:
        return JsonResponse(
            {'ok': False, 'error': str(last_err or 'Unable to plan fuel stops along route.')},
            status=422,
        )

    elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 1)

    return JsonResponse({
        'ok': True,
        'route': {
            'start': start_loc,
            'finish': finish_loc,
            'distance_miles': distance_miles,
            'duration_hours': route_data['duration_hours'],
            'geometry': route_data['geometry'],
        },
        'vehicle': {
            'max_range_miles': int(MAX_RANGE_MILES),
            'mpg': int(MPG),
            'tank_gallons': int(TANK_GALLONS),
        },
        'fuel_stops': plan['fuel_stops'],
        'summary': plan['summary'],
        'meta': {
            'source': 'api',
            'generated_ms': elapsed_ms,
            'stations_in_dataset': len(station_index.stations),
            'algorithm': 'range-aware greedy with look-ahead',
        },
    })


@require_GET
def weather_api(request):
    """GET /api/weather/?lat=<float>&lon=<float> — current weather for a station."""
    try:
        lat = float(request.GET.get('lat', ''))
        lon = float(request.GET.get('lon', ''))
    except (TypeError, ValueError):
        return JsonResponse(
            {'ok': False, 'error': 'Valid "lat" and "lon" query parameters are required.'},
            status=400,
        )

    if not (-90.0 <= lat <= 90.0 and -180.0 <= lon <= 180.0):
        return JsonResponse({'ok': False, 'error': 'Coordinates out of range.'}, status=400)

    try:
        payload = fetch_station_weather(lat, lon)
    except WeatherError as exc:
        return JsonResponse({'ok': False, 'error': str(exc)}, status=502)

    return JsonResponse(payload)


@require_GET
def route_weather_api(request):
    """
    GET /api/route-weather/?points=lat1,lon1|lat2,lon2|...
    Returns current weather for each waypoint along a route from start to finish.
    """
    raw = (request.GET.get('points') or '').strip()
    if not raw:
        return JsonResponse(
            {'ok': False, 'error': 'Query parameter "points" (lat,lon|...) is required.'},
            status=400,
        )

    points: list[tuple[float, float]] = []
    for part in raw.split('|'):
        part = part.strip()
        if not part:
            continue
        coords = part.split(',')
        if len(coords) != 2:
            return JsonResponse({'ok': False, 'error': f'Invalid point "{part}".'}, status=400)
        try:
            lat = float(coords[0])
            lon = float(coords[1])
        except ValueError:
            return JsonResponse({'ok': False, 'error': f'Invalid coordinates "{part}".'}, status=400)
        if not (-90.0 <= lat <= 90.0 and -180.0 <= lon <= 180.0):
            return JsonResponse({'ok': False, 'error': f'Coordinates out of range "{part}".'}, status=400)
        points.append((lat, lon))

    if not points:
        return JsonResponse({'ok': False, 'error': 'At least one valid point is required.'}, status=400)
    if len(points) > 30:
        return JsonResponse({'ok': False, 'error': 'Maximum 30 points per request.'}, status=400)

    results = fetch_route_weather(points)
    return JsonResponse({'ok': True, 'points': results})
