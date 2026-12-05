import math
from threading import Lock

import numpy as np
from scipy.spatial import cKDTree

from route_planner.models import FuelStation

EARTH_RADIUS_MILES = 3958.8


class StationIndex:
    """In-memory KD-tree spatial index over geocoded US FuelStation records."""

    def __init__(self, stations: list[dict]):
        self.stations = stations
        if stations:
            coords = np.array([[s['lat'], s['lon']] for s in stations], dtype=np.float64)
            self.tree = cKDTree(coords)
        else:
            self.tree = None

    def find_corridor_candidates(
        self,
        coordinates: list[list[float]],
        total_distance_miles: float,
        corridor_miles: float = 10.0,
    ) -> list[dict]:
        """
        Return stations within `corridor_miles` of the route LineString,
        annotated with their projected `at_mile` along the route and sorted by `at_mile`.
        """
        if not self.tree or len(coordinates) < 2:
            return []

        cum_miles = _cumulative_miles(coordinates, total_distance_miles)
        sample_indices = _sample_route_indices(cum_miles, step_miles=4.0)

        # Sample points in (lat, lon) order to match KD-tree
        sample_pts = np.array(
            [[coordinates[i][1], coordinates[i][0]] for i in sample_indices],
            dtype=np.float64,
        )
        sample_miles = cum_miles[sample_indices]

        # Upper-bound degree radius (~1 deg lat = 69 mi, ~1 deg lon at 49N = ~45 mi)
        deg_radius = corridor_miles / 42.0
        neighbor_lists = self.tree.query_ball_point(sample_pts, r=deg_radius)

        best_by_opis = {}
        for pt_idx, station_indices in enumerate(neighbor_lists):
            if not station_indices:
                continue
            r_lat, r_lon = sample_pts[pt_idx]
            r_mile = float(sample_miles[pt_idx])

            for st_idx in station_indices:
                st = self.stations[st_idx]
                dist_mi = haversine_miles(r_lat, r_lon, st['lat'], st['lon'])
                if dist_mi > corridor_miles:
                    continue
                opis_id = st['opis_id']
                prev = best_by_opis.get(opis_id)
                if prev is None or dist_mi < prev['off_route_miles']:
                    best_by_opis[opis_id] = {
                        'station': st,
                        'price_per_gallon': st['price_per_gallon'],
                        'at_mile': round(r_mile, 2),
                        'off_route_miles': round(dist_mi, 2),
                    }

        candidates = list(best_by_opis.values())
        candidates.sort(key=lambda c: (c['at_mile'], c['price_per_gallon']))
        return candidates


_index_lock = Lock()
_cached_index: StationIndex | None = None


def get_station_index() -> StationIndex:
    """Return the singleton in-memory StationIndex, loading from DB once."""
    global _cached_index
    if _cached_index is not None:
        return _cached_index
    with _index_lock:
        if _cached_index is None:
            rows = list(
                FuelStation.objects.filter(lat__isnull=False, lon__isnull=False).values(
                    'opis_id', 'name', 'address', 'city', 'state', 'lat', 'lon', 'price_per_gallon'
                )
            )
            _cached_index = StationIndex(rows)
        return _cached_index


def invalidate_station_index() -> None:
    """Clear the cached spatial index (useful after reloading data or in tests)."""
    global _cached_index
    with _index_lock:
        _cached_index = None


def haversine_miles(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    rlat1, rlon1, rlat2, rlon2 = map(math.radians, (lat1, lon1, lat2, lon2))
    dlat = rlat2 - rlat1
    dlon = rlon2 - rlon1
    a = math.sin(dlat / 2) ** 2 + math.cos(rlat1) * math.cos(rlat2) * math.sin(dlon / 2) ** 2
    return 2.0 * EARTH_RADIUS_MILES * math.asin(math.sqrt(min(1.0, a)))


def _cumulative_miles(coordinates: list[list[float]], total_distance_miles: float) -> np.ndarray:
    arr = np.asarray(coordinates, dtype=np.float64)
    lons = np.radians(arr[:, 0])
    lats = np.radians(arr[:, 1])

    dlat = np.diff(lats)
    dlon = np.diff(lons)
    a = np.sin(dlat / 2.0) ** 2 + np.cos(lats[:-1]) * np.cos(lats[1:]) * np.sin(dlon / 2.0) ** 2
    seg_miles = 2.0 * EARTH_RADIUS_MILES * np.arcsin(np.sqrt(np.clip(a, 0.0, 1.0)))

    cum = np.empty(len(coordinates), dtype=np.float64)
    cum[0] = 0.0
    cum[1:] = np.cumsum(seg_miles)

    if cum[-1] > 0 and total_distance_miles > 0:
        cum *= total_distance_miles / cum[-1]
    return cum


def _sample_route_indices(cum_miles: np.ndarray, step_miles: float = 4.0) -> list[int]:
    indices = [0]
    last_mile = 0.0
    for i in range(1, len(cum_miles) - 1):
        if cum_miles[i] - last_mile >= step_miles:
            indices.append(i)
            last_mile = cum_miles[i]
    if indices[-1] != len(cum_miles) - 1:
        indices.append(len(cum_miles) - 1)
    return indices
