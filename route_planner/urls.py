from django.urls import path

from . import views

urlpatterns = [
    path('', views.landing_page, name='landing'),
    path('planner/', views.planner_page, name='planner'),
    path('api/route/', views.route_api, name='route-api'),
    path('api/weather/', views.weather_api, name='weather-api'),
    path('api/route-weather/', views.route_weather_api, name='route-weather-api'),
]
