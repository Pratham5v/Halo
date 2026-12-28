from datetime import timedelta
import html
import secrets

from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle
from rest_framework.views import APIView

from .models import Journey, JourneyShareLink


def _is_link_expired(link: JourneyShareLink, now) -> bool:
    if link.revoked_at is not None:
        return True
    if link.expires_at <= now:
        return True
    if link.journey.status in (Journey.Status.ARRIVED, Journey.Status.CANCELLED):
        return True
    return False


def _serialize_public_status(link: JourneyShareLink, now) -> dict:
    journey = link.journey
    expired = _is_link_expired(link, now)
    trip = journey.saved_trip
    snapshot = journey.trip_snapshot or {}
    origin_label = (trip.origin_label if trip else None) or snapshot.get("origin_label") or "Start"
    destination_label = (trip.destination_label if trip else None) or snapshot.get("destination_label") or "Destination"
    first_name = (journey.sender.first_name or "Someone").strip() or "Someone"

    payload = {
        "first_name": first_name,
        "status": "expired" if (link.revoked_at is not None or (link.expires_at <= now and journey.status not in (Journey.Status.ARRIVED, Journey.Status.CANCELLED))) else journey.status,
        "is_checkin": bool(journey.is_checkin),
        "origin_label": origin_label,
        "destination_label": destination_label,
        "started_at": journey.started_at.isoformat(),
        "expected_arrival_at": journey.expected_arrival_at.isoformat(),
        "alert_at": journey.alert_at.isoformat(),
        "closed_at": journey.closed_at.isoformat() if journey.closed_at else None,
        "expires_at": link.expires_at.isoformat(),
        "expired": expired,
        "include_location": bool(link.include_location and not expired),
        "location": None,
    }

    # Privacy-first: coordinates are stripped immediately on arrival, cancel, revoke, or expiry.
    if not expired and link.include_location and isinstance(journey.live_point, dict):
        lat = journey.live_point.get("latitude")
        lng = journey.live_point.get("longitude")
        if isinstance(lat, (int, float)) and isinstance(lng, (int, float)):
            payload["location"] = {
                "latitude": lat,
                "longitude": lng,
                "recorded_at": journey.live_point.get("recorded_at"),
            }
    return payload


def _apply_privacy_headers(response):
    response["Referrer-Policy"] = "no-referrer"
    response["X-Robots-Tag"] = "noindex, nofollow"
    response["Cache-Control"] = "no-store"
    return response


class JourneyShareLinkView(APIView):
    """Create/reuse or revoke an expiring zero-app web tracking link for a journey."""

    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, journey_id):
        journey = get_object_or_404(Journey.objects.select_related("sender"), pk=journey_id)
        if journey.sender_id != request.user.id:
            return Response({"detail": "Only the journey sender can create a share link."}, status=status.HTTP_403_FORBIDDEN)
        if journey.status in (Journey.Status.ARRIVED, Journey.Status.CANCELLED):
            return Response({"detail": "This journey has already ended."}, status=status.HTTP_400_BAD_REQUEST)

        include_location = bool(request.data.get("include_location", False))
        now = timezone.now()
        default_expiry = max(journey.alert_at + timedelta(hours=2), now + timedelta(hours=1))

        existing = (
            JourneyShareLink.objects.filter(
                journey=journey,
                revoked_at__isnull=True,
                expires_at__gt=now,
            )
            .order_by("-created_at")
            .first()
        )
        if existing:
            if existing.include_location != include_location:
                existing.include_location = include_location
                existing.save(update_fields=["include_location"])
            link = existing
        else:
            link = JourneyShareLink.objects.create(
                journey=journey,
                token=secrets.token_urlsafe(24),
                created_by=request.user,
                include_location=include_location,
                expires_at=default_expiry,
            )

        share_url = request.build_absolute_uri(f"/t/{link.token}/")
        return Response(
            {
                "token": link.token,
                "share_url": share_url,
                "expires_at": link.expires_at.isoformat(),
                "include_location": link.include_location,
            },
            status=status.HTTP_200_OK,
        )

    def delete(self, request, journey_id):
        journey = get_object_or_404(Journey, pk=journey_id)
        if journey.sender_id != request.user.id:
            return Response({"detail": "Only the journey sender can revoke share links."}, status=status.HTTP_403_FORBIDDEN)
        now = timezone.now()
        revoked = JourneyShareLink.objects.filter(journey=journey, revoked_at__isnull=True).update(revoked_at=now)
        return Response({"revoked": revoked})


