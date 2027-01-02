import base64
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

from accounts.avatars import resolve_avatar_svg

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


def _event_label(event: JourneyEvent, origin_label: str, destination_label: str, is_checkin: bool) -> str | None:
    if event.kind == JourneyEvent.Kind.DEPARTED:
        return "Started check-in" if is_checkin else f"Left {origin_label}"
    if event.kind == JourneyEvent.Kind.ETA_UPDATED:
        return "Updated check-in time" if is_checkin else "Updated arrival time"
    if event.kind == JourneyEvent.Kind.OVERDUE:
        return "Check-in overdue"
    if event.kind == JourneyEvent.Kind.ARRIVED:
        return "Checked in safe" if is_checkin else f"Arrived safe at {destination_label}"
    if event.kind == JourneyEvent.Kind.CANCELLED:
        return "Check-in ended" if is_checkin else "Trip ended"
    return None


def _avatar_data_url(user) -> str:
    svg = resolve_avatar_svg(getattr(user, "avatar", ""), getattr(user, "first_name", ""))
    if not svg:
        return ""
    encoded = base64.b64encode(svg.encode("utf-8")).decode("ascii")
    return f"data:image/svg+xml;base64,{encoded}"


def _serialize_public_status(link: JourneyShareLink, now) -> dict:
    journey = link.journey
    expired = _is_link_expired(link, now)
    trip = journey.saved_trip
    snapshot = journey.trip_snapshot or {}
    is_checkin = bool(journey.is_checkin)
    raw_origin = (trip.origin_label if trip else None) or snapshot.get("origin_label") or ""
    raw_dest = (trip.destination_label if trip else None) or snapshot.get("destination_label") or ""
    origin_label = raw_origin.strip() or ("Check-in" if is_checkin else "Start")
    destination_label = raw_dest.strip() or ("Safety check-in" if is_checkin else "Destination")
    first_name = (journey.sender.first_name or "Someone").strip() or "Someone"

    is_revoked_or_timed_out = (
        link.revoked_at is not None
        or (link.expires_at <= now and journey.status not in (Journey.Status.ARRIVED, Journey.Status.CANCELLED))
    )
    public_status = "expired" if is_revoked_or_timed_out else journey.status

    total_ms = max(1.0, (journey.expected_arrival_at - journey.started_at).total_seconds() * 1000.0)
    elapsed_ms = (now - journey.started_at).total_seconds() * 1000.0
    progress = 1.0 if journey.status == Journey.Status.ARRIVED else max(0.0, min(1.0, elapsed_ms / total_ms))

    # Safe public timeline (never leaks actor emails, phone numbers, or recipient lists).
    events = []
    if not is_revoked_or_timed_out:
        for ev in journey.events.order_by("recorded_at")[:15]:
            label = _event_label(ev, origin_label, destination_label, is_checkin)
            if not label:
                continue
            events.append({
                "kind": ev.kind,
                "label": label,
                "at": ev.recorded_at.isoformat(),
                "new_eta": (ev.data or {}).get("expected_arrival_at") if ev.kind == JourneyEvent.Kind.ETA_UPDATED else None,
            })

    mode_key = journey.travel_mode or (trip.default_mode if trip else "") or ""
    payload = {
        "first_name": first_name,
        "initial": first_name[:1].upper() if first_name else "H",
        "status": public_status,
        "is_checkin": is_checkin,
        "origin_label": origin_label,
        "destination_label": destination_label,
        "travel_mode": mode_key,
        "travel_mode_label": _MODE_LABELS.get(mode_key, ""),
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
                captured = journey.live_point.get("captured_at") or journey.live_point.get("recorded_at")
                payload["location"] = {
                    "latitude": float(lat),
                    "longitude": float(lng),
                    "captured_at": captured,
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


_CLOSED_HTML = """<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover" />
  <meta name="robots" content="noindex,nofollow" />
  <meta name="theme-color" content="#FFF9F7" />
  <title>halo. — Link closed</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=Playfair+Display:wght@700;800&display=swap" rel="stylesheet" />
  <style>
    :root{--paper:#FFF9F7;--ink:#301333;--muted:#705D73;--line:#E7DCE8;--violet:#4720EA}
    *{box-sizing:border-box}
    html,body{margin:0;padding:0;background:var(--paper);color:var(--ink);font-family:'DM Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;-webkit-font-smoothing:antialiased}
    body{min-height:100svh;display:flex;flex-direction:column;justify-content:space-between;max-width:520px;margin:0 auto;padding:24px 22px 32px}
    header{padding-bottom:16px;border-bottom:1px solid var(--line)}
    .brand{font-family:'Playfair Display',Georgia,serif;font-weight:800;font-size:27px;letter-spacing:-0.045em;line-height:1;color:var(--ink)}
    .brand span{color:var(--violet)}
    main{padding:56px 0}
    .kicker{font-size:11px;font-weight:700;letter-spacing:0.11em;text-transform:uppercase;color:var(--muted);margin:0 0 12px}
    h1{font-family:'Playfair Display',Georgia,serif;font-weight:700;font-size:clamp(34px,9vw,46px);line-height:1.05;letter-spacing:-0.03em;margin:0 0 14px;text-wrap:balance}
    p{color:var(--muted);font-size:15.5px;line-height:1.6;margin:0;max-width:38ch}
    footer{border-top:1px solid var(--line);padding-top:16px;font-size:12.5px;color:var(--muted);display:flex;justify-content:space-between;gap:12px}
  </style>
</head>
<body>
  <header><span class="brand">halo<span>.</span></span></header>
  <main>
    <p class="kicker">Closed</p>
    <h1>This link has closed.</h1>
    <p>Halo tracking links stop working automatically once a trip ends, is revoked, or expires.</p>
  </main>
  <footer><span>No location data stored</span><span>halo.</span></footer>
</body>
</html>"""


_SHARE_PAGE_TEMPLATE = """<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover" />
  <meta name="robots" content="noindex,nofollow" />
  <meta name="theme-color" content="#FFF9F7" />
  <meta property="og:site_name" content="halo." />
  <meta property="og:title" content="__OG_TITLE__" />
  <meta property="og:description" content="__OG_DESC__" />
  <meta property="og:type" content="website" />
  <title>__PAGE_TITLE__</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=Playfair+Display:wght@700;800&display=swap" rel="stylesheet" />
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" crossorigin="" />
  <style>
    :root {
      --paper: #FFF9F7;
      --ink: #301333;
      --ink-mid: #4E3452;
      --muted: #705D73;
      --line: #E7DCE8;
      --violet: #4720EA;
      --lilac: #EEE6FA;
      --safe: #167262;
      --amber: #8C4E0B;
      --red: #972B33;
    }

    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      min-height: 100svh;
      background: var(--paper);
      color: var(--ink);
      font-family: 'DM Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      -webkit-font-smoothing: antialiased;
      text-rendering: optimizeLegibility;
    }

    .page {
      width: 100%;
      max-width: 520px;
      min-height: 100svh;
      margin: 0 auto;
      padding: max(20px, env(safe-area-inset-top)) 22px max(28px, env(safe-area-inset-bottom));
      display: flex;
      flex-direction: column;
    }
    @media (min-width: 880px) {
      .page { padding: 30px 28px 40px; }
      .page.has-map { max-width: 1020px; }
    }

    /* ── Minimal masthead ── */
    .masthead {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 16px;
      padding-bottom: 16px;
      border-bottom: 1px solid var(--line);
    }
    .wordmark {
      font-family: 'Playfair Display', Georgia, serif;
      font-weight: 800;
      font-size: 27px;
      letter-spacing: -0.048em;
      line-height: 1;
      color: var(--ink);
    }
    .wordmark span { color: var(--violet); }
    .mast-actions {
      display: flex;
      align-items: center;
      gap: 18px;
    }
    .text-action {
      appearance: none;
      border: 0;
      background: none;
      padding: 6px 0;
      font-family: inherit;
      font-size: 13px;
      font-weight: 600;
      color: var(--muted);
      cursor: pointer;
      transition: color 0.15s ease;
    }
    .text-action:hover { color: var(--ink); }
    .text-action.done { color: var(--safe); }
    .text-action:focus-visible {
      outline: 2px solid var(--violet);
      outline-offset: 4px;
      border-radius: 3px;
    }
    .text-action.spinning { color: var(--violet); }

    /* ── Grid ── */
    .grid {
      flex: 1;
      display: grid;
      grid-template-columns: 1fr;
      gap: 0;
      align-content: start;
    }
    @media (min-width: 880px) {
      .page.has-map .grid {
        grid-template-columns: minmax(0, 430px) minmax(0, 1fr);
        column-gap: 52px;
        align-items: start;
      }
      .page.has-map .map-col {
        position: sticky;
        top: 30px;
        padding-top: 32px;
      }
    }
    .primary-col { min-width: 0; }
    .map-col { min-width: 0; }

    /* ── Sender lead with real Halo portrait ── */
    .lead {
      display: flex;
      align-items: center;
      gap: 15px;
      padding: 28px 0 26px;
    }
    .avatar-frame {
      width: 58px;
      height: 58px;
      border-radius: 50%;
      overflow: hidden;
      flex-shrink: 0;
      background: var(--lilac);
      border: 1px solid var(--line);
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .avatar-frame img {
      width: 100%;
      height: 100%;
      display: block;
      object-fit: cover;
    }
    .avatar-initial {
      font-family: 'Playfair Display', Georgia, serif;
      font-size: 24px;
      font-weight: 700;
      color: var(--ink);
    }
    .lead-copy { min-width: 0; }
    .status-line {
      margin: 0 0 3px;
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      color: var(--violet);
    }
    .status-line.safe { color: var(--safe); }
    .status-line.grace { color: var(--amber); }
    .status-line.overdue { color: var(--red); }
    .status-line.closed { color: var(--muted); }
    .sender-name {
      margin: 0;
      font-size: 17px;
      font-weight: 700;
      color: var(--ink);
      line-height: 1.25;
    }
    .sender-meta {
      margin: 2px 0 0;
      font-size: 13.5px;
      color: var(--muted);
    }

    /* ── Hero typography (pure print hierarchy, zero boxes) ── */
    .hero {
      padding: 0 0 30px;
    }
    .hero-kicker {
      margin: 0 0 8px;
      font-size: 12px;
      font-weight: 600;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: var(--muted);
    }
    .clock-block {
      display: flex;
      align-items: baseline;
      flex-wrap: wrap;
      gap: 6px 16px;
    }
    .hero-clock {
      margin: 0;
      font-family: 'Playfair Display', Georgia, serif;
      font-weight: 700;
      font-size: clamp(58px, 16.5vw, 76px);
      line-height: 0.94;
      letter-spacing: -0.04em;
      color: var(--ink);
      font-variant-numeric: tabular-nums;
    }
    .hero-remaining {
      font-size: 15px;
      font-weight: 600;
      color: var(--violet);
      font-variant-numeric: tabular-nums;
    }
    .hero-remaining.grace { color: var(--amber); }
    .hero-headline {
      margin: 0;
      font-family: 'Playfair Display', Georgia, serif;
      font-weight: 700;
      font-size: clamp(34px, 9.5vw, 46px);
      line-height: 1.06;
      letter-spacing: -0.032em;
      color: var(--ink);
      text-wrap: balance;
    }
    .hero-sub {
      margin: 12px 0 0;
      font-size: 15.5px;
      line-height: 1.5;
      color: var(--muted);
      max-width: 40ch;
    }
    .hero-sub strong { color: var(--ink); font-weight: 600; }

    .safe-mark {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      color: var(--safe);
      font-size: 13px;
      font-weight: 700;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      margin-bottom: 12px;
    }

    /* ── Hairline route rail directly on ivory paper ── */
    .route-section {
      padding: 24px 0 22px;
      border-top: 1px solid var(--line);
      border-bottom: 1px solid var(--line);
    }
    .rail {
      position: relative;
      height: 14px;
      display: flex;
      align-items: center;
      margin-bottom: 16px;
    }
    .rail-line {
      position: relative;
      width: 100%;
      height: 2px;
      background: var(--line);
    }
    .rail-fill {
      position: absolute;
      left: 0;
      top: 0;
      height: 100%;
      width: 0%;
      background: var(--violet);
      transition: width 0.6s ease;
    }
    .rail-fill.safe { background: var(--safe); }
    .rail-fill.grace { background: var(--amber); }
    .rail-fill.overdue { background: var(--red); }
    .rail-origin {
      position: absolute;
      left: 0;
      top: 50%;
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: var(--ink);
      transform: translateY(-50%);
    }
    .rail-marker {
      position: absolute;
      left: 0%;
      top: 50%;
      width: 11px;
      height: 11px;
      border-radius: 50%;
      background: var(--violet);
      border: 2px solid var(--paper);
      transform: translate(-50%, -50%);
      transition: left 0.6s ease;
    }
    .rail-marker.safe { background: var(--safe); }
    .rail-marker.grace { background: var(--amber); }
    .rail-marker.overdue { background: var(--red); }
    .rail-dest {
      position: absolute;
      right: 0;
      top: 50%;
      width: 9px;
      height: 9px;
      border-radius: 50%;
      background: var(--paper);
      border: 2px solid var(--safe);
      transform: translateY(-50%);
    }
    .rail-dest.arrived { background: var(--safe); }

    .endpoints {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 20px;
    }
    .ep-right { text-align: right; }
    .ep-label {
      display: block;
      font-size: 10.5px;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--muted);
      margin-bottom: 4px;
    }
    .ep-place {
      display: block;
      font-size: 15.5px;
      font-weight: 700;
      color: var(--ink);
      line-height: 1.25;
      overflow-wrap: anywhere;
    }
    .ep-time {
      display: block;
      margin-top: 3px;
      font-size: 13px;
      color: var(--muted);
      font-variant-numeric: tabular-nums;
    }
    .checkin-meta {
      display: flex;
      justify-content: space-between;
      font-size: 13px;
      color: var(--muted);
      font-variant-numeric: tabular-nums;
    }

    .summary-line {
      margin: 18px 0 0;
      padding-top: 14px;
      border-top: 1px solid #F0E8F1;
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      gap: 6px 16px;
      font-size: 13px;
      color: var(--muted);
      font-variant-numeric: tabular-nums;
    }
    .summary-line strong { color: var(--ink); font-weight: 600; }
    .summary-line .loc-on { color: var(--violet); font-weight: 600; }

    /* ── Contextual left-ruled notes (no boxy cards) ── */
    .callout {
      margin: 22px 0 0;
      padding: 2px 0 2px 15px;
      border-left: 2px solid var(--violet);
    }
    .callout.eta { border-left-color: var(--amber); }
    .callout.overdue { border-left-color: var(--red); }
    .callout-kicker {
      display: block;
      font-size: 10.5px;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--muted);
      margin-bottom: 4px;
    }
    .callout.eta .callout-kicker { color: var(--amber); }
    .callout.overdue .callout-kicker { color: var(--red); }
    .callout p {
      margin: 0;
      font-size: 14.5px;
      line-height: 1.5;
      color: var(--ink);
    }

    .detail-row {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 16px;
      padding: 16px 0;
      border-bottom: 1px solid var(--line);
      font-size: 14px;
    }
    .detail-key { color: var(--muted); font-weight: 500; }
    .plate-val {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 14px;
      font-weight: 700;
      letter-spacing: 0.09em;
      color: var(--ink);
    }

    /* ── Map (single crisp hairline frame, zero shadow) ── */
    .map-wrap {
      margin: 24px 0 6px;
    }
    @media (min-width: 880px) {
      .map-wrap { margin: 0; }
    }
    .map-frame {
      position: relative;
      width: 100%;
      height: 280px;
      border: 1px solid var(--line);
      border-radius: 10px;
      overflow: hidden;
      background: #F3EDF5;
    }
    @media (min-width: 880px) {
      .map-frame { height: 460px; }
    }
    #map { width: 100%; height: 100%; }
    .map-overlay {
      position: absolute;
      inset: 0;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      text-align: center;
      padding: 20px;
      background: rgba(255, 249, 247, 0.92);
      gap: 4px;
      z-index: 450;
    }
    .map-overlay.partial {
      inset: auto 10px 10px 10px;
      background: rgba(255, 249, 247, 0.96);
      border: 1px solid var(--line);
      border-radius: 6px;
      padding: 9px 12px;
      align-items: flex-start;
      text-align: left;
    }
    .map-overlay strong { font-size: 13.5px; color: var(--ink); }
    .map-overlay span { font-size: 12.5px; color: var(--muted); }
    .recenter-link {
      position: absolute;
      right: 10px;
      bottom: 10px;
      z-index: 500;
      appearance: none;
      border: 1px solid var(--line);
      background: var(--paper);
      color: var(--ink);
      border-radius: 6px;
      padding: 6px 10px;
      font-family: inherit;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }
    .map-caption {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 14px;
      padding: 12px 0 0;
      font-size: 13px;
      color: var(--muted);
    }
    .map-caption strong { color: var(--ink); font-weight: 600; }
    .map-caption .stale { color: var(--amber); font-weight: 600; }
    .map-link {
      color: var(--violet);
      font-weight: 600;
      text-decoration: underline;
      text-underline-offset: 3px;
      white-space: nowrap;
      flex-shrink: 0;
    }

    /* ── Timeline (open editorial ledger) ── */
    .timeline-section {
      padding: 28px 0 12px;
    }
    .section-kicker {
      margin: 0 0 16px;
      font-size: 10.5px;
      font-weight: 700;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      color: var(--muted);
    }
    .timeline { display: flex; flex-direction: column; }
    .ev {
      display: grid;
      grid-template-columns: 16px minmax(0, 1fr) auto;
      gap: 12px;
      align-items: start;
      padding-bottom: 18px;
      position: relative;
    }
    .ev:last-child { padding-bottom: 0; }
    .ev-rail { display: flex; justify-content: center; padding-top: 6px; }
    .ev-dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: var(--violet);
      flex-shrink: 0;
    }
    .ev-dot.arrived { background: var(--safe); }
    .ev-dot.overdue { background: var(--red); }
    .ev-dot.eta { background: var(--amber); }
    .ev-dot.next {
      width: 8px;
      height: 8px;
      margin-top: -1px;
      background: var(--paper);
      border: 2px solid var(--violet);
    }
    .ev-dot.upcoming {
      width: 6px;
      height: 6px;
      background: var(--paper);
      border: 1.5px solid #CBBFD0;
    }
    .ev-stem {
      position: absolute;
      left: 7.5px;
      top: 15px;
      bottom: -3px;
      width: 1px;
      background: var(--line);
    }
    .ev.is-upcoming .ev-stem {
      background: repeating-linear-gradient(180deg, #DCCFE0 0 3px, transparent 3px 6px);
    }
    .ev:last-child .ev-stem { display: none; }
    .ev-label { font-size: 14.5px; font-weight: 500; color: var(--ink); line-height: 1.35; }
    .ev.is-upcoming .ev-label { color: var(--muted); font-weight: 400; }
    .ev.is-next .ev-label { color: var(--ink); font-weight: 600; }
    .ev-sub { display: block; font-size: 12.5px; color: var(--muted); margin-top: 2px; }
    .ev-time {
      font-size: 13px;
      font-weight: 500;
      color: var(--muted);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
      padding-top: 1px;
    }
    .ev.is-next .ev-time { color: var(--violet); font-weight: 600; }

    /* ── Footer ── */
    .footer {
      margin-top: auto;
      padding-top: 32px;
      border-top: 1px solid var(--line);
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      gap: 6px 18px;
      font-size: 12.5px;
      color: var(--muted);
    }
    .offline-note { color: var(--amber); font-weight: 600; }
    .hidden { display: none !important; }

    /* ── Leaflet minimal pin ── */
    .leaflet-tile-pane { filter: saturate(0.65) contrast(0.95) brightness(1.02); }
    .live-pin {
      width: 34px;
      height: 34px;
      border-radius: 50%;
      overflow: hidden;
      border: 2.5px solid var(--violet);
      background: var(--lilac);
      display: flex;
      align-items: center;
      justify-content: center;
      font-family: 'Playfair Display', Georgia, serif;
      font-weight: 700;
      font-size: 14px;
      color: var(--ink);
    }
    .live-pin.stale { border-color: var(--amber); }
    .live-pin img { width: 100%; height: 100%; object-fit: cover; display: block; }
    .halo-tip {
      background: var(--ink);
      border: none;
      border-radius: 4px;
      color: #FFFFFF;
      font-family: 'DM Sans', sans-serif;
      font-size: 11px;
      font-weight: 600;
      padding: 3px 7px;
      box-shadow: none;
    }
    .halo-tip::before { display: none; }
  </style>
</head>
<body>
  <div id="page" class="page">
    <header class="masthead">
      <span class="wordmark">halo<span>.</span></span>
      <div class="mast-actions">
        <button id="copy-btn" class="text-action" type="button">Copy link</button>
        <button id="refresh-btn" class="text-action" type="button">Refresh</button>
      </div>
    </header>

    <main class="grid">
      <div class="primary-col">
        <div id="lead" class="lead">
          <div id="avatar-frame" class="avatar-frame"></div>
          <div class="lead-copy">
            <p id="status-line" class="status-line">On the way</p>
            <p id="sender-name" class="sender-name">—</p>
            <p id="sender-meta" class="sender-meta"></p>
          </div>
        </div>

        <section class="hero">
          <div id="safe-mark" class="safe-mark hidden">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12 4 4L19 6"/></svg>
            <span>Confirmed safe</span>
          </div>
          <p id="hero-kicker" class="hero-kicker">Expected arrival</p>
          <div id="clock-block" class="clock-block">
            <h1 id="hero-clock" class="hero-clock">—</h1>
            <span id="hero-remaining" class="hero-remaining"></span>
          </div>
          <h1 id="hero-headline" class="hero-headline hidden">—</h1>
          <p id="hero-sub" class="hero-sub"></p>
        </section>

        <section id="route-section" class="route-section">
          <div class="rail">
            <div class="rail-line">
              <div id="rail-fill" class="rail-fill"></div>
            </div>
            <span class="rail-origin" aria-hidden="true"></span>
            <span id="rail-marker" class="rail-marker" aria-hidden="true"></span>
            <span id="rail-dest" class="rail-dest" aria-hidden="true"></span>
          </div>

          <div id="endpoints" class="endpoints">
            <div>
              <span class="ep-label">From</span>
              <span id="lbl-origin" class="ep-place">Start</span>
              <span id="time-origin" class="ep-time">—</span>
            </div>
            <div class="ep-right">
              <span class="ep-label">To</span>
              <span id="lbl-dest" class="ep-place">Destination</span>
              <span id="time-dest" class="ep-time">—</span>
            </div>
          </div>

          <div id="checkin-meta" class="checkin-meta hidden">
            <span id="checkin-start">Started —</span>
            <span id="checkin-due">Due —</span>
          </div>

          <div id="summary-line" class="summary-line">
            <span id="sum-deadline">Deadline —</span>
            <span id="sum-duration"></span>
            <span id="sum-location">Location private</span>
          </div>
        </section>

        <div id="vehicle-row" class="detail-row hidden">
          <span class="detail-key">Vehicle</span>
          <span id="plate-val" class="plate-val"></span>
        </div>

        <blockquote id="note-box" class="callout hidden">
          <span id="note-kicker" class="callout-kicker">Note</span>
          <p id="note-text"></p>
        </blockquote>

        <div id="eta-callout" class="callout eta hidden">
          <span id="eta-callout-kicker" class="callout-kicker">Time updated</span>
          <p id="eta-callout-text"></p>
        </div>

        <div id="overdue-callout" class="callout overdue hidden">
          <span class="callout-kicker">Check-in missed</span>
          <p id="overdue-text"></p>
        </div>

        <section id="timeline-section" class="timeline-section hidden">
          <h2 class="section-kicker">Timeline</h2>
          <div id="timeline" class="timeline"></div>
        </section>
      </div>

      <aside id="map-col" class="map-col hidden">
        <div class="map-wrap">
          <div class="map-frame">
            <div id="map"></div>
            <div id="map-overlay" class="map-overlay hidden">
              <strong id="overlay-title">Waiting for GPS</strong>
              <span id="overlay-sub">Live position appears once a reading arrives.</span>
            </div>
            <button id="recenter-btn" class="recenter-link hidden" type="button">Recenter</button>
          </div>
          <div class="map-caption">
            <span id="map-status">Waiting for update…</span>
            <a id="map-link" class="map-link hidden" href="#" target="_blank" rel="noopener noreferrer">Open in Maps</a>
          </div>
        </div>
      </aside>
    </main>

    <footer class="footer">
      <span id="footer-left">Auto-updates every 15s</span>
      <span id="footer-right">Closes automatically when the trip ends</span>
    </footer>
  </div>

  <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js" crossorigin=""></script>
  <script>
    const TOKEN = __TOKEN_JSON__;
    const AVATAR_URL = __AVATAR_JSON__;
    let currentData = __INITIAL_JSON__;
    let lastFetchedAt = Date.now();
    let pollFailed = false;
    let pollTimer = null;
    let clockTimer = null;
    let mapInstance = null;
    let liveMarker = null;
    let originMarker = null;
    let destMarker = null;
    let travelledLine = null;
    let remainingLine = null;
    let userMovedMap = false;
    let isProgrammaticMove = false;
    let lastBoundsPts = [];
    let forceClosed = false;
    let lastMapMeta = null;

    const STALE_GPS_MS = 180000;

    function fmtTime(iso) {
      if (!iso) return '—';
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return '—';
      return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    }

    function fmtAgo(ms) {
      const secs = Math.max(0, Math.round((Date.now() - ms) / 1000));
      if (secs < 5) return 'just now';
      if (secs < 60) return `${secs}s ago`;
      const mins = Math.floor(secs / 60);
      if (mins < 60) return `${mins}m ago`;
      return `${Math.floor(mins / 60)}h ago`;
    }

    function fmtCountdown(msLeft) {
      const totalSec = Math.max(0, Math.floor(msLeft / 1000));
      if (totalSec <= 0) return 'Arriving now';
      const mins = Math.floor(totalSec / 60);
      const secs = totalSec % 60;
      if (mins >= 60) return `${Math.floor(mins / 60)}h ${mins % 60}m left`;
      if (mins === 0) return `${secs}s left`;
      return `${mins} min ${String(secs).padStart(2, '0')}s left`;
    }

    function fmtDuration(startMs, endMs) {
      const mins = Math.max(1, Math.round((endMs - startMs) / 60000));
      if (mins < 60) return `${mins} min trip`;
      const hrs = Math.floor(mins / 60);
      const rem = mins % 60;
      return rem ? `${hrs}h ${rem}m trip` : `${hrs}h trip`;
    }

    function fmtDistance(lat1, lon1, lat2, lon2) {
      const R = 6371000;
      const toRad = x => (x * Math.PI) / 180;
      const dLat = toRad(lat2 - lat1);
      const dLon = toRad(lon2 - lon1);
      const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
      const meters = 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
      if (meters < 1000) return `~${Math.max(50, Math.round(meters / 10) * 10)} m`;
      return `~${(meters / 1000).toFixed(1)} km`;
    }

    function esc(str) {
      const el = document.createElement('div');
      el.textContent = str == null ? '' : String(str);
      return el.innerHTML;
    }

    function renderAvatar(el, initial, name) {
      if (AVATAR_URL) {
        el.innerHTML = `<img src="${AVATAR_URL}" alt="${esc(name)}" />`;
      } else {
        el.innerHTML = `<span class="avatar-initial">${esc(initial || 'H')}</span>`;
      }
    }

    function clearMap() {
      if (mapInstance) { mapInstance.remove(); mapInstance = null; }
      liveMarker = null;
      originMarker = null;
      destMarker = null;
      travelledLine = null;
      remainingLine = null;
      lastBoundsPts = [];
      userMovedMap = false;
      document.getElementById('recenter-btn').classList.add('hidden');
    }

    function fitMapToBounds() {
      if (!mapInstance || lastBoundsPts.length === 0) return;
      isProgrammaticMove = true;
      mapInstance.invalidateSize();
      if (lastBoundsPts.length === 1) {
        mapInstance.setView(lastBoundsPts[0], 15, { animate: false });
      } else {
        mapInstance.fitBounds(L.latLngBounds(lastBoundsPts).pad(0.28), { maxZoom: 15, animate: false });
      }
      userMovedMap = false;
      document.getElementById('recenter-btn').classList.add('hidden');
      setTimeout(() => { isProgrammaticMove = false; }, 120);
    }

    function ensureMap(center) {
      if (mapInstance || typeof L === 'undefined') return mapInstance;
      mapInstance = L.map('map', { zoomControl: false, attributionControl: false }).setView(center, 14);
      L.tileLayer('https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png', { maxZoom: 19 }).addTo(mapInstance);
      mapInstance.on('dragstart zoomstart', () => {
        if (isProgrammaticMove) return;
        userMovedMap = true;
        document.getElementById('recenter-btn').classList.remove('hidden');
      });
      return mapInstance;
    }

    function updateMap(data, isClosed) {
      const pageEl = document.getElementById('page');
      const mapCol = document.getElementById('map-col');
      const overlay = document.getElementById('map-overlay');
      const overlayTitle = document.getElementById('overlay-title');
      const overlaySub = document.getElementById('overlay-sub');
      const mapStatus = document.getElementById('map-status');
      const mapLink = document.getElementById('map-link');

      if (isClosed || !data.include_location) {
        clearMap();
        mapCol.classList.add('hidden');
        pageEl.classList.remove('has-map');
        return null;
      }

      pageEl.classList.add('has-map');
      mapCol.classList.remove('hidden');

      const loc = data.location;
      const hasLive = Boolean(loc && typeof loc.latitude === 'number' && typeof loc.longitude === 'number');
      const oCoords = data.origin_coords;
      const dCoords = data.destination_coords;
      const hasAnyRoute = Boolean(oCoords || dCoords);

      if (!hasLive) {
        mapLink.classList.add('hidden');
        mapStatus.textContent = 'Waiting for first GPS reading';
        overlayTitle.textContent = `Waiting for ${data.first_name}’s location`;
        overlaySub.textContent = hasAnyRoute
          ? 'Pin appears once a reading arrives.'
          : 'Live location is enabled for this link.';

        if (hasAnyRoute && typeof L !== 'undefined') {
          const pts = [];
          if (oCoords) pts.push([oCoords.latitude, oCoords.longitude]);
          if (dCoords) pts.push([dCoords.latitude, dCoords.longitude]);
          ensureMap(pts[0]);
          if (oCoords && !originMarker) {
            originMarker = L.circleMarker([oCoords.latitude, oCoords.longitude], {
              radius: 5.5, color: '#FFF9F7', weight: 2, fillColor: '#301333', fillOpacity: 1,
            }).bindTooltip(data.origin_label, { className: 'halo-tip', direction: 'top', offset: [0, -6] }).addTo(mapInstance);
          }
          if (dCoords && !destMarker) {
            destMarker = L.circleMarker([dCoords.latitude, dCoords.longitude], {
              radius: 6.5, color: '#FFF9F7', weight: 2, fillColor: '#167262', fillOpacity: 1,
            }).bindTooltip(data.destination_label, { className: 'halo-tip', direction: 'top', offset: [0, -6] }).addTo(mapInstance);
          }
          if (pts.length === 2 && !remainingLine) {
            remainingLine = L.polyline(pts, { color: '#705D73', weight: 2, opacity: 0.55, dashArray: '5 7' }).addTo(mapInstance);
          }
          lastBoundsPts = pts;
          overlay.className = 'map-overlay partial';
          if (!userMovedMap) setTimeout(fitMapToBounds, 30);
        } else {
          overlay.className = 'map-overlay';
        }
        return null;
      }

      const lat = loc.latitude;
      const lng = loc.longitude;
      const capturedMs = loc.captured_at ? Date.parse(loc.captured_at) : NaN;
      const isStale = Number.isFinite(capturedMs) && (Date.now() - capturedMs > STALE_GPS_MS);
      const distLabel = dCoords ? fmtDistance(lat, lng, dCoords.latitude, dCoords.longitude) : null;

      overlay.classList.add('hidden');
      mapLink.classList.remove('hidden');
      mapLink.href = `https://maps.google.com/?q=${lat},${lng}`;
      const timeStr = Number.isFinite(capturedMs) ? `Updated ${fmtTime(loc.captured_at)} (${fmtAgo(capturedMs)})` : 'Location active';
      mapStatus.innerHTML = isStale
        ? `<span class="stale">Signal delayed</span> · ${esc(timeStr)}`
        : distLabel
          ? `<strong>${esc(distLabel)} left</strong> · ${esc(timeStr)}`
          : esc(timeStr);

      if (typeof L !== 'undefined') {
        ensureMap([lat, lng]);
        const pinInner = AVATAR_URL
          ? `<img src="${AVATAR_URL}" alt="" />`
          : esc(data.initial || 'H');
        const pinHtml = `<div class="live-pin${isStale ? ' stale' : ''}">${pinInner}</div>`;
        if (!liveMarker) {
          liveMarker = L.marker([lat, lng], {
            icon: L.divIcon({ className: '', html: pinHtml, iconSize: [34, 34], iconAnchor: [17, 17] }),
            zIndexOffset: 600,
          }).addTo(mapInstance);
        } else {
          liveMarker.setLatLng([lat, lng]);
          liveMarker.setIcon(L.divIcon({ className: '', html: pinHtml, iconSize: [34, 34], iconAnchor: [17, 17] }));
        }

        const pts = [[lat, lng]];
        if (oCoords) {
          const o = [oCoords.latitude, oCoords.longitude];
          pts.push(o);
          if (!originMarker) {
            originMarker = L.circleMarker(o, {
              radius: 5.5, color: '#FFF9F7', weight: 2, fillColor: '#301333', fillOpacity: 1,
            }).bindTooltip(data.origin_label, { className: 'halo-tip', direction: 'top', offset: [0, -6] }).addTo(mapInstance);
          }
          if (!travelledLine) {
            travelledLine = L.polyline([o, [lat, lng]], { color: '#4720EA', weight: 3, opacity: 0.85 }).addTo(mapInstance);
          } else {
            travelledLine.setLatLngs([o, [lat, lng]]);
          }
        }
        if (dCoords) {
          const d = [dCoords.latitude, dCoords.longitude];
          pts.push(d);
          if (!destMarker) {
            destMarker = L.circleMarker(d, {
              radius: 6.5, color: '#FFF9F7', weight: 2, fillColor: '#167262', fillOpacity: 1,
            }).bindTooltip(data.destination_label, { className: 'halo-tip', direction: 'top', offset: [0, -6] }).addTo(mapInstance);
          }
          if (!remainingLine) {
            remainingLine = L.polyline([[lat, lng], d], { color: '#167262', weight: 2, opacity: 0.65, dashArray: '5 7' }).addTo(mapInstance);
          } else {
            remainingLine.setLatLngs([[lat, lng], d]);
          }
        }
        lastBoundsPts = pts;
        if (!userMovedMap) setTimeout(fitMapToBounds, 30);
      }
      return { isStale, distLabel };
    }

    function updateTicks() {
      const data = currentData;
      const isClosed = forceClosed || data.expired || data.status === 'cancelled' || data.status === 'expired';
      const isArrived = !isClosed && data.status === 'arrived';
      const footerLeft = document.getElementById('footer-left');

      if (isClosed || isArrived) {
        footerLeft.className = '';
        footerLeft.textContent = isArrived ? 'Trip completed' : 'Link closed';
        return;
      }
      if (pollFailed) {
        footerLeft.className = 'offline-note';
        footerLeft.textContent = `Offline · last update ${fmtAgo(lastFetchedAt)}`;
      } else {
        footerLeft.className = '';
        footerLeft.textContent = `Updated ${fmtAgo(lastFetchedAt)} · Auto-updates every 15s`;
      }

      const startMs = Date.parse(data.started_at);
      const dueMs = Date.parse(data.expected_arrival_at);
      const now = Date.now();
      if (data.status !== 'overdue' && now < dueMs) {
        document.getElementById('hero-remaining').textContent = fmtCountdown(dueMs - now);
        const pct = Math.max(0, Math.min(100, ((now - startMs) / Math.max(1, dueMs - startMs)) * 100));
        document.getElementById('rail-fill').style.width = `${pct}%`;
        document.getElementById('rail-marker').style.left = `${pct}%`;
      }
      if (lastMapMeta && data.location && data.location.captured_at) {
        const capMs = Date.parse(data.location.captured_at);
        if (Number.isFinite(capMs)) {
          const timeStr = `Updated ${fmtTime(data.location.captured_at)} (${fmtAgo(capMs)})`;
          document.getElementById('map-status').innerHTML = lastMapMeta.isStale
            ? `<span class="stale">Signal delayed</span> · ${esc(timeStr)}`
            : lastMapMeta.distLabel
              ? `<strong>${esc(lastMapMeta.distLabel)} left</strong> · ${esc(timeStr)}`
              : esc(timeStr);
        }
      }
    }

    function stopTimers() {
      if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
      if (clockTimer) { clearInterval(clockTimer); clockTimer = null; }
    }

    function render(data) {
      const isClosed = forceClosed || data.expired || data.status === 'cancelled' || data.status === 'expired';
      const isArrived = !isClosed && data.status === 'arrived';
      const isCheckin = Boolean(data.is_checkin);
      const startMs = Date.parse(data.started_at);
      const dueMs = Date.parse(data.expected_arrival_at);
      const alertMs = Date.parse(data.alert_at);
      const now = Date.now();

      const statusLine = document.getElementById('status-line');
      const senderName = document.getElementById('sender-name');
      const senderMeta = document.getElementById('sender-meta');
      const lead = document.getElementById('lead');
      const safeMark = document.getElementById('safe-mark');
      const heroKicker = document.getElementById('hero-kicker');
      const clockBlock = document.getElementById('clock-block');
      const heroClock = document.getElementById('hero-clock');
      const heroRemaining = document.getElementById('hero-remaining');
      const heroHeadline = document.getElementById('hero-headline');
      const heroSub = document.getElementById('hero-sub');
      const routeSection = document.getElementById('route-section');
      const railFill = document.getElementById('rail-fill');
      const railMarker = document.getElementById('rail-marker');
      const railDest = document.getElementById('rail-dest');
      const endpoints = document.getElementById('endpoints');
      const checkinMeta = document.getElementById('checkin-meta');
      const sumDeadline = document.getElementById('sum-deadline');
      const sumDuration = document.getElementById('sum-duration');
      const sumLocation = document.getElementById('sum-location');
      const vehicleRow = document.getElementById('vehicle-row');
      const noteBox = document.getElementById('note-box');
      const etaCallout = document.getElementById('eta-callout');
      const overdueCallout = document.getElementById('overdue-callout');
      const timelineSection = document.getElementById('timeline-section');
      const timeline = document.getElementById('timeline');
      const copyBtn = document.getElementById('copy-btn');
      const refreshBtn = document.getElementById('refresh-btn');
      const footerRight = document.getElementById('footer-right');

      renderAvatar(document.getElementById('avatar-frame'), data.initial, data.first_name);
      senderName.textContent = data.first_name;
      senderMeta.textContent = isCheckin
        ? 'Shared a safety check-in'
        : data.include_location && !isClosed && !isArrived
          ? 'Sharing live location'
          : 'Sharing trip updates';

      lastMapMeta = updateMap(data, isClosed || isArrived);

      const etaClock = fmtTime(data.expected_arrival_at);
      const startClock = fmtTime(data.started_at);
      const alertClock = fmtTime(data.alert_at);
      const events = Array.isArray(data.events) ? data.events : [];
      const latestEtaEvent = [...events].reverse().find(ev => ev.kind === 'eta_updated');

      const pct = isArrived ? 100 : Math.max(0, Math.min(100, ((now - startMs) / Math.max(1, dueMs - startMs)) * 100));
      railFill.style.width = `${pct}%`;
      railMarker.style.left = `${pct}%`;
      railDest.className = isArrived ? 'rail-dest arrived' : 'rail-dest';

      document.getElementById('lbl-origin').textContent = data.origin_label;
      document.getElementById('lbl-dest').textContent = data.destination_label;
      document.getElementById('time-origin').textContent = `Left ${startClock}`;
      document.getElementById('time-dest').textContent = isArrived
        ? `Arrived ${fmtTime(data.closed_at || data.expected_arrival_at)}`
        : `Expected ${etaClock}`;
      document.getElementById('checkin-start').textContent = `Started ${startClock}`;
      document.getElementById('checkin-due').textContent = `Due ${etaClock}`;

      endpoints.classList.toggle('hidden', isCheckin);
      checkinMeta.classList.toggle('hidden', !isCheckin);
      sumDeadline.innerHTML = `Deadline <strong>${esc(alertClock)}</strong>`;
      sumDuration.textContent = isCheckin ? '' : fmtDuration(startMs, dueMs);
      if (data.include_location && !isClosed && !isArrived) {
        sumLocation.className = 'loc-on';
        sumLocation.textContent = lastMapMeta && lastMapMeta.isStale ? 'GPS delayed' : 'Live GPS on';
      } else {
        sumLocation.className = '';
        sumLocation.textContent = 'Location private';
      }

      const modeSuffix = !isCheckin && data.travel_mode_label ? ` · ${data.travel_mode_label}` : '';

      if (isArrived) {
        document.title = `${data.first_name} arrived safe — halo.`;
        lead.classList.remove('hidden');
        statusLine.className = 'status-line safe';
        statusLine.textContent = `Safe${modeSuffix}`;
        safeMark.classList.remove('hidden');
        heroKicker.classList.add('hidden');
        clockBlock.classList.add('hidden');
        heroHeadline.classList.remove('hidden');
        heroHeadline.textContent = `${data.first_name} ${isCheckin ? 'checked in safe.' : 'arrived safe.'}`;
        heroSub.innerHTML = isCheckin
          ? `Confirmed at <strong>${fmtTime(data.closed_at || data.expected_arrival_at)}</strong>.`
          : `Confirmed at <strong>${fmtTime(data.closed_at || data.expected_arrival_at)}</strong> at ${esc(data.destination_label)}.`;
        railFill.className = 'rail-fill safe';
        railMarker.className = 'rail-marker safe';
        routeSection.classList.remove('hidden');
        etaCallout.classList.add('hidden');
        overdueCallout.classList.add('hidden');
        copyBtn.classList.add('hidden');
        refreshBtn.classList.add('hidden');
        footerRight.textContent = 'This link is now closed';
        stopTimers();
      } else if (isClosed) {
        document.title = 'halo. — Link closed';
        lead.classList.add('hidden');
        safeMark.classList.add('hidden');
        heroKicker.classList.remove('hidden');
        heroKicker.textContent = 'Closed';
        clockBlock.classList.add('hidden');
        heroHeadline.classList.remove('hidden');
        heroHeadline.textContent = 'This link has closed.';
        heroSub.textContent = 'Halo tracking links stop working automatically once a trip ends, is revoked, or expires.';
        routeSection.classList.add('hidden');
        vehicleRow.classList.add('hidden');
        noteBox.classList.add('hidden');
        etaCallout.classList.add('hidden');
        overdueCallout.classList.add('hidden');
        timelineSection.classList.add('hidden');
        copyBtn.classList.add('hidden');
        refreshBtn.classList.add('hidden');
        footerRight.textContent = 'No location data stored';
        stopTimers();
        updateTicks();
        return;
      } else {
        lead.classList.remove('hidden');
        safeMark.classList.add('hidden');
        heroKicker.classList.remove('hidden');
        routeSection.classList.remove('hidden');
        copyBtn.classList.remove('hidden');
        refreshBtn.classList.remove('hidden');
        footerRight.textContent = 'Closes automatically when the trip ends';

        if (data.status === 'overdue' || now >= alertMs) {
          document.title = `Overdue — ${data.first_name} · halo.`;
          statusLine.className = 'status-line overdue';
          statusLine.textContent = `Overdue${modeSuffix}`;
          heroKicker.textContent = 'Check-in missed';
          clockBlock.classList.add('hidden');
          heroHeadline.classList.remove('hidden');
          heroHeadline.textContent = 'Check-in overdue.';
          heroSub.innerHTML = `Expected at <strong>${etaClock}</strong>. Deadline passed <strong>${alertClock}</strong>.`;
          railFill.className = 'rail-fill overdue';
          railMarker.className = 'rail-marker overdue';
          overdueCallout.classList.remove('hidden');
          document.getElementById('overdue-text').textContent = `Try reaching ${data.first_name} directly by phone or message to confirm they’re okay.`;
        } else if (now >= dueMs) {
          document.title = `Due now — ${data.first_name} · halo.`;
          statusLine.className = 'status-line grace';
          statusLine.textContent = `Grace period${modeSuffix}`;
          heroKicker.textContent = isCheckin ? 'Check-in due' : `Arriving at ${data.destination_label}`;
          clockBlock.classList.remove('hidden');
          heroHeadline.classList.add('hidden');
          heroClock.textContent = etaClock;
          heroRemaining.className = 'hero-remaining grace';
          heroRemaining.textContent = 'Due now';
          heroSub.innerHTML = `Waiting for <strong>${esc(data.first_name)}</strong> to confirm safe by <strong>${alertClock}</strong>.`;
          railFill.className = 'rail-fill grace';
          railMarker.className = 'rail-marker grace';
          overdueCallout.classList.add('hidden');
        } else {
          document.title = isCheckin
            ? `${data.first_name}’s check-in · halo.`
            : `${data.first_name} to ${data.destination_label} · halo.`;
          statusLine.className = 'status-line';
          statusLine.textContent = isCheckin ? 'Active check-in' : `On the way${modeSuffix}`;
          heroKicker.textContent = isCheckin ? 'Check-in due' : `Expected at ${data.destination_label}`;
          clockBlock.classList.remove('hidden');
          heroHeadline.classList.add('hidden');
          heroClock.textContent = etaClock;
          heroRemaining.className = 'hero-remaining';
          heroRemaining.textContent = fmtCountdown(dueMs - now);
          heroSub.innerHTML = lastMapMeta && lastMapMeta.distLabel
            ? `About <strong>${esc(lastMapMeta.distLabel)}</strong> away from ${esc(data.destination_label)}.`
            : isCheckin
              ? `${esc(data.first_name)} will confirm they’re safe by ${etaClock}.`
              : `From ${esc(data.origin_label)} to ${esc(data.destination_label)}.`;
          railFill.className = 'rail-fill';
          railMarker.className = 'rail-marker';
          overdueCallout.classList.add('hidden');
        }

        if (latestEtaEvent && latestEtaEvent.new_eta) {
          etaCallout.classList.remove('hidden');
          document.getElementById('eta-callout-kicker').textContent = `Time updated at ${fmtTime(latestEtaEvent.at)}`;
          document.getElementById('eta-callout-text').textContent = `${data.first_name} moved the expected time to ${fmtTime(latestEtaEvent.new_eta)}.`;
        } else {
          etaCallout.classList.add('hidden');
        }
      }

      if (data.vehicle_plate) {
        vehicleRow.classList.remove('hidden');
        document.getElementById('plate-val').textContent = data.vehicle_plate;
      } else {
        vehicleRow.classList.add('hidden');
      }

      if (data.note) {
        noteBox.classList.remove('hidden');
        document.getElementById('note-kicker').textContent = isCheckin ? 'Note' : `From ${data.first_name}`;
        document.getElementById('note-text').textContent = data.note;
      } else {
        noteBox.classList.add('hidden');
      }

      const items = events.map(ev => ({
        label: ev.label,
        sub: ev.kind === 'eta_updated' && ev.new_eta ? `New time: ${fmtTime(ev.new_eta)}` : '',
        time: fmtTime(ev.at),
        dotCls: ev.kind === 'arrived' ? 'arrived' : ev.kind === 'overdue' ? 'overdue' : ev.kind === 'eta_updated' ? 'eta' : '',
        stateCls: '',
      }));

      if (!isClosed && !isArrived && data.status !== 'overdue' && now < alertMs) {
        items.push({
          label: isCheckin ? 'Check-in expected' : `Expected at ${data.destination_label}`,
          sub: now >= dueMs ? 'Waiting for safe confirmation' : '',
          time: etaClock,
          dotCls: 'next',
          stateCls: 'is-next is-upcoming',
        });
        items.push({
          label: 'Check-in deadline',
          sub: 'Circle alerted if missed',
          time: alertClock,
          dotCls: 'upcoming',
          stateCls: 'is-upcoming',
        });
      }

      if (items.length) {
        timelineSection.classList.remove('hidden');
        timeline.innerHTML = items.map(item =>
          `<div class="ev ${item.stateCls}">` +
            `<div class="ev-rail"><span class="ev-dot ${item.dotCls}"></span></div>` +
            `<span class="ev-stem" aria-hidden="true"></span>` +
            `<div><div class="ev-label">${esc(item.label)}</div>${item.sub ? `<span class="ev-sub">${esc(item.sub)}</span>` : ''}</div>` +
            `<div class="ev-time">${esc(item.time)}</div>` +
          `</div>`
        ).join('');
      } else {
        timelineSection.classList.add('hidden');
      }

      updateTicks();
    }

    async function poll() {
      const btn = document.getElementById('refresh-btn');
      btn.classList.add('spinning');
      try {
        const res = await fetch(`/api/v1/share/${encodeURIComponent(TOKEN)}/`, { cache: 'no-store' });
        if (res.status === 404 || res.status === 410) {
          forceClosed = true;
          pollFailed = false;
          render({ ...currentData, expired: true, status: 'expired', location: null, include_location: false });
          return;
        }
        if (!res.ok) {
          pollFailed = true;
          updateTicks();
          return;
        }
        currentData = await res.json();
        lastFetchedAt = Date.now();
        pollFailed = false;
        render(currentData);
      } catch (_e) {
        pollFailed = true;
        updateTicks();
      } finally {
        btn.classList.remove('spinning');
      }
    }

    document.getElementById('refresh-btn').addEventListener('click', poll);
    document.getElementById('recenter-btn').addEventListener('click', fitMapToBounds);
    document.getElementById('copy-btn').addEventListener('click', async () => {
      const btn = document.getElementById('copy-btn');
      try {
        await navigator.clipboard.writeText(window.location.href);
        btn.classList.add('done');
        btn.textContent = 'Copied';
        setTimeout(() => {
          btn.classList.remove('done');
          btn.textContent = 'Copy link';
        }, 1600);
      } catch (_e) {}
    });

    render(currentData);

    if (!currentData.expired && currentData.status !== 'arrived' && currentData.status !== 'cancelled') {
      pollTimer = setInterval(poll, 15000);
      clockTimer = setInterval(updateTicks, 1000);
    }
  </script>
</body>
</html>"""


def public_share_page(_request, token: str):
    link = (
        JourneyShareLink.objects.select_related("journey", "journey__sender", "journey__saved_trip")
        .filter(token=token)
        .first()
    )
    if not link:
        return _apply_privacy_headers(HttpResponse(_CLOSED_HTML, status=404))

    initial = _serialize_public_status(link, timezone.now())
    avatar_url = _avatar_data_url(link.journey.sender)
    from config.analytics import capture
    capture(
        "share_link_viewed",
        link.journey.sender_id,
        {
            "viewer": "web_public",
            "include_location": bool(link.include_location),
            "is_expired": bool(initial.get("expired")),
            "status": str(initial.get("status") or ""),
        },
    )
    initial_json = json.dumps(initial).replace("</", "<\\/")
    token_json = json.dumps(token).replace("</", "<\\/")
    avatar_json = json.dumps(avatar_url).replace("</", "<\\/")
    first_name = html.escape(initial["first_name"])
    dest = html.escape(initial["destination_label"])
    if initial["is_checkin"]:
        og_title = f"halo. · {first_name}'s safety check-in"
        og_desc = "Live check-in status on Halo. Closes automatically once they confirm safe."
    else:
        og_title = f"halo. · {first_name}'s trip to {dest}"
        og_desc = html.escape(
            f"Live trip status from {initial['origin_label']} to {initial['destination_label']}. Closes automatically on arrival."
        )

    page = (
        _SHARE_PAGE_TEMPLATE
        .replace("__OG_TITLE__", og_title)
        .replace("__OG_DESC__", og_desc)
        .replace("__PAGE_TITLE__", og_title)
        .replace("__TOKEN_JSON__", token_json)
        .replace("__AVATAR_JSON__", avatar_json)
        .replace("__INITIAL_JSON__", initial_json)
    )
    return _apply_privacy_headers(HttpResponse(page))
