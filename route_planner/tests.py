import json
import tempfile
from pathlib import Path
from unittest.mock import patch

from django.core.cache import cache
from django.core.management import call_command
from django.test import Client, TestCase

from route_planner.models import FuelStation
from route_planner.services.optimizer import OptimizationError, optimize_fuel_stops
from route_planner.services.spatial import StationIndex, invalidate_station_index


class LoadStationsCommandTests(TestCase):
    def setUp(self):
        invalidate_station_index()

    def test_excludes_non_us_and_deduplicates_by_opis_id(self):
        csv_content = (
            'OPIS Truckstop ID,Truckstop Name,Address,City,State,Rack ID,Retail Price\n'
            '105,TA SAGINAW,I-75 EXIT 144,Los Angeles,CA,260,3.499\n'
            '105,TA SAGINAW,I-75 EXIT 144,Los Angeles,CA,260,3.269\n'
            '629,FLYING J #850,TCH-16,Edmonton,AB,80,4.399\n'
            '999,PILOT #1,I-80,Chicago,IL,100,3.599\n'
        )
        with tempfile.TemporaryDirectory() as tmpdir:
            csv_file = Path(tmpdir) / 'test.csv'
            cache_file = Path(tmpdir) / 'cache.json'
            csv_file.write_text(csv_content, encoding='utf-8')
            cache_file.write_text(json.dumps({}), encoding='utf-8')

            call_command(
                'load_stations',
                csv=str(csv_file),
                cache=str(cache_file),
                skip_geocode=True,
            )

        self.assertEqual(FuelStation.objects.count(), 2)
        self.assertFalse(FuelStation.objects.filter(state='AB').exists())
        st_105 = FuelStation.objects.get(opis_id=105)
        self.assertAlmostEqual(st_105.price_per_gallon, 3.269)
        self.assertIsNotNone(st_105.lat)
        self.assertIsNotNone(st_105.lon)


class OptimizerTests(TestCase):
    def setUp(self):
        self.start_loc = {'query': 'Los Angeles, CA', 'label': 'Los Angeles, CA', 'lat': 34.05, 'lon': -118.24}

    def test_short_trip_under_500_miles_needs_no_stops(self):
        candidates = [
            {
                'station': {'opis_id': 1, 'name': 'Stop 1', 'address': 'I-15', 'city': 'Barstow', 'state': 'CA', 'lat': 34.89, 'lon': -117.02},
                'price_per_gallon': 3.50,
                'at_mile': 120.0,
                'off_route_miles': 1.0,
            }
        ]
        plan = optimize_fuel_stops(candidates, 350.0, self.start_loc)
        self.assertEqual(plan['summary']['stop_count'], 0)
        self.assertEqual(len(plan['fuel_stops']), 1)
        self.assertEqual(plan['fuel_stops'][0]['type'], 'start')
        self.assertAlmostEqual(plan['summary']['total_gallons'], 35.0)

    def test_multi_stop_prefers_cheaper_station_and_respects_500_mile_limit(self):
        candidates = [
            {'station': {'opis_id': 1, 'name': 'S1', 'address': 'A1', 'city': 'C1', 'state': 'AZ', 'lat': 34.5, 'lon': -114.0}, 'price_per_gallon': 3.80, 'at_mile': 250.0, 'off_route_miles': 1.0},
            {'station': {'opis_id': 2, 'name': 'S2', 'address': 'A2', 'city': 'C2', 'state': 'AZ', 'lat': 35.0, 'lon': -111.6}, 'price_per_gallon': 3.10, 'at_mile': 450.0, 'off_route_miles': 1.0},
            {'station': {'opis_id': 3, 'name': 'S3', 'address': 'A3', 'city': 'C3', 'state': 'NM', 'lat': 35.1, 'lon': -106.6}, 'price_per_gallon': 3.60, 'at_mile': 750.0, 'off_route_miles': 1.0},
            {'station': {'opis_id': 4, 'name': 'S4', 'address': 'A4', 'city': 'C4', 'state': 'TX', 'lat': 35.2, 'lon': -101.8}, 'price_per_gallon': 2.90, 'at_mile': 900.0, 'off_route_miles': 1.0},
        ]
        plan = optimize_fuel_stops(candidates, 1200.0, self.start_loc)
        stops = plan['fuel_stops']
        # Every leg must be <= 500 miles
        for s in stops:
            self.assertLessEqual(s['leg_miles'], 500.0)
        # Should pick S2 (3.10 at mile 450) and S4 (2.90 at mile 900)
        planned_ids = [s['station']['opis_id'] for s in stops if s['type'] == 'stop']
        self.assertEqual(planned_ids, [2, 4])
        self.assertAlmostEqual(plan['summary']['total_distance_miles'], 1200.0)
        self.assertAlmostEqual(plan['summary']['total_gallons'], 120.0)

    def test_raises_when_gap_exceeds_500_miles(self):
        candidates = [
            {'station': {'opis_id': 1, 'name': 'S1', 'address': 'A1', 'city': 'C1', 'state': 'AZ', 'lat': 34.5, 'lon': -114.0}, 'price_per_gallon': 3.50, 'at_mile': 600.0, 'off_route_miles': 1.0},
        ]
        with self.assertRaises(OptimizationError):
            optimize_fuel_stops(candidates, 1000.0, self.start_loc)


