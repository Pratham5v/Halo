from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, unquote, urljoin, urlparse
from urllib.request import HTTPRedirectHandler, Request, build_opener
import re

from rest_framework import permissions, serializers, status
from rest_framework.response import Response
from rest_framework.throttling import UserRateThrottle
from rest_framework.views import APIView

_ALLOWED_HOSTS = {
    "maps.app.goo.gl",
    "goo.gl",
    "maps.google.com",
    "www.google.com",
    "google.com",
    "trip.uber.com",
    "m.uber.com",
    "uber.com",
    "ola.cab",
    "www.olacabs.com",
    "olacabs.com",
    "rapido.bike",
    "www.rapido.bike",
    "careem.com",
    "www.careem.com",
}


class ResolveLinkInput(serializers.Serializer):
    url = serializers.URLField(max_length=1000)


class ResolveLinkThrottle(UserRateThrottle):
    scope = "resolve-link"
    rate = "20/min"


def _is_allowed_url(raw: str) -> bool:
    try:
        parsed = urlparse(raw)
    except Exception:
        return False
    if parsed.scheme not in ("https", "http"):
        return False
    host = (parsed.hostname or "").lower()
    return host in _ALLOWED_HOSTS


class _NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def _extract_google_maps_info(url: str) -> dict:
    parsed = urlparse(url)
    title = None
    lat = None
    lng = None

    # /place/<Name>/@lat,lng
    m_place = re.search(r"/place/([^/]+)", parsed.path)
    if m_place:
        title = unquote(m_place.group(1)).replace("+", " ").strip()

    m_coords = re.search(r"@(-?\d+\.\d+),(-?\d+\.\d+)", url)
    if m_coords:
        try:
            lat = float(m_coords.group(1))
            lng = float(m_coords.group(2))
        except ValueError:
            lat = lng = None

    qs = parse_qs(parsed.query)
    if not title and qs.get("q"):
        q = qs["q"][0].strip()
        m_qcoords = re.match(r"^(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)$", q)
        if m_qcoords and lat is None:
            lat = float(m_qcoords.group(1))
            lng = float(m_qcoords.group(2))
        elif not m_qcoords:
            title = q

    if not title and qs.get("destination"):
        title = qs["destination"][0].strip()

    return {"title": title, "latitude": lat, "longitude": lng}


class ResolveLinkView(APIView):
    """Safely expand allowlisted map/ride short URLs without risking SSRF."""

    permission_classes = [permissions.IsAuthenticated]
    throttle_classes = [ResolveLinkThrottle]

    def post(self, request):
        serializer = ResolveLinkInput(data=request.data)
        serializer.is_valid(raise_exception=True)
        current_url = serializer.validated_data["url"].strip()

        if not _is_allowed_url(current_url):
            return Response({"detail": "Unsupported link domain."}, status=status.HTTP_400_BAD_REQUEST)

        opener = build_opener(_NoRedirect)
        hops = 0
        while hops < 5:
            hops += 1
            req = Request(
                current_url,
                method="HEAD",
                headers={"User-Agent": "HaloApp/1.1 (+https://halo.app)"},
            )
            try:
                with opener.open(req, timeout=3.0) as _resp:
                    break
            except HTTPError as err:
                if err.code in (301, 302, 303, 307, 308):
                    location = err.headers.get("Location")
                    if not location:
                        break
                    next_url = urljoin(current_url, location)
                    if not _is_allowed_url(next_url):
                        break
                    current_url = next_url
                    continue
                break
            except (URLError, TimeoutError, OSError):
                break

        info = _extract_google_maps_info(current_url)
        return Response(
            {
                "resolved_url": current_url,
                "title": info["title"],
                "latitude": info["latitude"],
                "longitude": info["longitude"],
            }
        )
