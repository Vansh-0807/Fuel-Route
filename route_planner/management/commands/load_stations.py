import csv
import json
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

import requests
from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from route_planner.models import FuelStation
from route_planner.services.constants import US_MAJOR_CITIES, US_STATES, is_in_usa


class Command(BaseCommand):
    help = 'Load fuel-prices-for-be-assessment.csv, filter USA-only, deduplicate by OPIS ID, and geocode offline.'

    def add_arguments(self, parser):
        parser.add_argument(
            '--csv',
            type=str,
            default=str(settings.BASE_DIR / 'data' / 'fuel-prices-for-be-assessment.csv'),
            help='Path to fuel-prices-for-be-assessment.csv',
        )
        parser.add_argument(
            '--cache',
            type=str,
            default=str(settings.BASE_DIR / 'data' / 'city_coords_cache.json'),
            help='Path to JSON cache for city/state coordinates',
        )
        parser.add_argument(
            '--skip-geocode',
            action='store_true',
            help='Only use cached/built-in coordinates without calling external geocoder.',
        )
        parser.add_argument(
            '--limit',
            type=int,
            default=0,
            help='Optional limit on number of unique stations to load (for quick testing).',
        )

    def handle(self, *args, **options):
        csv_path = Path(options['csv'])
        cache_path = Path(options['cache'])
        skip_geocode = options['skip_geocode']
        limit = options['limit']

        if not csv_path.is_file():
            alt_path = csv_path.with_name('fuel-prices-for-be-assessment .csv')
            if alt_path.is_file():
                csv_path = alt_path
            else:
                raise CommandError(f'CSV file not found: {csv_path}')

        coords_cache = self._load_cache(cache_path)

        # 1. Read, filter US-only, and deduplicate by OPIS Truckstop ID (keep min price)
        stations_by_id = {}
        total_rows = 0
        non_us_rows = 0

        with csv_path.open('r', encoding='utf-8-sig', newline='') as f:
            reader = csv.DictReader(f)
            for row in reader:
                total_rows += 1
                state = (row.get('State') or '').strip().upper()
                if state not in US_STATES:
                    non_us_rows += 1
                    continue

                try:
                    opis_id = int((row.get('OPIS Truckstop ID') or '').strip())
                    price = float((row.get('Retail Price') or '').strip())
                except (ValueError, TypeError):
                    continue

                rack_raw = (row.get('Rack ID') or '').strip()
                rack_id = int(rack_raw) if rack_raw.isdigit() else None

                record = {
                    'opis_id': opis_id,
                    'name': (row.get('Truckstop Name') or '').strip(),
                    'address': (row.get('Address') or '').strip(),
                    'city': ' '.join((row.get('City') or '').split()),
                    'state': state,
                    'rack_id': rack_id,
                    'price_per_gallon': price,
                }

                existing = stations_by_id.get(opis_id)
                if existing is None or price < existing['price_per_gallon']:
                    stations_by_id[opis_id] = record

        records = list(stations_by_id.values())
        if limit > 0:
            records = records[:limit]

        self.stdout.write(
            f'Parsed {total_rows} rows ({non_us_rows} non-US excluded) -> '
            f'{len(records)} unique US stations.'
        )

        # 2. Geocode unique (City, State) pairs offline/cached
        unique_cities = {(r['city'], r['state']) for r in records}
        missing_cities = [
            (c, s) for (c, s) in sorted(unique_cities)
            if self._cache_key(c, s) not in coords_cache
        ]

        self.stdout.write(
            f'Unique US cities: {len(unique_cities)} '
            f'({len(missing_cities)} missing from cache).'
        )

        if missing_cities and not skip_geocode:
            self._geocode_cities(missing_cities, coords_cache, cache_path)

        # 3. Bulk upsert into FuelStation
        to_create = []
        geocoded_count = 0
        for r in records:
            key = self._cache_key(r['city'], r['state'])
            coords = coords_cache.get(key)
            lat, lon = (coords[0], coords[1]) if coords else (None, None)
            if lat is not None and lon is not None:
                geocoded_count += 1
            to_create.append(
                FuelStation(
                    opis_id=r['opis_id'],
                    name=r['name'],
                    address=r['address'],
                    city=r['city'],
                    state=r['state'],
                    rack_id=r['rack_id'],
                    price_per_gallon=r['price_per_gallon'],
                    lat=lat,
                    lon=lon,
                )
            )

        with transaction.atomic():
            FuelStation.objects.all().delete()
            FuelStation.objects.bulk_create(to_create, batch_size=500)

        self.stdout.write(
            self.style.SUCCESS(
                f'Loaded {len(to_create)} US FuelStation records '
                f'({geocoded_count} with coordinates).'
            )
        )

    @staticmethod
    def _cache_key(city: str, state: str) -> str:
        return f'{city.strip().lower()}, {state.strip().lower()}'

    def _load_cache(self, cache_path: Path) -> dict:
        cache = {}
        for key, (_label, lat, lon) in US_MAJOR_CITIES.items():
            cache[key] = [lat, lon]
        if cache_path.is_file():
            try:
                data = json.loads(cache_path.read_text(encoding='utf-8'))
                if isinstance(data, dict):
                    cache.update(data)
            except (OSError, json.JSONDecodeError):
                pass
        return cache

    def _geocode_cities(self, cities: list[tuple[str, str]], cache: dict, cache_path: Path):
        cache_path.parent.mkdir(parents=True, exist_ok=True)
        still_missing = []

        # Pass 1: Fast parallel Photon lookups (8 workers)
        def fetch_photon(item: tuple[str, str]):
            city, state = item
            session = requests.Session()
            session.headers.update({'User-Agent': 'FuelRouteAssessmentLoader/1.0'})
            coords = self._lookup_photon(session, city, state)
            return item, coords

        with ThreadPoolExecutor(max_workers=8) as pool:
            futures = {pool.submit(fetch_photon, item): item for item in cities}
            done = 0
            for fut in as_completed(futures):
                done += 1
                item, coords = fut.result()
                city, state = item
                if coords and is_in_usa(coords[0], coords[1]):
                    cache[self._cache_key(city, state)] = [coords[0], coords[1]]
                else:
                    still_missing.append(item)

                if done % 100 == 0 or done == len(cities):
                    cache_path.write_text(json.dumps(cache, indent=2), encoding='utf-8')
                    self.stdout.write(f'  Photon pass: {done}/{len(cities)} cities...')

        # Pass 2: Nominatim fallback only for cities Photon missed
        if still_missing:
            self.stdout.write(f'  Nominatim fallback for {len(still_missing)} remaining cities...')
            session = requests.Session()
            session.headers.update({'User-Agent': 'FuelRouteAssessmentLoader/1.0'})
            for idx, (city, state) in enumerate(still_missing, start=1):
                coords = self._lookup_nominatim(session, city, state)
                if coords and is_in_usa(coords[0], coords[1]):
                    cache[self._cache_key(city, state)] = [coords[0], coords[1]]
                time.sleep(1.05)
                if idx % 25 == 0 or idx == len(still_missing):
                    cache_path.write_text(json.dumps(cache, indent=2), encoding='utf-8')
                    self.stdout.write(f'  Nominatim pass: {idx}/{len(still_missing)} cities...')

    @staticmethod
    def _lookup_photon(session: requests.Session, city: str, state: str):
        for attempt in range(2):
            try:
                resp = session.get(
                    'https://photon.komoot.io/api/',
                    params={'q': f'{city}, {state}, USA', 'limit': 1},
                    timeout=(3, 4),
                )
                if resp.status_code == 429:
                    time.sleep(1.0 * (attempt + 1))
                    continue
                if resp.status_code != 200:
                    return None
                features = resp.json().get('features') or []
                if not features:
                    return None
                lon, lat = features[0]['geometry']['coordinates']
                return float(lat), float(lon)
            except Exception:
                if attempt == 0:
                    time.sleep(0.3)
        return None

    @staticmethod
    def _lookup_nominatim(session: requests.Session, city: str, state: str):
        try:
            resp = session.get(
                'https://nominatim.openstreetmap.org/search',
                params={'q': f'{city}, {state}, USA', 'format': 'json', 'limit': 1, 'countrycodes': 'us'},
                timeout=(3, 4),
            )
            if resp.status_code != 200:
                return None
            items = resp.json() or []
            if not items:
                return None
            return float(items[0]['lat']), float(items[0]['lon'])
        except Exception:
            return None