class SpatialIndexTests(TestCase):
    def test_corridor_filter_excludes_distant_stations(self):
        stations = [
            {'opis_id': 1, 'name': 'Near', 'address': 'I-40', 'city': 'Flagstaff', 'state': 'AZ', 'lat': 35.198, 'lon': -111.651, 'price_per_gallon': 3.20},
            {'opis_id': 2, 'name': 'Far', 'address': 'US-1', 'city': 'Miami', 'state': 'FL', 'lat': 25.761, 'lon': -80.191, 'price_per_gallon': 3.10},
        ]
        idx = StationIndex(stations)
        coords = [[-118.2437, 34.0522], [-111.6513, 35.1983], [-106.6504, 35.0844]]
        results = idx.find_corridor_candidates(coords, 800.0, corridor_miles=10.0)
        ids = [r['station']['opis_id'] for r in results]
        self.assertIn(1, ids)
        self.assertNotIn(2, ids)


class ApiViewsTests(TestCase):
    def setUp(self):
        cache.clear()
        invalidate_station_index()
        self.client = Client()
        # Seed a few stations along a short LA -> Phoenix corridor (~370 mi) and beyond
        FuelStation.objects.create(
            opis_id=1001,
            name='Quartzsite Fuel',
            address='I-10 Exit 17',
            city='Quartzsite',
            state='AZ',
            rack_id=930,
            price_per_gallon=3.45,
            lat=33.6639,
            lon=-114.2299,
        )

    def tearDown(self):
        invalidate_station_index()

    def test_landing_page_renders_with_guide(self):
        resp = self.client.get('/')
        self.assertEqual(resp.status_code, 200)
        self.assertContains(resp, 'FuelRoute')
        self.assertContains(resp, 'What FuelRoute Is All About')
        self.assertContains(resp, 'How to use FuelRoute')
        self.assertContains(resp, '/planner/')

    def test_landing_deep_link_redirects_to_planner(self):
        resp = self.client.get('/', {'start': 'Chicago, IL', 'finish': 'Dallas, TX'})
        self.assertEqual(resp.status_code, 302)
        self.assertIn('/planner/', resp['Location'])
        self.assertIn('start=Chicago', resp['Location'])

    def test_planner_page_renders(self):
        resp = self.client.get('/planner/')
        self.assertEqual(resp.status_code, 200)
        self.assertContains(resp, 'FuelRoute')
        self.assertContains(resp, 'Optimize fuel stops')
        self.assertContains(resp, 'station-weather')
        self.assertContains(resp, 'weather.js')

    def test_route_api_requires_start_and_finish(self):
        resp = self.client.get('/api/route/')
        self.assertEqual(resp.status_code, 400)
        self.assertFalse(resp.json()['ok'])

    @patch('route_planner.services.routing.requests.get')
    def test_route_api_returns_expected_contract_with_single_external_call(self, mock_get):
        mock_get.return_value.status_code = 200
        mock_get.return_value.json.return_value = {
            'code': 'Ok',
            'routes': [{
                'distance': 372 * 1609.344,
                'duration': 5.5 * 3600,
                'geometry': {
                    'type': 'LineString',
                    'coordinates': [[-118.2437, 34.0522], [-114.2299, 33.6639], [-112.0740, 33.4484]],
                },
            }],
        }

        resp = self.client.get('/api/route/', {'start': 'Los Angeles, CA', 'finish': 'Phoenix, AZ'})
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertTrue(data['ok'])
        self.assertEqual(data['vehicle'], {'max_range_miles': 500, 'mpg': 10, 'tank_gallons': 50})
        self.assertIn('geometry', data['route'])
        self.assertIn('fuel_stops', data)
        self.assertIn('summary', data)
        self.assertEqual(data['meta']['source'], 'api')
        # Only 1 external call (OSRM routing); start & finish resolved locally
        self.assertEqual(mock_get.call_count, 1)

    def test_weather_api_requires_valid_coordinates(self):
        resp = self.client.get('/api/weather/')
        self.assertEqual(resp.status_code, 400)
        self.assertFalse(resp.json()['ok'])

    @patch('route_planner.services.weather.requests.get')
    def test_weather_api_returns_open_meteo_data(self, mock_get):
        mock_get.return_value.status_code = 200
        mock_get.return_value.raise_for_status = lambda: None
        mock_get.return_value.json.return_value = {
            'current': {
                'temperature_2m': 64.4,
                'wind_speed_10m': 9.2,
                'precipitation': 0.0,
                'weather_code': 1,
            }
        }
        resp = self.client.get('/api/weather/', {'lat': '35.08', 'lon': '-106.65'})
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertTrue(data['ok'])
        self.assertEqual(data['temp_f'], 64)
        self.assertEqual(data['wind_mph'], 9)
        self.assertEqual(data['label'], 'Partly cloudy')
        self.assertEqual(data['source'], 'open-meteo')

    @patch('route_planner.services.weather.requests.get')
    def test_weather_api_falls_back_to_wttr_when_open_meteo_fails(self, mock_get):
        import requests as req_lib

        wttr_resp = type('Resp', (), {
            'raise_for_status': lambda self: None,
            'json': lambda self: {
                'current_condition': [{
                    'temp_F': '72',
                    'windspeedMiles': '11',
                    'precipInches': '0.0',
                    'weatherDesc': [{'value': 'Sunny'}],
                }]
            },
        })()
        mock_get.side_effect = [req_lib.RequestException('timeout'), wttr_resp]

        resp = self.client.get('/api/weather/', {'lat': '35.12', 'lon': '-106.55'})
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertTrue(data['ok'])
        self.assertEqual(data['temp_f'], 72)
        self.assertEqual(data['label'], 'Sunny')
        self.assertEqual(data['source'], 'wttr.in')

    def test_route_weather_api_requires_valid_points(self):
        resp = self.client.get('/api/route-weather/')
        self.assertEqual(resp.status_code, 400)
        self.assertFalse(resp.json()['ok'])

    @patch('route_planner.services.weather.requests.get')
    def test_route_weather_api_returns_all_waypoints(self, mock_get):
        mock_get.return_value.status_code = 200
        mock_get.return_value.raise_for_status = lambda: None
        mock_get.return_value.json.return_value = {
            'current': {
                'temperature_2m': 58.0,
                'wind_speed_10m': 7.0,
                'precipitation': 0.0,
                'weather_code': 0,
            }
        }
        resp = self.client.get(
            '/api/route-weather/',
            {'points': '42.36,-71.06|41.76,-72.68|40.71,-74.01'},
        )
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertTrue(data['ok'])
        self.assertEqual(len(data['points']), 3)
        self.assertTrue(all(p['ok'] and p['temp_f'] == 58 for p in data['points']))
