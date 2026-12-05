MAX_RANGE_MILES = 500.0
MPG = 10.0
TANK_GALLONS = 50.0


class OptimizationError(Exception):
    """Raised when no valid refueling plan within 500-mile range can be found."""


def optimize_fuel_stops(
    candidates: list[dict],
    total_distance_miles: float,
    start_loc: dict,
) -> dict:
    """
    Compute the minimum-cost refueling plan along the route subject to a
    500-mile maximum range and 10 MPG fuel efficiency.

    Fuel is purchased at each stop for the leg that follows it, so:
    - sequence 0 ("start") covers the departure leg [0 -> first_stop or finish]
    - sequence 1..n ("stop") cover each subsequent leg up to finish.
    """
    if total_distance_miles <= 0:
        return _empty_plan(start_loc)

    # Keep only stations strictly between origin and destination
    en_route = [
        c for c in candidates
        if 0.5 < c['at_mile'] < total_distance_miles - 0.5
    ]

    # Departure fuel price: cheapest station near origin (<= 25 mi), else corridor average
    near_origin = [c['price_per_gallon'] for c in candidates if c['at_mile'] <= 25.0]
    if near_origin:
        start_price = min(near_origin)
    elif en_route:
        start_price = sum(c['price_per_gallon'] for c in en_route) / len(en_route)
    else:
        start_price = 3.500

    # If the entire trip fits within one 500-mile tank, no mid-route stops are required
    # unless a cheaper station exists along the way? Even then, 0 stops is valid & minimal.
    # Actually, if total_distance <= 500, we can finish in 1 departure leg with 0 stops.
    if total_distance_miles <= MAX_RANGE_MILES:
        gallons = round(total_distance_miles / MPG, 2)
        cost = round(gallons * start_price, 2)
        departure = _build_departure_row(start_loc, start_price, total_distance_miles, gallons, cost)
        return _build_result([departure], total_distance_miles, baseline_price=start_price)

    # Multi-stop trip (> 500 miles): range-aware greedy look-ahead
    selected = []
    current_mile = 0.0
    idx = 0
    n = len(en_route)

    # Pick first stop within (0, MAX_RANGE_MILES] — prefer cheapest reachable station
    first_window = [i for i in range(n) if en_route[i]['at_mile'] <= MAX_RANGE_MILES]
    if not first_window:
        raise OptimizationError('No fuel stations found within 500 miles of the start location.')

    # Choose cheapest station in the first 500 miles
    curr_idx = min(first_window, key=lambda i: (en_route[i]['price_per_gallon'], -en_route[i]['at_mile']))
    selected.append(en_route[curr_idx])
    current_mile = en_route[curr_idx]['at_mile']

    while total_distance_miles - current_mile > MAX_RANGE_MILES:
        curr_price = en_route[curr_idx]['price_per_gallon']
        limit_mile = current_mile + MAX_RANGE_MILES

        reachable = [
            i for i in range(curr_idx + 1, n)
            if en_route[i]['at_mile'] <= limit_mile
        ]
        if not reachable:
            raise OptimizationError(
                f'No fuel stations found between mile {current_mile:.1f} and {limit_mile:.1f}.'
            )

        # Look ahead for the first strictly cheaper station within 500 miles
        cheaper = [i for i in reachable if en_route[i]['price_per_gallon'] < curr_price]
        if cheaper:
            next_idx = cheaper[0]
        else:
            # No cheaper station reachable: pick the cheapest available ahead (preferring farther on tie)
            next_idx = min(reachable, key=lambda i: (en_route[i]['price_per_gallon'], -en_route[i]['at_mile']))

        selected.append(en_route[next_idx])
        curr_idx = next_idx
        current_mile = en_route[curr_idx]['at_mile']

    # Build fuel_stops payload matching frontend contract
    fuel_stops = []
    first_leg = round(selected[0]['at_mile'], 1)
    first_gal = round(first_leg / MPG, 2)
    first_cost = round(first_gal * start_price, 2)
    fuel_stops.append(_build_departure_row(start_loc, start_price, first_leg, first_gal, first_cost))

    for seq, stop in enumerate(selected, start=1):
        next_mile = selected[seq]['at_mile'] if seq < len(selected) else total_distance_miles
        leg_miles = round(next_mile - stop['at_mile'], 1)
        gallons = round(leg_miles / MPG, 2)
        price = round(stop['price_per_gallon'], 3)
        cost = round(gallons * price, 2)
        st = stop['station']
        fuel_stops.append({
            'sequence': seq,
            'type': 'stop',
            'station': {
                'opis_id': st['opis_id'],
                'name': st['name'],
                'address': st['address'],
                'city': st['city'],
                'state': st['state'],
                'lat': st['lat'],
                'lon': st['lon'],
            },
            'price_per_gallon': price,
            'at_mile': round(stop['at_mile'], 1),
            'leg_miles': leg_miles,
            'gallons': gallons,
            'cost': cost,
        })

    # Baseline for estimated_savings: average/max corridor price
    if en_route:
        avg_corridor = sum(c['price_per_gallon'] for c in en_route) / len(en_route)
        max_corridor = max(c['price_per_gallon'] for c in en_route)
        baseline_price = (avg_corridor + max_corridor) / 2.0
    else:
        baseline_price = start_price

    return _build_result(fuel_stops, total_distance_miles, baseline_price=baseline_price)


def _build_departure_row(start_loc: dict, price: float, leg_miles: float, gallons: float, cost: float) -> dict:
    label = start_loc.get('label') or start_loc.get('query') or 'Origin'
    city_part = label.split(',')[0].strip()
    state_part = label.split(',')[1].strip()[:2].upper() if ',' in label else 'US'
    return {
        'sequence': 0,
        'type': 'start',
        'station': {
            'opis_id': 0,
            'name': f'Departure fuel — {city_part}',
            'address': f'Origin average, {state_part}',
            'city': city_part,
            'state': state_part,
            'lat': start_loc['lat'],
            'lon': start_loc['lon'],
        },
        'price_per_gallon': round(price, 3),
        'at_mile': 0.0,
        'leg_miles': round(leg_miles, 1),
        'gallons': gallons,
        'cost': cost,
    }


def _build_result(fuel_stops: list[dict], total_distance_miles: float, baseline_price: float) -> dict:
    total_cost = round(sum(s['cost'] for s in fuel_stops), 2)
    total_gallons = round(sum(s['gallons'] for s in fuel_stops), 2)
    planned_stops = [s for s in fuel_stops if s['type'] == 'stop']
    prices = [s['price_per_gallon'] for s in planned_stops] or [s['price_per_gallon'] for s in fuel_stops]

    avg_price = round(total_cost / total_gallons, 3) if total_gallons > 0 else 0.0
    baseline_cost = total_gallons * baseline_price
    savings = round(max(0.0, baseline_cost - total_cost), 2)

    return {
        'fuel_stops': fuel_stops,
        'summary': {
            'total_fuel_cost': total_cost,
            'total_gallons': total_gallons,
            'total_distance_miles': round(total_distance_miles, 1),
            'stop_count': len(planned_stops),
            'avg_price_per_gallon': avg_price,
            'min_price_per_gallon': round(min(prices), 3),
            'max_price_per_gallon': round(max(prices), 3),
            'estimated_savings': savings,
        },
    }


def _empty_plan(start_loc: dict) -> dict:
    row = _build_departure_row(start_loc, 0.0, 0.0, 0.0, 0.0)
    return _build_result([row], 0.0, 0.0)
