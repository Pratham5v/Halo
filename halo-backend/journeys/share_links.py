from datetime import timedelta
import html
import json
import secrets

from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle
from rest_framework.views import APIView

from .models import Journey, JourneyEvent, JourneyShareLink


_MODE_LABELS = {
    "walk": "Walk",
    "transit": "Transit",
    "cab": "Cab",
    "drive": "Drive",
}


def _is_link_expired(link: JourneyShareLink, now) -> bool:
    if link.revoked_at is not None:
        return True
    if link.expires_at <= now:
        return True
    if link.journey.status in (Journey.Status.ARRIVED, Journey.Status.CANCELLED):
        return True
    return False


def _extract_coords(place) -> dict | None:
    if not isinstance(place, dict):
        return None
    lat = place.get("latitude")
    lng = place.get("longitude")
    if isinstance(lat, (int, float)) and isinstance(lng, (int, float)):
        return {"latitude": float(lat), "longitude": float(lng)}
    return None


def _event_label(event: JourneyEvent, origin_label: str, destination_label: str) -> str | None:
    if event.kind == JourneyEvent.Kind.DEPARTED:
        return f"Left {origin_label}"
    if event.kind == JourneyEvent.Kind.ETA_UPDATED:
        return "Updated arrival time"
    if event.kind == JourneyEvent.Kind.OVERDUE:
        return "Check-in overdue"
    if event.kind == JourneyEvent.Kind.ARRIVED:
        return f"Arrived safe at {destination_label}"
    if event.kind == JourneyEvent.Kind.CANCELLED:
        return "Trip ended"
    return None