class PublicShareStatusView(APIView):
    permission_classes = [permissions.AllowAny]
    throttle_classes = [AnonRateThrottle]

    def get(self, _request, token):
        link = (
            JourneyShareLink.objects.select_related("journey", "journey__sender", "journey__saved_trip")
            .filter(token=token)
            .first()
        )
        if not link:
            return _apply_privacy_headers(Response({"detail": "Link not found or expired."}, status=status.HTTP_404_NOT_FOUND))
        data = _serialize_public_status(link, timezone.now())
        return _apply_privacy_headers(Response(data))


def public_share_page(_request, token: str):
    link = (
        JourneyShareLink.objects.select_related("journey", "journey__sender", "journey__saved_trip")
        .filter(token=token)
        .first()
    )
    if not link:
        body = """<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <meta name="robots" content="noindex,nofollow" />
  <title>Halo — Link expired</title>
  <style>
    body{margin:0;background:#FFF9F7;color:#1C153A;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;padding:24px;box-sizing:border-box}
    .card{max-width:420px;width:100%;background:#FFFFFF;border:1px solid #ECE3EE;border-radius:22px;padding:28px;box-shadow:0 10px 30px rgba(28,21,58,0.06);text-align:center}
    .brand{font-family:Georgia,serif;font-weight:800;font-size:28px;letter-spacing:-0.04em;margin-bottom:14px}
    .dot{color:#4720EA}
    h1{font-family:Georgia,serif;font-size:24px;margin:0 0 8px}
    p{color:#665D78;font-size:14.5px;line-height:1.5;margin:0}
  </style>
</head>
<body>
  <div class="card">
    <div class="brand">halo<span class="dot">.</span></div>
    <h1>This link has expired.</h1>
    <p>For privacy, Halo tracking links stop working once a trip ends or expires.</p>
  </div>
</body>
</html>"""
        return _apply_privacy_headers(HttpResponse(body, status=404))

    safe_token = html.escape(token)
    initial = _serialize_public_status(link, timezone.now())
    first_name = html.escape(initial["first_name"])
    dest = html.escape(initial["destination_label"])

    page = f"""<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <meta name="robots" content="noindex,nofollow" />
  <title>Halo — {first_name}'s trip to {dest}</title>
  <style>
    *{{box-sizing:border-box}}
    body{{margin:0;background:#FFF9F7;color:#1C153A;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:20px}}
    .wrap{{max-width:440px;width:100%}}
    .brand{{font-family:Georgia,serif;font-weight:800;font-size:30px;letter-spacing:-0.04em;margin:0 0 14px 4px}}
    .dot{{color:#4720EA}}
    .card{{background:#FFFFFF;border:1px solid #ECE3EE;border-radius:24px;padding:24px;box-shadow:0 14px 36px rgba(28,21,58,0.07)}}
    .pill{{display:inline-flex;align-items:center;gap:7px;padding:6px 12px;border-radius:999px;font-size:12.5px;font-weight:700;background:#EEE6FA;color:#4720EA;margin-bottom:14px}}
    .pill.safe{{background:#E4F3ED;color:#177365}}
    .pill.grace{{background:#FFF1DD;color:#8B4D09}}
    .pill.expired{{background:#F1EDF4;color:#665D78}}
    .pdot{{width:7px;height:7px;border-radius:50%;background:currentColor}}
    h1{{font-family:Georgia,serif;font-size:30px;line-height:1.12;letter-spacing:-0.03em;margin:0 0 6px}}
    .sub{{color:#665D78;font-size:14.5px;line-height:1.45;margin:0 0 20px}}
    .grid{{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:16px}}
    .stat{{background:#FAF7FB;border:1px solid #EFE8F3;border-radius:14px;padding:12px}}
    .label{{font-size:11.5px;color:#786E88;margin-bottom:3px}}
    .value{{font-size:16px;font-weight:700;font-variant-numeric:tabular-nums}}
    .loc{{display:flex;align-items:center;justify-content:space-between;gap:10px;background:#F4EEFC;border:1px solid #DED1F2;border-radius:14px;padding:12px 14px;margin-bottom:14px;text-decoration:none;color:#1C153A}}
    .loc strong{{display:block;font-size:13.5px;color:#4720EA}}
    .loc span{{font-size:12px;color:#665D78}}
    .note{{font-size:12px;color:#827892;text-align:center;margin:14px 0 0;line-height:1.45}}
  </style>
</head>
<body>
  <div class="wrap">
    <div class="brand">halo<span class="dot">.</span></div>
    <div class="card">
      <div id="pill" class="pill"><span class="pdot"></span><span id="status-text">On the way</span></div>
      <h1 id="headline">{first_name} is heading to {dest}.</h1>
      <p id="sub" class="sub">Loading live trip status…</p>
      <div class="grid">
        <div class="stat"><div class="label">Left at</div><div id="started" class="value">—</div></div>
        <div class="stat"><div class="label">Expected by</div><div id="eta" class="value">—</div></div>
      </div>
      <div id="loc-slot"></div>
    </div>
    <p id="footer" class="note">Shared privately with Halo. This link expires automatically when the trip ends.</p>
  </div>
  <script>
    const TOKEN = "{safe_token}";
    let timer = null;
    function fmtTime(iso) {{
      if (!iso) return '—';
      const d = new Date(iso);
      return d.toLocaleTimeString([], {{ hour: '2-digit', minute: '2-digit' }});
    }}
    function render(data) {{
      const pill = document.getElementById('pill');
      const statusText = document.getElementById('status-text');
      const headline = document.getElementById('headline');
      const sub = document.getElementById('sub');
      const started = document.getElementById('started');
      const eta = document.getElementById('eta');
      const locSlot = document.getElementById('loc-slot');
      const footer = document.getElementById('footer');

      started.textContent = fmtTime(data.started_at);
      eta.textContent = fmtTime(data.expected_arrival_at);

      if (data.status === 'arrived') {{
        pill.className = 'pill safe';
        statusText.textContent = 'Arrived safe';
        headline.textContent = `${{data.first_name}} arrived safe.`;
        sub.textContent = `Checked in at ${{fmtTime(data.closed_at || data.expected_arrival_at)}}. This link is now closed.`;
        locSlot.innerHTML = '';
        footer.textContent = 'For privacy, location and live updates stopped automatically on arrival.';
        if (timer) {{ clearInterval(timer); timer = null; }}
        return;
      }}
      if (data.expired || data.status === 'cancelled' || data.status === 'expired') {{
        pill.className = 'pill expired';
        statusText.textContent = 'Link expired';
        headline.textContent = 'This trip link has expired.';
        sub.textContent = 'No further updates or location data are shared.';
        locSlot.innerHTML = '';
        footer.textContent = 'Halo tracking links expire automatically when a trip ends.';
        if (timer) {{ clearInterval(timer); timer = null; }}
        return;
      }}

      const now = Date.now();
      const dueMs = Date.parse(data.expected_arrival_at);
      const minsLeft = Math.max(0, Math.ceil((dueMs - now) / 60000));
      if (data.status === 'overdue' || now >= dueMs) {{
        pill.className = 'pill grace';
        statusText.textContent = data.status === 'overdue' ? 'Check-in overdue' : 'Grace period';
        headline.textContent = `${{data.first_name}} is heading to ${{data.destination_label}}.`;
        sub.textContent = data.status === 'overdue'
          ? 'Expected arrival has passed. No check-in yet.'
          : 'Expected arrival just passed — waiting for check-in.';
      }} else {{
        pill.className = 'pill';
        statusText.textContent = 'On the way';
        headline.textContent = `${{data.first_name}} is heading to ${{data.destination_label}}.`;
        sub.textContent = minsLeft > 0
          ? `About ${{minsLeft}} min remaining · From ${{data.origin_label}}`
          : `Arriving shortly · From ${{data.origin_label}}`;
      }}

      if (data.location && typeof data.location.latitude === 'number') {{
        const lat = data.location.latitude.toFixed(5);
        const lng = data.location.longitude.toFixed(5);
        const url = `https://maps.google.com/?q=${{lat}},${{lng}}`;
        locSlot.innerHTML = `<a class="loc" href="${{url}}" target="_blank" rel="noopener noreferrer"><div><strong>Open live pin on map</strong><span>Last updated ${{fmtTime(data.location.recorded_at)}}</span></div><span>→</span></a>`;
      }} else {{
        locSlot.innerHTML = '';
      }}
    }}
    async function poll() {{
      try {{
        const res = await fetch(`/api/v1/share/${{TOKEN}}/`, {{ cache: 'no-store' }});
        if (!res.ok) return;
        const data = await res.json();
        render(data);
      }} catch (_e) {{}}
    }}
    poll();
    timer = setInterval(poll, 15000);
  </script>
</body>
</html>"""
    return _apply_privacy_headers(HttpResponse(page))
