import json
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


class SearchInput(serializers.Serializer):
    query = serializers.CharField(min_length=3, max_length=160)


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

        params = urlencode({"q": search.validated_data["query"], "limit": 6})
        upstream = Request(f"{endpoint}?{params}", headers={"Accept": "application/json", "User-Agent": "Halo/1.0"})
        try:
            with urlopen(upstream, timeout=7) as response:
                results = json.load(response)["features"]
                if not isinstance(results, list):
                    raise ValueError("Unexpected geocoder response")
        except (URLError, TimeoutError, ValueError, KeyError, TypeError) as error:
            raise PlaceSearchUnavailable() from error

        places = [place for feature in results[:6] if (place := normalize_place(feature)) is not None]
        return Response(places)
