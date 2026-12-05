"""US geographic constants, state codes, and fast local city lookup."""

US_STATES = {
    'AL', 'AK', 'AZ', 'AR', 'CA', 'CO', 'CT', 'DE', 'FL', 'GA',
    'HI', 'ID', 'IL', 'IN', 'IA', 'KS', 'KY', 'LA', 'ME', 'MD',
    'MA', 'MI', 'MN', 'MS', 'MO', 'MT', 'NE', 'NV', 'NH', 'NJ',
    'NM', 'NY', 'NC', 'ND', 'OH', 'OK', 'OR', 'PA', 'RI', 'SC',
    'SD', 'TN', 'TX', 'UT', 'VT', 'VA', 'WA', 'WV', 'WI', 'WY',
    'DC',
}

# Continental US + AK/HI rough bounding check for validating geocoded coordinates
def is_in_usa(lat: float, lon: float) -> bool:
    """Return True if (lat, lon) falls within US geographic bounds (CONUS, AK, HI)."""
    # Contiguous US
    if 24.3 <= lat <= 49.5 and -125.0 <= lon <= -66.8:
        return True
    # Alaska
    if 51.0 <= lat <= 71.5 and -179.5 <= lon <= -129.0:
        return True
    # Hawaii
    if 18.8 <= lat <= 22.3 and -160.5 <= lon <= -154.5:
        return True
    return False


# Fast local lookup for major US cities (0 external API calls for common queries)
US_MAJOR_CITIES = {
    'los angeles, ca': ('Los Angeles, CA', 34.0522, -118.2437),
    'new york, ny': ('New York, NY', 40.7128, -74.0060),
    'chicago, il': ('Chicago, IL', 41.8781, -87.6298),
    'houston, tx': ('Houston, TX', 29.7604, -95.3698),
    'phoenix, az': ('Phoenix, AZ', 33.4484, -112.0740),
    'philadelphia, pa': ('Philadelphia, PA', 39.9526, -75.1652),
    'san antonio, tx': ('San Antonio, TX', 29.4241, -98.4936),
    'san diego, ca': ('San Diego, CA', 32.7157, -117.1611),
    'dallas, tx': ('Dallas, TX', 32.7767, -96.7970),
    'san jose, ca': ('San Jose, CA', 37.3382, -121.8863),
    'austin, tx': ('Austin, TX', 30.2672, -97.7431),
    'jacksonville, fl': ('Jacksonville, FL', 30.3322, -81.6557),
    'fort worth, tx': ('Fort Worth, TX', 32.7555, -97.3308),
    'columbus, oh': ('Columbus, OH', 39.9612, -82.9988),
    'charlotte, nc': ('Charlotte, NC', 35.2271, -80.8431),
    'san francisco, ca': ('San Francisco, CA', 37.7749, -122.4194),
    'indianapolis, in': ('Indianapolis, IN', 39.7684, -86.1581),
    'seattle, wa': ('Seattle, WA', 47.6062, -122.3321),
    'denver, co': ('Denver, CO', 39.7392, -104.9903),
    'washington, dc': ('Washington, DC', 38.9072, -77.0369),
    'boston, ma': ('Boston, MA', 42.3601, -71.0589),
    'el paso, tx': ('El Paso, TX', 31.7619, -106.4850),
    'nashville, tn': ('Nashville, TN', 36.1627, -86.7816),
    'detroit, mi': ('Detroit, MI', 42.3314, -83.0458),
    'oklahoma city, ok': ('Oklahoma City, OK', 35.4676, -97.5164),
    'portland, or': ('Portland, OR', 45.5152, -122.6784),
    'las vegas, nv': ('Las Vegas, NV', 36.1699, -115.1398),
    'memphis, tn': ('Memphis, TN', 35.1495, -90.0490),
    'louisville, ky': ('Louisville, KY', 38.2527, -85.7585),
    'baltimore, md': ('Baltimore, MD', 39.2904, -76.6122),
    'milwaukee, wi': ('Milwaukee, WI', 43.0389, -87.9065),
    'albuquerque, nm': ('Albuquerque, NM', 35.0844, -106.6504),
    'tucson, az': ('Tucson, AZ', 32.2226, -110.9747),
    'fresno, ca': ('Fresno, CA', 36.7378, -119.7871),
    'sacramento, ca': ('Sacramento, CA', 38.5816, -121.4944),
    'kansas city, mo': ('Kansas City, MO', 39.0997, -94.5786),
    'atlanta, ga': ('Atlanta, GA', 33.7490, -84.3880),
    'miami, fl': ('Miami, FL', 25.7617, -80.1918),
    'omaha, ne': ('Omaha, NE', 41.2565, -95.9345),
    'raleigh, nc': ('Raleigh, NC', 35.7796, -78.6382),
    'minneapolis, mn': ('Minneapolis, MN', 44.9778, -93.2650),
    'cleveland, oh': ('Cleveland, OH', 41.4993, -81.6944),
    'new orleans, la': ('New Orleans, LA', 29.9511, -90.0715),
    'tampa, fl': ('Tampa, FL', 27.9506, -82.4572),
    'st. louis, mo': ('St. Louis, MO', 38.6270, -90.1994),
    'saint louis, mo': ('St. Louis, MO', 38.6270, -90.1994),
    'pittsburgh, pa': ('Pittsburgh, PA', 40.4406, -79.9959),
    'cincinnati, oh': ('Cincinnati, OH', 39.1031, -84.5120),
    'orlando, fl': ('Orlando, FL', 28.5383, -81.3792),
    'salt lake city, ut': ('Salt Lake City, UT', 40.7608, -111.8910),
    'richmond, va': ('Richmond, VA', 37.5407, -77.4360),
    'boise, id': ('Boise, ID', 43.6150, -116.2023),
    'little rock, ar': ('Little Rock, AR', 34.7465, -92.2896),
    'des moines, ia': ('Des Moines, IA', 41.5868, -93.6250),
    'knoxville, tn': ('Knoxville, TN', 35.9606, -83.9207),
    'flagstaff, az': ('Flagstaff, AZ', 35.1983, -111.6513),
    'amarillo, tx': ('Amarillo, TX', 35.2220, -101.8313),
    'cheyenne, wy': ('Cheyenne, WY', 41.1400, -104.8202),
    'fargo, nd': ('Fargo, ND', 46.8772, -96.7898),
    'sioux falls, sd': ('Sioux Falls, SD', 43.5446, -96.7311),
    'billings, mt': ('Billings, MT', 45.7833, -108.5007),
    'spokane, wa': ('Spokane, WA', 47.6588, -117.4260),
    'reno, nv': ('Reno, NV', 39.5296, -119.8138),
}
