import json
from math import asin, cos, isfinite, radians, sin, sqrt
from urllib.error import URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from django.conf import settings
from drf_spectacular.utils import extend_schema
from rest_framework import serializers
from rest_framework.exceptions import APIException
from rest_framework.response import Response
from rest_framework.throttling import UserRateThrottle
from rest_framework.views import APIView

from .api import PlaceSerializer

OVERPASS_URL = "https://overpass-api.de/api/interpreter"


class SearchInput(serializers.Serializer):
    query = serializers.CharField(min_length=3, max_length=160)
    latitude = serializers.FloatField(min_value=-90, max_value=90, required=False, allow_null=True)
    longitude = serializers.FloatField(min_value=-180, max_value=180, required=False, allow_null=True)

    def validate(self, attrs):
        lat = attrs.get("latitude")
        lon = attrs.get("longitude")
        if (lat is None) != (lon is None):
            raise serializers.ValidationError("Provide both latitude and longitude to bias search.")
        if lat is not None and (not isfinite(lat) or not isfinite(lon)):
            raise serializers.ValidationError("Provide valid coordinates.")
        return attrs


class NearbyInput(serializers.Serializer):
    latitude = serializers.FloatField(min_value=-90, max_value=90)
    longitude = serializers.FloatField(min_value=-180, max_value=180)
    category = serializers.ChoiceField(
        choices=("all", "fuel", "food", "rest", "medical", "police", "hospital", "public_place", "help"),
        default="all",
        required=False,
    )
    radius_meters = serializers.IntegerField(min_value=500, max_value=25000, default=8000, required=False)


class NearbyPlaceSerializer(serializers.Serializer):
    id = serializers.CharField()
    name = serializers.CharField()
    category = serializers.ChoiceField(choices=("fuel", "food", "rest", "medical"))
    address = serializers.CharField()
    phone = serializers.CharField(allow_blank=True)
    latitude = serializers.FloatField()
    longitude = serializers.FloatField()
    distance_km = serializers.FloatField()
    distance_label = serializers.CharField()
    detour_label = serializers.CharField()
    subtitle = serializers.CharField()


def _haversine_km(lat1, lon1, lat2, lon2):
    r = 6371.0
    dlat = radians(lat2 - lat1)
    dlon = radians(lon2 - lon1)
    a = sin(dlat / 2) ** 2 + cos(radians(lat1)) * cos(radians(lat2)) * sin(dlon / 2) ** 2
    return 2 * r * asin(min(1.0, sqrt(a)))


def _overpass_filter(category):
    if category == "fuel":
        return ['node["amenity"="fuel"]', 'way["amenity"="fuel"]']
    if category == "food":
        return ['node["amenity"~"^(cafe|restaurant|fast_food)$"]', 'way["amenity"~"^(cafe|restaurant|fast_food)$"]']
    if category == "rest":
        return ['node["tourism"~"^(hotel|hostel|guest_house)$"]', 'node["highway"~"^(rest_area|services)$"]']
    if category == "medical":
        return ['node["amenity"~"^(hospital|clinic|pharmacy)$"]', 'way["amenity"~"^(hospital|clinic|pharmacy)$"]']
    if category == "police":
        return ['node["amenity"="police"]', 'way["amenity"="police"]']
    if category == "hospital":
        return ['node["amenity"~"^(hospital|clinic)$"]', 'way["amenity"~"^(hospital|clinic)$"]']
    if category == "public_place":
        return [
            'node["shop"="mall"]',
            'way["shop"="mall"]',
            'node["amenity"~"^(fire_station|townhall|library|marketplace|bus_station)$"]',
            'node["railway"="station"]',
        ]
    if category == "help":
        return [
            'node["amenity"="police"]',
            'way["amenity"="police"]',
            'node["amenity"~"^(hospital|clinic)$"]',
            'way["amenity"~"^(hospital|clinic)$"]',
            'node["shop"="mall"]',
            'node["amenity"~"^(fire_station|bus_station)$"]',
            'node["railway"="station"]',
        ]
    return [
        'node["amenity"="fuel"]',
        'node["amenity"~"^(cafe|restaurant|fast_food)$"]',
        'node["tourism"~"^(hotel|hostel|guest_house)$"]',
        'node["highway"~"^(rest_area|services)$"]',
        'node["amenity"~"^(hospital|clinic|pharmacy)$"]',
    ]


def _classify_osm_tags(tags):
    amenity = (tags.get("amenity") or "").lower()
    tourism = (tags.get("tourism") or "").lower()
    highway = (tags.get("highway") or "").lower()
    if amenity == "police":
        return "police", "Police"
    if amenity in ("hospital", "clinic"):
        return "hospital", "24h care" if tags.get("opening_hours") == "24/7" else "Hospital"
    if amenity == "pharmacy":
        return "medical", "24h care" if tags.get("opening_hours") == "24/7" else "Medical"
    if amenity in ("fire_station", "townhall", "library", "marketplace", "bus_station") or tags.get("shop") == "mall" or tags.get("railway") == "station":
        return "public_place", "Public place"
    if amenity == "fuel":
        return "fuel", "Fuel"
    if amenity in ("cafe", "restaurant", "fast_food"):
        return "food", "Food"
    if tourism in ("hotel", "hostel", "guest_house") or highway in ("rest_area", "services"):
        return "rest", "Rest"
    return None, ""