def _serialize_public_status(link: JourneyShareLink, now) -> dict:
    journey = link.journey
    expired = _is_link_expired(link, now)
    trip = journey.saved_trip
    snapshot = journey.trip_snapshot or {}
    origin_label = (trip.origin_label if trip else None) or snapshot.get("origin_label") or "Start"
    destination_label = (trip.destination_label if trip else None) or snapshot.get("destination_label") or "Destination"
    first_name = (journey.sender.first_name or "Someone").strip() or "Someone"

    is_revoked_or_timed_out = (
        link.revoked_at is not None
        or (link.expires_at <= now and journey.status not in (Journey.Status.ARRIVED, Journey.Status.CANCELLED))
    )
    public_status = "expired" if is_revoked_or_timed_out else journey.status

    # Elapsed progress between started_at and expected_arrival_at (clamped 0..1)
    total_ms = max(1.0, (journey.expected_arrival_at - journey.started_at).total_seconds() * 1000.0)
    elapsed_ms = (now - journey.started_at).total_seconds() * 1000.0
    progress = 1.0 if journey.status == Journey.Status.ARRIVED else max(0.0, min(1.0, elapsed_ms / total_ms))

    # Safe public timeline (never leaks actor emails, phone numbers, or recipient lists).
    events = []
    if not is_revoked_or_timed_out:
        for ev in journey.events.order_by("recorded_at")[:12]:
            label = _event_label(ev, origin_label, destination_label)
            if not label:
                continue
            events.append({
                "kind": ev.kind,
                "label": label,
                "at": ev.recorded_at.isoformat(),
                "new_eta": (ev.data or {}).get("expected_arrival_at") if ev.kind == JourneyEvent.Kind.ETA_UPDATED else None,
            })

    payload = {
        "first_name": first_name,
        "status": public_status,
        "is_checkin": bool(journey.is_checkin),
        "origin_label": origin_label,
        "destination_label": destination_label,
        "travel_mode": journey.travel_mode or (trip.default_mode if trip else ""),
        "travel_mode_label": _MODE_LABELS.get(journey.travel_mode or (trip.default_mode if trip else ""), ""),
        "vehicle_plate": (journey.vehicle_plate or "").strip() if not expired else "",
        "note": (journey.note or "").strip() if not is_revoked_or_timed_out else "",
        "started_at": journey.started_at.isoformat(),
        "expected_arrival_at": journey.expected_arrival_at.isoformat(),
        "alert_at": journey.alert_at.isoformat(),
        "closed_at": journey.closed_at.isoformat() if journey.closed_at else None,
        "updated_at": journey.updated_at.isoformat(),
        "expires_at": link.expires_at.isoformat(),
        "expired": expired,
        "progress": round(progress, 4),
        "include_location": bool(link.include_location and not expired),
        "location": None,
        "origin_coords": None,
        "destination_coords": None,
        "events": events,
    }

    # Privacy-first: all coordinates are stripped immediately on arrival, cancel, revoke, or expiry.
    if not expired and link.include_location:
        if isinstance(journey.live_point, dict):
            lat = journey.live_point.get("latitude")
            lng = journey.live_point.get("longitude")
            if isinstance(lat, (int, float)) and isinstance(lng, (int, float)):
                payload["location"] = {
                    "latitude": float(lat),
                    "longitude": float(lng),
                    "recorded_at": journey.live_point.get("recorded_at"),
                }
        origin_place = (trip.origin_place if trip else None) or snapshot.get("origin_place")
        dest_place = (trip.destination_place if trip else None) or snapshot.get("destination_place")
        payload["origin_coords"] = _extract_coords(origin_place)
        payload["destination_coords"] = _extract_coords(dest_place)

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
  <meta name="theme-color" content="#FFF9F7" />
  <title>Halo — Link expired</title>
  <style>
    *{box-sizing:border-box}
    body{margin:0;background:#FFF9F7;color:#1C153A;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;padding:24px}
    .card{max-width:420px;width:100%;background:#FFFFFF;border:1px solid #ECE3EE;border-radius:26px;padding:32px 26px;box-shadow:0 16px 40px rgba(28,21,58,0.07);text-align:center}
    .brand{font-family:Georgia,'Iowan Old Style',serif;font-weight:800;font-size:30px;letter-spacing:-0.04em;margin-bottom:18px}
    .dot{color:#4720EA}
    .ring{width:56px;height:56px;border-radius:50%;background:#F3EEF7;color:#6E6582;display:inline-flex;align-items:center;justify-content:center;margin-bottom:14px;font-size:22px}
    h1{font-family:Georgia,'Iowan Old Style',serif;font-size:26px;letter-spacing:-0.02em;margin:0 0 8px}
    p{color:#665D78;font-size:14.5px;line-height:1.5;margin:0}
  </style>
</head>
<body>
  <div class="card">
    <div class="brand">halo<span class="dot">.</span></div>
    <div class="ring" aria-hidden="true">&#128274;</div>
    <h1>This link has expired.</h1>
    <p>For privacy, Halo tracking links close automatically once a trip ends or expires.</p>
  </div>
</body>
</html>"""
        return _apply_privacy_headers(HttpResponse(body, status=404))

    initial = _serialize_public_status(link, timezone.now())
    initial_json = json.dumps(initial).replace("</", "<\\/")
    safe_token = html.escape(token)
    first_name = html.escape(initial["first_name"])
    dest = html.escape(initial["destination_label"])
    og_desc = html.escape(
        f"Live trip status from {initial['origin_label']} to {initial['destination_label']}. Link expires automatically on arrival."
    )

    page = f"""<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover" />
  <meta name="robots" content="noindex,nofollow" />
  <meta name="theme-color" content="#FFF9F7" />
  <meta property="og:title" content="Halo · {first_name}'s trip to {dest}" />
  <meta property="og:description" content="{og_desc}" />
  <meta property="og:type" content="website" />
  <title>Halo — {first_name}'s trip to {dest}</title>
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" crossorigin="" />
  <style>
    :root {{
      --paper: #FFF9F7;
      --surface: #FFFFFF;
      --surface-soft: #F7F3FA;
      --ink: #1C153A;
      --muted: #6A607D;
      --line: #EBE2EE;
      --violet: #4720EA;
      --violet-soft: #EEE6FA;
      --safe: #167262;
      --safe-soft: #E3F4EE;
      --amber: #8B4D09;
      --amber-soft: #FFF1DC;
    }}
    * {{ box-sizing: border-box; }}
    html, body {{ margin: 0; padding: 0; background: var(--paper); color: var(--ink); font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; -webkit-font-smoothing: antialiased; }}
    body {{ min-height: 100vh; padding: 20px 16px 36px; display: flex; justify-content: center; }}
    .wrap {{ width: 100%; max-width: 460px; display: flex; flex-direction: column; gap: 14px; }}

    /* Top bar */
    .topbar {{ display: flex; align-items: center; justify-content: space-between; padding: 2px 4px; }}
    .brand {{ font-family: Georgia, 'Iowan Old Style', serif; font-weight: 800; font-size: 31px; letter-spacing: -0.045em; line-height: 1; color: var(--ink); }}
    .brand .dot {{ color: var(--violet); }}
    .privacy-badge {{ display: inline-flex; align-items: center; gap: 6px; padding: 6px 11px; border-radius: 999px; background: #FFFFFF; border: 1px solid var(--line); font-size: 11.5px; font-weight: 600; color: var(--muted); }}

    /* Hero Card */
    .card {{ background: var(--surface); border: 1px solid var(--line); border-radius: 26px; padding: 22px; box-shadow: 0 14px 36px rgba(28, 21, 58, 0.06); }}
    .status-row {{ display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 14px; flex-wrap: wrap; }}
    .pill {{ display: inline-flex; align-items: center; gap: 7px; padding: 6px 12px; border-radius: 999px; font-size: 12px; font-weight: 700; letter-spacing: 0.01em; background: var(--violet-soft); color: var(--violet); }}
    .pill.safe {{ background: var(--safe-soft); color: var(--safe); }}
    .pill.grace {{ background: var(--amber-soft); color: var(--amber); }}
    .pill.expired {{ background: #F1EDF4; color: var(--muted); }}
    .pdot {{ width: 8px; height: 8px; border-radius: 50%; background: currentColor; position: relative; }}
    .pill.live .pdot::after {{ content: ''; position: absolute; inset: -4px; border-radius: 50%; background: currentColor; opacity: 0.35; animation: pulse 2s ease-out infinite; }}
    @keyframes pulse {{ 0% {{ transform: scale(0.7); opacity: 0.45; }} 100% {{ transform: scale(2.1); opacity: 0; }} }}

    .refresh-btn {{ appearance: none; border: 1px solid var(--line); background: #FFFFFF; color: var(--muted); border-radius: 999px; padding: 6px 11px; font-size: 11.5px; font-weight: 600; cursor: pointer; display: inline-flex; align-items: center; gap: 5px; transition: opacity 0.15s ease; }}
    .refresh-btn:active {{ opacity: 0.65; }}

    .eyebrow {{ font-size: 12.5px; font-weight: 700; color: var(--violet); margin: 0 0 4px; }}
    .hero-eta {{ font-family: Georgia, 'Iowan Old Style', serif; font-size: 38px; line-height: 1.06; letter-spacing: -0.03em; margin: 0 0 6px; font-variant-numeric: tabular-nums; }}
    .hero-sub {{ font-size: 14.5px; color: var(--muted); line-height: 1.45; margin: 0 0 18px; }}

    /* Safe Arrival Banner Ring */
    .safe-hero {{ display: flex; align-items: center; gap: 14px; margin-bottom: 14px; }}
    .safe-ring {{ width: 52px; height: 52px; border-radius: 50%; background: var(--safe); color: #FFF; display: flex; align-items: center; justify-content: center; flex-shrink: 0; box-shadow: 0 0 0 8px var(--safe-soft); font-size: 24px; font-weight: 700; }}

    /* Route Progress Bar */
    .progress-wrap {{ margin: 4px 0 18px; }}
    .track {{ position: relative; height: 8px; border-radius: 999px; background: #EFE9F5; overflow: visible; }}
    .fill {{ height: 100%; border-radius: 999px; background: linear-gradient(90deg, #6E4EF2 0%, var(--violet) 100%); width: 0%; transition: width 0.55s ease; }}
    .fill.safe {{ background: var(--safe); }}
    .fill.grace {{ background: #D9822B; }}
    .marker-dot {{ position: absolute; top: 50%; left: 0%; width: 16px; height: 16px; border-radius: 50%; background: #FFFFFF; border: 3px solid var(--violet); transform: translate(-50%, -50%); box-shadow: 0 2px 8px rgba(71, 32, 234, 0.35); transition: left 0.55s ease; }}
    .marker-dot.safe {{ border-color: var(--safe); box-shadow: 0 2px 8px rgba(22, 114, 98, 0.3); }}
    .marker-dot.grace {{ border-color: #D9822B; box-shadow: 0 2px 8px rgba(217, 130, 43, 0.35); }}
    .track-labels {{ display: flex; justify-content: space-between; font-size: 11.5px; color: var(--muted); margin-top: 9px; gap: 8px; }}
    .track-labels span {{ max-width: 48%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }}

    /* 3-up stats */
    .stats {{ display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }}
    .stat {{ background: var(--surface-soft); border: 1px solid #EFE8F3; border-radius: 14px; padding: 11px 10px; min-width: 0; }}
    .stat-label {{ font-size: 11px; color: #7C728D; margin-bottom: 3px; }}
    .stat-val {{ font-size: 14.5px; font-weight: 700; color: var(--ink); font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }}

    /* Vehicle / Note */
    .vehicle-row {{ display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-top: 12px; padding: 10px 13px; border-radius: 13px; background: #FAF7FC; border: 1px solid #EFE7F4; font-size: 13px; }}
    .plate {{ font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-weight: 700; letter-spacing: 0.06em; padding: 3px 8px; border-radius: 7px; background: #FFFFFF; border: 1px solid #DFD5E8; color: var(--ink); font-size: 12.5px; }}
    .note-box {{ margin-top: 12px; padding: 11px 13px; border-radius: 13px; background: #FFF8EE; border: 1px solid #F1DFC2; font-size: 13.5px; color: #4A3822; line-height: 1.42; }}

    /* Map / Privacy Shield */
    .map-card {{ overflow: hidden; padding: 0; }}
    #map {{ width: 100%; height: 220px; background: #EAE4F1; }}
    .map-footer {{ display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 12px 16px; border-top: 1px solid var(--line); }}
    .map-meta strong {{ display: block; font-size: 13.5px; color: var(--ink); }}
    .map-meta span {{ font-size: 12px; color: var(--muted); }}
    .map-link {{ text-decoration: none; background: var(--violet); color: #FFFFFF; font-size: 12.5px; font-weight: 700; padding: 9px 14px; border-radius: 999px; white-space: nowrap; }}
    .privacy-card {{ display: flex; align-items: center; gap: 13px; padding: 16px 18px; }}
    .shield {{ width: 40px; height: 40px; border-radius: 14px; background: var(--violet-soft); color: var(--violet); display: flex; align-items: center; justify-content: center; flex-shrink: 0; font-size: 18px; }}
    .privacy-card strong {{ display: block; font-size: 14px; margin-bottom: 2px; }}
    .privacy-card span {{ font-size: 12.5px; color: var(--muted); line-height: 1.4; }}

    /* Timeline */
    .section-title {{ font-size: 13px; font-weight: 700; color: var(--muted); text-transform: uppercase; letter-spacing: 0.06em; margin: 0 0 12px; }}
    .timeline {{ display: flex; flex-direction: column; gap: 0; }}
    .ev {{ display: flex; gap: 12px; position: relative; padding-bottom: 14px; }}
    .ev:last-child {{ padding-bottom: 0; }}
    .ev-rail {{ display: flex; flex-direction: column; align-items: center; width: 14px; flex-shrink: 0; padding-top: 4px; }}
    .ev-dot {{ width: 9px; height: 9px; border-radius: 50%; background: var(--violet); flex-shrink: 0; }}
    .ev-dot.arrived {{ background: var(--safe); }}
    .ev-dot.overdue {{ background: #B52E1C; }}
    .ev-line {{ width: 2px; flex: 1; background: #EAE1F0; margin-top: 4px; }}
    .ev:last-child .ev-line {{ display: none; }}
    .ev-body {{ flex: 1; min-width: 0; }}
    .ev-label {{ font-size: 14px; font-weight: 600; color: var(--ink); line-height: 1.3; }}
    .ev-time {{ font-size: 12px; color: var(--muted); margin-top: 2px; font-variant-numeric: tabular-nums; }}

    /* Footer */
    .footer {{ text-align: center; font-size: 12px; color: #827892; line-height: 1.5; padding: 2px 10px; }}
    .updated-row {{ font-size: 11.5px; color: #8A809A; text-align: center; }}
    .hidden {{ display: none !important; }}
    @media (max-width: 360px) {{
      .hero-eta {{ font-size: 32px; }}
      .stats {{ grid-template-columns: 1fr 1fr; }}
    }}
  </style>
</head>
<body>
  <div class="wrap">
    <div class="topbar">
      <div class="brand">halo<span class="dot">.</span></div>
      <div class="privacy-badge">&#128274; Private &middot; Auto-expires</div>
    </div>

    <div class="card">
      <div class="status-row">
        <div id="pill" class="pill live"><span class="pdot"></span><span id="status-text">On the way</span></div>
        <button id="refresh-btn" class="refresh-btn" type="button">&#8635; Refresh</button>
      </div>

      <div id="safe-wrap" class="safe-hero hidden">
        <div class="safe-ring" aria-hidden="true">&#10003;</div>
        <div>
          <p class="eyebrow" style="color:var(--safe);margin-bottom:2px">Trip completed</p>
          <h1 id="safe-headline" class="hero-eta" style="font-size:30px;margin:0">Arrived safe.</h1>
        </div>
      </div>

      <div id="active-head">
        <p id="eyebrow" class="eyebrow"></p>
        <h1 id="headline" class="hero-eta">—</h1>
      </div>
      <p id="sub" class="hero-sub">Checking latest status…</p>

      <div id="progress-wrap" class="progress-wrap">
        <div class="track">
          <div id="fill" class="fill"></div>
          <div id="marker-dot" class="marker-dot"></div>
        </div>
        <div class="track-labels">
          <span id="lbl-origin">Start</span>
          <span id="lbl-dest">Destination</span>
        </div>
      </div>

      <div class="stats">
        <div class="stat"><div class="stat-label">Left at</div><div id="started" class="stat-val">—</div></div>
        <div class="stat"><div class="stat-label">Expected by</div><div id="eta" class="stat-val">—</div></div>
        <div class="stat"><div class="stat-label" id="third-label">Mode</div><div id="third-val" class="stat-val">—</div></div>
      </div>

      <div id="vehicle-row" class="vehicle-row hidden">
        <span style="color:var(--muted);font-weight:600">Vehicle number</span>
        <span id="plate-val" class="plate"></span>
      </div>
      <div id="note-box" class="note-box hidden"></div>
    </div>

    <div id="map-card" class="card map-card hidden">
      <div id="map"></div>
      <div class="map-footer">
        <div class="map-meta">
          <strong>Live location shared</strong>
          <span id="map-updated">Updated just now</span>
        </div>
        <a id="map-link" class="map-link" href="#" target="_blank" rel="noopener noreferrer">Open maps &#8594;</a>
      </div>
    </div>

    <div id="privacy-card" class="card privacy-card">
      <div class="shield" aria-hidden="true">&#128737;</div>
      <div>
        <strong id="privacy-title">Updates only · Location stays private</strong>
        <span id="privacy-sub">You’ll see live departure, ETA, and safe arrival updates here without tracking their GPS.</span>
      </div>
    </div>

    <div id="timeline-card" class="card hidden">
      <h2 class="section-title">Trip timeline</h2>
      <div id="timeline" class="timeline"></div>
    </div>

    <div id="updated-row" class="updated-row">Updates automatically &middot; No app required</div>
    <p id="footer" class="footer">Shared privately with Halo. This link stops working automatically when the trip ends or expires.</p>
  </div>

  <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js" crossorigin=""></script>
  <script>
    const TOKEN = "{safe_token}";
    let currentData = {initial_json};
    let lastFetchedAt = Date.now();
    let pollTimer = null;
    let mapInstance = null;
    let liveMarker = null;
    let originMarker = null;
    let destMarker = null;
    let routeLine = null;

    function fmtTime(iso) {{
      if (!iso) return '—';
      const d = new Date(iso);
      return d.toLocaleTimeString([], {{ hour: '2-digit', minute: '2-digit' }});
    }}

    function fmtAgo(ms) {{
      const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
      if (s < 5) return 'just now';
      if (s < 60) return `${{s}}s ago`;
      return `${{Math.floor(s / 60)}}m ago`;
    }}

    function esc(str) {{
      const el = document.createElement('div');
      el.textContent = str == null ? '' : String(str);
      return el.innerHTML;
    }}

    function updateMap(data) {{
      const mapCard = document.getElementById('map-card');
      const privacyCard = document.getElementById('privacy-card');
      const loc = data.location;
      if (!loc || typeof loc.latitude !== 'number' || typeof L === 'undefined') {{
        mapCard.classList.add('hidden');
        privacyCard.classList.remove('hidden');
        return;
      }}
      mapCard.classList.remove('hidden');
      privacyCard.classList.add('hidden');

      const lat = loc.latitude;
      const lng = loc.longitude;
      document.getElementById('map-link').href = `https://maps.google.com/?q=${{lat}},${{lng}}`;
      document.getElementById('map-updated').textContent = loc.recorded_at
        ? `Updated ${{fmtTime(loc.recorded_at)}}`
        : 'Live pin active';

      if (!mapInstance) {{
        mapInstance = L.map('map', {{ zoomControl: false, attributionControl: false }}).setView([lat, lng], 14);
        L.tileLayer('https://{{s}}.basemaps.cartocdn.com/light_all/{{z}}/{{x}}/{{y}}{{r}}.png', {{
          maxZoom: 19,
        }}).addTo(mapInstance);
      }}

      if (!liveMarker) {{
        liveMarker = L.circleMarker([lat, lng], {{
          radius: 9,
          color: '#FFFFFF',
          weight: 3,
          fillColor: '#4720EA',
          fillOpacity: 1,
        }}).addTo(mapInstance);
      }} else {{
        liveMarker.setLatLng([lat, lng]);
      }}

      const pts = [[lat, lng]];
      if (data.origin_coords) {{
        const o = [data.origin_coords.latitude, data.origin_coords.longitude];
        pts.push(o);
        if (!originMarker) {{
          originMarker = L.circleMarker(o, {{ radius: 6, color: '#FFFFFF', weight: 2, fillColor: '#7C728D', fillOpacity: 1 }}).addTo(mapInstance);
        }}
      }}
      if (data.destination_coords) {{
        const d = [data.destination_coords.latitude, data.destination_coords.longitude];
        pts.push(d);
        if (!destMarker) {{
          destMarker = L.circleMarker(d, {{ radius: 7, color: '#FFFFFF', weight: 2.5, fillColor: '#167262', fillOpacity: 1 }}).addTo(mapInstance);
        }}
      }}
      if (pts.length >= 2) {{
        if (!routeLine) {{
          routeLine = L.polyline(pts, {{ color: '#4720EA', weight: 3.5, opacity: 0.7, dashArray: '6 6' }}).addTo(mapInstance);
        }} else {{
          routeLine.setLatLngs(pts);
        }}
      }}
      mapInstance.fitBounds(L.latLngBounds(pts).pad(0.28), {{ maxZoom: 15 }});
    }}

    function render(data) {{
      const pill = document.getElementById('pill');
      const statusText = document.getElementById('status-text');
      const safeWrap = document.getElementById('safe-wrap');
      const safeHeadline = document.getElementById('safe-headline');
      const activeHead = document.getElementById('active-head');
      const eyebrow = document.getElementById('eyebrow');
      const headline = document.getElementById('headline');
      const sub = document.getElementById('sub');
      const fill = document.getElementById('fill');
      const markerDot = document.getElementById('marker-dot');
      const started = document.getElementById('started');
      const eta = document.getElementById('eta');
      const thirdLabel = document.getElementById('third-label');
      const thirdVal = document.getElementById('third-val');
      const vehicleRow = document.getElementById('vehicle-row');
      const noteBox = document.getElementById('note-box');
      const timelineCard = document.getElementById('timeline-card');
      const timeline = document.getElementById('timeline');
      const privacyTitle = document.getElementById('privacy-title');
      const privacySub = document.getElementById('privacy-sub');
      const footer = document.getElementById('footer');

      document.getElementById('lbl-origin').textContent = data.origin_label;
      document.getElementById('lbl-dest').textContent = data.destination_label;
      started.textContent = fmtTime(data.started_at);
      eta.textContent = fmtTime(data.expected_arrival_at);

      if (data.travel_mode_label) {{
        thirdLabel.textContent = 'Mode';
        thirdVal.textContent = data.travel_mode_label;
      }} else {{
        thirdLabel.textContent = 'Check-in';
        thirdVal.textContent = fmtTime(data.alert_at);
      }}

      if (data.vehicle_plate) {{
        vehicleRow.classList.remove('hidden');
        document.getElementById('plate-val').textContent = data.vehicle_plate;
      }} else {{
        vehicleRow.classList.add('hidden');
      }}

      if (data.note) {{
        noteBox.classList.remove('hidden');
        noteBox.textContent = `“${{data.note}}”`;
      }} else {{
        noteBox.classList.add('hidden');
      }}

      const pct = Math.max(4, Math.min(100, Math.round((data.progress || 0) * 100)));
      fill.style.width = `${{pct}}%`;
      markerDot.style.left = `${{pct}}%`;

      if (data.status === 'arrived') {{
        pill.className = 'pill safe';
        statusText.textContent = 'Arrived safe';
        safeWrap.classList.remove('hidden');
        activeHead.classList.add('hidden');
        safeHeadline.textContent = `${{data.first_name}} arrived safe.`;
        sub.textContent = `Checked in at ${{fmtTime(data.closed_at || data.expected_arrival_at)}} at ${{data.destination_label}}.`;
        fill.className = 'fill safe';
        fill.style.width = '100%';
        markerDot.className = 'marker-dot safe';
        markerDot.style.left = '100%';
        privacyTitle.textContent = 'Sharing ended automatically';
        privacySub.textContent = 'Location and live updates stopped the moment they arrived safe.';
        footer.textContent = 'This Halo tracking link is now closed.';
        document.getElementById('refresh-btn').classList.add('hidden');
        if (pollTimer) {{ clearInterval(pollTimer); pollTimer = null; }}
      }} else if (data.expired || data.status === 'cancelled' || data.status === 'expired') {{
        pill.className = 'pill expired';
        statusText.textContent = 'Link expired';
        safeWrap.classList.add('hidden');
        activeHead.classList.remove('hidden');
        eyebrow.textContent = 'Tracking closed';
        eyebrow.style.color = 'var(--muted)';
        headline.textContent = 'Link expired.';
        sub.textContent = 'For privacy, no further updates or location data are available.';
        privacyTitle.textContent = 'Location cleared';
        privacySub.textContent = 'Halo tracking links expire automatically when a trip ends.';
        document.getElementById('refresh-btn').classList.add('hidden');
        if (pollTimer) {{ clearInterval(pollTimer); pollTimer = null; }}
      }} else {{
        safeWrap.classList.add('hidden');
        activeHead.classList.remove('hidden');
        const dueMs = Date.parse(data.expected_arrival_at);
        const minsLeft = Math.max(0, Math.ceil((dueMs - Date.now()) / 60000));
        eyebrow.textContent = `${{data.origin_label}} \u2192 ${{data.destination_label}}`;
        eyebrow.style.color = 'var(--violet)';

        if (data.status === 'overdue' || Date.now() >= dueMs) {{
          pill.className = 'pill grace live';
          statusText.textContent = data.status === 'overdue' ? 'Check-in overdue' : 'Grace period';
          headline.textContent = data.status === 'overdue' ? 'Check-in overdue' : 'Arriving shortly';
          sub.textContent = data.status === 'overdue'
            ? `${{data.first_name}} hasn’t checked in yet. Expected arrival was ${{fmtTime(data.expected_arrival_at)}}.`
            : `Expected arrival just passed. Waiting for ${{data.first_name}} to check in.`;
          fill.className = 'fill grace';
          markerDot.className = 'marker-dot grace';
        }} else {{
          pill.className = 'pill live';
          statusText.textContent = 'Live';
          headline.textContent = minsLeft > 0 ? `${{minsLeft}} min left` : 'Arriving now';
          sub.textContent = `${{data.first_name}} is on the way to ${{data.destination_label}}.`;
          fill.className = 'fill';
          markerDot.className = 'marker-dot';
        }}
      }}

      updateMap(data);

      const events = Array.isArray(data.events) ? data.events : [];
      if (events.length) {{
        timelineCard.classList.remove('hidden');
        timeline.innerHTML = events.map(ev => {{
          const dotCls = ev.kind === 'arrived' ? 'ev-dot arrived' : ev.kind === 'overdue' ? 'ev-dot overdue' : 'ev-dot';
          return `<div class="ev"><div class="ev-rail"><span class="${{dotCls}}"></span><span class="ev-line"></span></div><div class="ev-body"><div class="ev-label">${{esc(ev.label)}}</div><div class="ev-time">${{fmtTime(ev.at)}}</div></div></div>`;
        }}).join('');
      }} else {{
        timelineCard.classList.add('hidden');
      }}
    }}

    async function poll() {{
      const btn = document.getElementById('refresh-btn');
      btn.textContent = 'Updating…';
      try {{
        const res = await fetch(`/api/v1/share/${{TOKEN}}/`, {{ cache: 'no-store' }});
        if (!res.ok) return;
        currentData = await res.json();
        lastFetchedAt = Date.now();
        render(currentData);
      }} catch (_e) {{
      }} finally {{
        btn.innerHTML = '&#8635; Refresh';
      }}
    }}

    document.getElementById('refresh-btn').addEventListener('click', poll);
    render(currentData);

    if (!currentData.expired && currentData.status !== 'arrived' && currentData.status !== 'cancelled') {{
      pollTimer = setInterval(poll, 15000);
      setInterval(() => {{
        document.getElementById('updated-row').textContent = `Updated ${{fmtAgo(lastFetchedAt)}} · Auto-refreshes every 15s`;
      }}, 5000);
    }} else {{
      document.getElementById('updated-row').textContent = 'Trip ended · No app required';
    }}
  </script>
</body>
</html>"""
    return _apply_privacy_headers(HttpResponse(page))
