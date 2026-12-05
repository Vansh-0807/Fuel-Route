from django.db import models


class FuelStation(models.Model):
    """Geocoded US truckstop fuel station from the OPIS assessment dataset."""

    opis_id = models.IntegerField(unique=True, db_index=True)
    name = models.CharField(max_length=255)
    address = models.CharField(max_length=255)
    city = models.CharField(max_length=120, db_index=True)
    state = models.CharField(max_length=2, db_index=True)
    rack_id = models.IntegerField(null=True, blank=True)
    price_per_gallon = models.FloatField(db_index=True)
    lat = models.FloatField(null=True, blank=True, db_index=True)
    lon = models.FloatField(null=True, blank=True, db_index=True)

    class Meta:
        ordering = ['opis_id']
        indexes = [
            models.Index(fields=['lat', 'lon'], name='idx_station_coords'),
            models.Index(fields=['state', 'city'], name='idx_station_state_city'),
        ]

    def __str__(self) -> str:
        return f"{self.name} ({self.city}, {self.state}) - ${self.price_per_gallon:.3f}"

    def to_dict(self) -> dict:
        return {
            'opis_id': self.opis_id,
            'name': self.name,
            'address': self.address,
            'city': self.city,
            'state': self.state,
            'lat': self.lat,
            'lon': self.lon,
        }