def _default_name(cat):
    return {
        "fuel": "Fuel station",
        "food": "Roadside cafe",
        "rest": "Rest stop",
        "medical": "Medical care",
        "police": "Police station",
        "hospital": "Hospital / clinic",
        "public_place": "Public place",
    }.get(cat, "Nearby place")


def _query_overpass(lat, lon, radius, category):
    clauses = _overpass_filter(category)
    around = f"(around:{radius},{lat:.5f},{lon:.5f})"
    body = "[out:json][timeout:6];(" + "".join(f"{c}{around};" for c in clauses) + ");out center 24;"
    req = Request(
        OVERPASS_URL,
        data=urlencode({"data": body}).encode(),
        headers={"Accept": "application/json", "User-Agent": "Halo/1.0"},
    )
    with urlopen(req, timeout=7.0) as response:
        payload = json.load(response)
    elements = payload.get("elements") or []
    results = []
    seen = set()
    for el in elements:
        tags = el.get("tags") or {}
        cat, cat_tag = _classify_osm_tags(tags)
        if not cat:
            continue
        p_lat = el.get("lat") if el.get("lat") is not None else (el.get("center") or {}).get("lat")
        p_lon = el.get("lon") if el.get("lon") is not None else (el.get("center") or {}).get("lon")
        if p_lat is None or p_lon is None:
            continue
        try:
            p_lat_f = float(p_lat)
            p_lon_f = float(p_lon)
        except (TypeError, ValueError):
            continue
        if not (isfinite(p_lat_f) and isfinite(p_lon_f)):
            continue
        name = (tags.get("name:en") or tags.get("name") or tags.get("brand") or tags.get("operator") or _default_name(cat)).strip()
        dedupe_key = (name.lower(), round(p_lat_f, 3), round(p_lon_f, 3))
        if dedupe_key in seen:
            continue
        seen.add(dedupe_key)
        street = " ".join(part for part in (tags.get("addr:housenumber"), tags.get("addr:street")) if part)
        address = text_parts(
            street,
            tags.get("addr:suburb"),
            tags.get("addr:city") or tags.get("addr:district"),
            tags.get("addr:state"),
        ) or f"{cat_tag} stop near you"
        phone = (tags.get("phone") or tags.get("contact:phone") or "").strip()[:32]
        km = round(_haversine_km(lat, lon, p_lat_f, p_lon_f), 1)
        detour_min = max(2, round(km * 2.1))
        distance_label = f"{km:.1f} km away" if km >= 0.2 else "Nearby"
        detour_label = f"+{detour_min} min" if cat == "fuel" else cat_tag
        results.append({
            "id": f"osm:{el.get('type', 'n')}:{el.get('id')}",
            "name": name[:120],
            "category": cat,
            "address": address[:300],
            "phone": phone,
            "latitude": p_lat_f,
            "longitude": p_lon_f,
            "distance_km": km,
            "distance_label": distance_label,
            "detour_label": detour_label,
            "subtitle": f"{distance_label} · {detour_label}",
        })
    results.sort(key=lambda item: item["distance_km"])
    return results[:12]


def _fallback_photon_nearby(lat, lon, category, radius_meters=8000):
    endpoint = settings.PLACE_SEARCH_URL
    if not endpoint:
        return []
    queries_by_category = {
        "fuel": [("fuel", "fuel"), ("petrol pump", "fuel")],
        "food": [("cafe", "food"), ("restaurant", "food")],
        "rest": [("hotel", "rest")],
        "medical": [("hospital", "medical"), ("pharmacy", "medical")],
        "police": [("police station", "police"), ("police", "police")],
        "hospital": [("hospital", "hospital"), ("clinic", "hospital")],
        "public_place": [("metro station", "public_place"), ("fire station", "public_place"), ("mall", "public_place")],
        "help": [("police station", "police"), ("hospital", "hospital"), ("metro station", "public_place")],
        "all": [("fuel", "fuel"), ("cafe", "food"), ("hospital", "medical")],
    }
    queries = queries_by_category.get(category, queries_by_category["help"])
    max_km = max(1.0, radius_meters / 1000.0)
    results = []
    seen = set()
    for term, cat in queries:
        params = urlencode({"q": term, "lat": f"{lat:.5f}", "lon": f"{lon:.5f}", "limit": 6, "lang": "en"})
        upstream = Request(f"{endpoint}?{params}", headers={"Accept": "application/json", "User-Agent": "Halo/1.0"})
        try:
            with urlopen(upstream, timeout=3.0) as response:
                features = json.load(response).get("features") or []
        except (URLError, TimeoutError, ValueError, KeyError, TypeError):
            continue
        for feature in features:
            place = normalize_place(feature)
            if not place:
                continue
            km = round(_haversine_km(lat, lon, place["latitude"], place["longitude"]), 1)
            if km > max_km:
                continue
            key = (place["name"].lower(), round(place["latitude"], 3), round(place["longitude"], 3))
            if key in seen:
                continue
            seen.add(key)
            detour_min = max(2, round(km * 2.1))
            distance_label = f"{km:.1f} km away" if km >= 0.2 else "Nearby"
            detour_label = f"+{detour_min} min" if cat == "fuel" else cat.replace("_", " ").title()
            results.append({
                "id": f"photon:{len(results)}:{key[1]}:{key[2]}",
                "name": place["name"],
                "category": cat,
                "address": place["address"] or place["name"],
                "phone": "",
                "latitude": place["latitude"],
                "longitude": place["longitude"],
                "distance_km": km,
                "distance_label": distance_label,
                "detour_label": detour_label,
                "subtitle": f"{distance_label} · {detour_label}",
            })
        if category not in ("all", "help") and len(results) >= 6:
            break
        if len(results) >= 12:
            break
    results.sort(key=lambda item: item["distance_km"])
    return results[:12]


class PlaceSearchThrottle(UserRateThrottle):
    scope = "place-search"
    rate = "12/min"


class PlaceSearchUnavailable(APIException):
    status_code = 503
    default_detail = "Place search is unavailable right now. You can enter a place manually."


def text_parts(*parts):
    return ", ".join(dict.fromkeys(str(part).strip() for part in parts if part))


def normalize_place(feature):
    try:
        properties = feature["properties"]
        longitude, latitude = feature["geometry"]["coordinates"][:2]
        if not isinstance(properties, dict) or not (-90 <= latitude <= 90 and -180 <= longitude <= 180):
            return None
    except (KeyError, TypeError, ValueError):
        return None
    street = " ".join(str(part) for part in (properties.get("housenumber"), properties.get("street")) if part)
    name = properties.get("name") or street or properties.get("city")
    if not isinstance(name, str) or not name.strip():
        return None
    return {
        "name": name[:120],
        "address": text_parts(street, properties.get("district"), properties.get("city"), properties.get("state"), properties.get("country"))[:300],
        "latitude": latitude,
        "longitude": longitude,
    }


class PlaceSearchView(APIView):
    throttle_classes = [PlaceSearchThrottle]

    @extend_schema(request=SearchInput, responses=PlaceSerializer(many=True))
    def post(self, request):
        search = SearchInput(data=request.data)
        search.is_valid(raise_exception=True)
        endpoint = settings.PLACE_SEARCH_URL
        if not endpoint:
            raise PlaceSearchUnavailable()

        lat = search.validated_data.get("latitude")
        lon = search.validated_data.get("longitude")
        has_bias = lat is not None and lon is not None
        query_params = {
            "q": search.validated_data["query"],
            "limit": 15 if has_bias else 6,
            "lang": "en",
        }
        if has_bias:
            query_params["lat"] = f"{lat:.5f}"
            query_params["lon"] = f"{lon:.5f}"
            query_params["location_bias_scale"] = "0.25"

        params = urlencode(query_params)
        upstream = Request(f"{endpoint}?{params}", headers={"Accept": "application/json", "User-Agent": "Halo/1.0"})
        try:
            with urlopen(upstream, timeout=7) as response:
                results = json.load(response)["features"]
                if not isinstance(results, list):
                    raise ValueError("Unexpected geocoder response")
        except (URLError, TimeoutError, ValueError, KeyError, TypeError) as error:
            raise PlaceSearchUnavailable() from error

        normalized = [place for feature in results if (place := normalize_place(feature)) is not None]
        if has_bias:
            # Keep local metro/city results strictly ahead of distant global matches.
            normalized.sort(
                key=lambda item: (
                    0 if _haversine_km(lat, lon, item["latitude"], item["longitude"]) <= 60 else 1,
                    _haversine_km(lat, lon, item["latitude"], item["longitude"]),
                )
            )
        return Response(normalized[:6])


class NearbyPlacesView(APIView):
    throttle_classes = [PlaceSearchThrottle]

    @extend_schema(request=NearbyInput, responses=NearbyPlaceSerializer(many=True))
    def post(self, request):
        payload = NearbyInput(data=request.data)
        payload.is_valid(raise_exception=True)
        lat = payload.validated_data["latitude"]
        lon = payload.validated_data["longitude"]
        category = payload.validated_data.get("category", "all")
        radius = payload.validated_data.get("radius_meters", 8000)

        try:
            places = _query_overpass(lat, lon, radius, category)
        except (URLError, TimeoutError, ValueError, KeyError, TypeError):
            places = []

        if not places:
            places = _fallback_photon_nearby(lat, lon, category, radius)

        return Response(NearbyPlaceSerializer(places, many=True).data)
