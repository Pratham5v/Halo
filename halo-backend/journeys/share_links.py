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

from . import services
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

        include_location = False if journey.is_checkin else bool(request.data.get("include_location", False))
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
                if not include_location and not journey.live_recipients and journey.live_session:
                    services.clear_location(journey)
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
        if revoked and not journey.live_recipients and journey.live_session:
            services.clear_location(journey)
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
  <meta name="theme-color" content="#EEE5FA" />
  <title>halo. — Link closed</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=Playfair+Display:wght@700;800&display=swap" rel="stylesheet" />
  <style>
    :root{--paper:#FFF9F7;--card:#FFFCFA;--ink:#301333;--muted:#705D73;--line:#E7DCE8;--violet:#4720EA}
    *{box-sizing:border-box}
    html,body{margin:0;padding:0;min-height:100svh;background:linear-gradient(180deg,#EEE5FA 0%,#F7F2FB 36%,var(--paper) 75%);color:var(--ink);font-family:'DM Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;-webkit-font-smoothing:antialiased}
    body{display:flex;flex-direction:column;justify-content:space-between;max-width:480px;margin:0 auto;padding:24px 20px 32px}
    .brand{font-family:'Playfair Display',Georgia,serif;font-weight:800;font-size:30px;letter-spacing:-0.048em;line-height:1;color:var(--ink)}
    .brand span{color:var(--violet)}
    .card{background:var(--card);border:1px solid var(--line);border-radius:26px;padding:38px 26px;text-align:center;box-shadow:0 16px 38px -22px rgba(48,19,51,0.16)}
    .seal{width:64px;height:64px;border-radius:50%;margin:0 auto 20px;background:#F3EDF8;border:1px solid var(--line);display:flex;align-items:center;justify-content:center;color:var(--muted)}
    h1{font-family:'Playfair Display',Georgia,serif;font-weight:700;font-size:32px;line-height:1.08;letter-spacing:-0.03em;margin:0 0 10px}
    p{color:var(--muted);font-size:15px;line-height:1.58;margin:0 auto;max-width:32ch}
    footer{text-align:center;font-size:12.5px;color:var(--muted)}
  </style>
</head>
<body>
  <header class="brand">halo<span>.</span></header>
  <main class="card">
    <div class="seal" aria-hidden="true">
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3m-4 4v3"/></svg>
    </div>
    <h1>This link has closed.</h1>
    <p>Halo tracking links stop working automatically once a trip ends, is revoked, or expires.</p>
  </main>
  <footer>No location data is stored on this page.</footer>
</body>
</html>"""


_SHARE_PAGE_TEMPLATE = """<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover" />
  <meta name="robots" content="noindex,nofollow" />
  <meta id="theme-meta" name="theme-color" content="#EEE5FA" />
  <meta property="og:site_name" content="halo." />
  <meta property="og:title" content="__OG_TITLE__" />
  <meta property="og:description" content="__OG_DESC__" />
  <meta property="og:type" content="website" />
  <title>__PAGE_TITLE__</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=Playfair+Display:wght@700;800&display=swap" rel="stylesheet" />
  <link rel="stylesheet" href="https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.css" crossorigin="" />
  <style>
    :root {
      --paper: #FFF9F7;
      --card: #FFFCFA;
      --ink: #301333;
      --ink-soft: #59445E;
      --muted: #705D73;
      --line: #E7DCE8;
      --line-soft: #F0E7F1;
      --violet: #4720EA;
      --lilac: #EEE6FA;
      --safe: #167262;
      --safe-soft: #ECF7F1;
      --safe-border: #CAE4D6;
      --amber: #8C4E0B;
      --amber-soft: #FDF3E4;
      --amber-border: #EED5B0;
      --red: #972B33;
      --red-soft: #FBECEF;
      --red-border: #ECC5CB;
    }

    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      min-height: 100svh;
      color: var(--ink);
      font-family: 'DM Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      -webkit-font-smoothing: antialiased;
      text-rendering: optimizeLegibility;
      background: var(--paper);
    }

    /* Classic Halo atmospheric light wash matching Daybook / SOS Ready / You're safe */
    .stage {
      min-height: 100svh;
      background: linear-gradient(180deg, #EEE4FA 0%, #F7F1FC 260px, var(--paper) 540px);
      transition: background 0.35s ease;
    }
    .stage.state-safe {
      background: linear-gradient(180deg, #D8EFE2 0%, #ECF7F1 260px, var(--paper) 540px);
    }
    .stage.state-grace {
      background: linear-gradient(180deg, #F8E6CA 0%, #FDF4E6 260px, var(--paper) 540px);
    }
    .stage.state-overdue {
      background: linear-gradient(180deg, #F5D9D5 0%, #FCECEB 260px, var(--paper) 540px);
    }
    .stage.state-closed {
      background: linear-gradient(180deg, #EFE9F3 0%, #F8F4F9 260px, var(--paper) 520px);
    }

    .wrap {
      width: 100%;
      max-width: 490px;
      margin: 0 auto;
      padding: max(18px, env(safe-area-inset-top)) 18px max(34px, env(safe-area-inset-bottom));
      display: flex;
      flex-direction: column;
      gap: 16px;
    }
    @media (min-width: 880px) {
      .wrap { padding: 28px 28px 48px; max-width: 520px; }
      .stage.has-map .wrap { max-width: 1020px; }
    }

    /* ── Clean Halo Header (matches Daybook) ── */
    .header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 14px;
      padding: 2px 2px 4px;
    }
    .brand-group {
      display: flex;
      align-items: baseline;
      gap: 11px;
      min-width: 0;
    }
    .brand {
      font-family: 'Playfair Display', Georgia, serif;
      font-weight: 800;
      font-size: 32px;
      letter-spacing: -0.05em;
      line-height: 1;
      color: var(--ink);
    }
    .brand span { color: var(--violet); }
    .stage.state-safe .brand span { color: var(--safe); }
    .stage.state-overdue .brand span { color: var(--red); }
    .brand-rule {
      width: 1px;
      height: 16px;
      background: rgba(48, 19, 51, 0.16);
      align-self: center;
    }
    .brand-sub {
      font-size: 13.5px;
      font-weight: 600;
      color: var(--ink-soft);
      white-space: nowrap;
    }
    .header-avatar {
      width: 42px;
      height: 42px;
      border-radius: 50%;
      overflow: hidden;
      flex-shrink: 0;
      background: var(--card);
      border: 2px solid #FFFFFF;
      box-shadow: 0 3px 12px rgba(48, 19, 51, 0.12);
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .header-avatar img { width: 100%; height: 100%; display: block; object-fit: cover; }
    .avatar-monogram {
      font-family: 'Playfair Display', Georgia, serif;
      font-weight: 700;
      font-size: 18px;
      color: var(--ink);
    }

    /* ── Responsive Layout ── */
    .layout {
      display: grid;
      grid-template-columns: 1fr;
      gap: 15px;
      align-items: start;
    }
    .main-col { display: contents; }
    .side-col { display: flex; flex-direction: column; gap: 15px; min-width: 0; order: 2; }
    .main-col > .intro { order: 1; }
    .main-col > .journey-card { order: 3; }
    .main-col > .alert-card,
    .main-col > .info-card,
    .main-col > .note-card { order: 4; }
    .main-col > .timeline-card { order: 5; }
    .main-col > .actions-row { order: 6; }
    .main-col > .join-card { order: 7; }
    .main-col > .footer { order: 8; }
    @media (min-width: 880px) {
      .main-col { display: flex; flex-direction: column; gap: 15px; min-width: 0; }
      .side-col { order: unset; }
      .main-col > * { order: unset; }
      .stage.has-map .layout {
        grid-template-columns: minmax(0, 440px) minmax(0, 1fr);
        column-gap: 28px;
      }
      .stage.has-map .side-col {
        position: sticky;
        top: 26px;
      }
    }

    /* ── Editorial Headline ── */
    .intro {
      padding: 6px 2px 2px;
    }
    .status-eyebrow {
      margin: 0 0 6px;
      font-size: 11.5px;
      font-weight: 700;
      letter-spacing: 0.09em;
      text-transform: uppercase;
      color: var(--violet);
    }
    .stage.state-safe .status-eyebrow { color: var(--safe); }
    .stage.state-grace .status-eyebrow { color: var(--amber); }
    .stage.state-overdue .status-eyebrow { color: var(--red); }
    .stage.state-closed .status-eyebrow { color: var(--muted); }
    .headline {
      margin: 0;
      font-family: 'Playfair Display', Georgia, serif;
      font-weight: 700;
      font-size: clamp(32px, 8.8vw, 42px);
      line-height: 1.08;
      letter-spacing: -0.032em;
      color: var(--ink);
      text-wrap: balance;
    }
    .headline-sub {
      margin: 7px 0 0;
      font-size: 15px;
      line-height: 1.48;
      color: var(--ink-soft);
    }
    .headline-sub strong { color: var(--ink); font-weight: 700; }

    /* ── Signature Halo Journey Card (Visual Anchor!) ── */
    .journey-card {
      background: var(--card);
      border: 1px solid #E5D9EC;
      border-radius: 26px;
      overflow: hidden;
      box-shadow: 0 18px 42px -24px rgba(48, 19, 51, 0.2), 0 4px 14px rgba(48, 19, 51, 0.04);
    }
    .stage.state-safe .journey-card { border-color: var(--safe-border); }
    .stage.state-overdue .journey-card { border-color: var(--red-border); }
    .stage.state-grace .journey-card { border-color: var(--amber-border); }

    /* Visual canvas at top of the card: real Leaflet map OR Halo's illustrated route canvas OR Check-in dial OR Safe crest */
    .visual-stage {
      position: relative;
      width: 100%;
      height: 228px;
      background: #F0EAF7;
      border-bottom: 1px solid var(--line-soft);
      overflow: hidden;
    }
    .visual-stage.is-live-map { height: 290px; }
    @media (min-width: 880px) {
      .visual-stage.is-live-map { height: 420px; }
    }
    .visual-stage.is-compact { height: 210px; }

    /* Illustrated Halo city map SVG (pure brand visual when live GPS is private) */
    .illustrated-map {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      display: block;
    }
    .map-caption-float {
      position: absolute;
      left: 14px;
      bottom: 12px;
      font-size: 11.5px;
      font-weight: 600;
      color: #5C4966;
      background: rgba(255, 252, 250, 0.9);
      padding: 4px 9px;
      border-radius: 6px;
      border: 1px solid rgba(231, 220, 232, 0.85);
      display: inline-flex;
      align-items: center;
      gap: 5px;
    }
    /* Real illustrated avatar glides inside the SVG itself so it stays locked to the road curve at every viewport size */

    /* Real Leaflet map inside the card */
    #map { width: 100%; height: 100%; }
    .map-wait-bar {
      position: absolute;
      left: 12px;
      right: 12px;
      bottom: 12px;
      z-index: 450;
      background: rgba(255, 252, 250, 0.96);
      border: 1px solid var(--line);
      border-radius: 12px;
      padding: 10px 13px;
      font-size: 12.5px;
      color: var(--ink);
    }
    .map-wait-bar strong { display: block; font-size: 13px; }
    .map-wait-bar span { color: var(--muted); }
    .map-wait-full {
      position: absolute;
      inset: 0;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      text-align: center;
      padding: 20px;
      background: #F4EEF9;
      gap: 4px;
      z-index: 450;
    }
    .map-wait-full strong { font-size: 14px; color: var(--ink); }
    .map-wait-full span { font-size: 12.5px; color: var(--muted); max-width: 28ch; }
    .recenter-btn {
      position: absolute;
      right: 12px;
      bottom: 12px;
      z-index: 500;
      appearance: none;
      border: 1px solid var(--line);
      background: rgba(255, 252, 250, 0.96);
      color: var(--ink);
      border-radius: 8px;
      padding: 6px 11px;
      font-family: inherit;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
      box-shadow: 0 4px 12px rgba(48, 19, 51, 0.12);
    }

    /* Check-in visual stage (Portrait inside SVG countdown ring!) */
    .checkin-visual {
      width: 100%;
      height: 100%;
      display: flex;
      align-items: center;
      justify-content: center;
      background: linear-gradient(180deg, #F3ECFC 0%, #FAF7FD 100%);
    }
    .stage.state-grace .checkin-visual { background: linear-gradient(180deg, #FBEBD3 0%, #FFF9F0 100%); }
    .stage.state-overdue .checkin-visual { background: linear-gradient(180deg, #F9E0E2 0%, #FFF6F7 100%); }
    .dial-wrap {
      position: relative;
      width: 158px;
      height: 158px;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .dial-avatar {
      width: 96px;
      height: 96px;
      border-radius: 50%;
      overflow: hidden;
      background: var(--card);
      border: 4px solid #FFFFFF;
      box-shadow: 0 8px 22px rgba(48, 19, 51, 0.12);
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .dial-avatar img { width: 100%; height: 100%; display: block; object-fit: cover; }

    /* Safe arrived visual stage (matches Halo's You're safe screen!) */
    .safe-visual {
      width: 100%;
      height: 100%;
      display: flex;
      align-items: center;
      justify-content: center;
      background: linear-gradient(180deg, #D9F0E3 0%, #EEF8F2 100%);
      position: relative;
    }
    .safe-medallion {
      position: relative;
      width: 146px;
      height: 146px;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .safe-avatar-overlay {
      position: absolute;
      right: 4px;
      bottom: 6px;
      width: 44px;
      height: 44px;
      border-radius: 50%;
      overflow: hidden;
      border: 3px solid #FFFFFF;
      background: var(--safe-soft);
      box-shadow: 0 4px 12px rgba(22, 114, 98, 0.22);
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .safe-avatar-overlay img { width: 100%; height: 100%; display: block; object-fit: cover; }

    /* Card Content Body (below the visual stage) */
    .card-body {
      padding: 20px 20px 18px;
      display: flex;
      flex-direction: column;
      gap: 16px;
    }
    .eta-row {
      display: flex;
      align-items: flex-end;
      justify-content: space-between;
      gap: 14px;
    }
    .eta-label {
      display: block;
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--muted);
      margin-bottom: 3px;
    }
    .eta-clock {
      margin: 0;
      font-family: 'Playfair Display', Georgia, serif;
      font-weight: 700;
      font-size: clamp(42px, 11.5vw, 52px);
      line-height: 0.96;
      letter-spacing: -0.038em;
      color: var(--ink);
      font-variant-numeric: tabular-nums;
    }
    .eta-right { text-align: right; padding-bottom: 4px; }
    .eta-countdown {
      display: block;
      font-size: 16px;
      font-weight: 700;
      color: var(--violet);
      font-variant-numeric: tabular-nums;
    }
    .stage.state-grace .eta-countdown { color: var(--amber); }
    .stage.state-overdue .eta-countdown { color: var(--red); }
    .stage.state-safe .eta-countdown { color: var(--safe); }
    .eta-sub-stat {
      display: block;
      font-size: 12.5px;
      color: var(--muted);
      margin-top: 2px;
      font-variant-numeric: tabular-nums;
    }

    /* Clean inline route strip */
    .route-pair {
      padding-top: 15px;
      border-top: 1px solid var(--line-soft);
      display: grid;
      grid-template-columns: 1fr auto 1fr;
      align-items: center;
      gap: 12px;
    }
    .rp-cell { min-width: 0; }
    .rp-cell.right { text-align: right; }
    .rp-k {
      display: block;
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--muted);
      margin-bottom: 2px;
    }
    .rp-name {
      display: block;
      font-size: 15px;
      font-weight: 700;
      color: var(--ink);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .rp-time {
      display: block;
      font-size: 12.5px;
      color: var(--muted);
      font-variant-numeric: tabular-nums;
      margin-top: 2px;
    }
    .rp-arrow {
      color: #B9A7C3;
      display: flex;
      align-items: center;
      justify-content: center;
    }

    /* Three-column clean hairline footer inside card */
    .card-meta {
      padding-top: 14px;
      border-top: 1px solid var(--line-soft);
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 10px;
    }
    .cm-item { min-width: 0; }
    .cm-k {
      display: block;
      font-size: 10.5px;
      font-weight: 600;
      color: var(--muted);
      margin-bottom: 2px;
    }
    .cm-v {
      display: block;
      font-size: 13.5px;
      font-weight: 700;
      color: var(--ink);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .cm-v.violet { color: var(--violet); }
    .cm-v.safe { color: var(--safe); }

    /* Live map footer strip */
    .map-card-foot {
      padding: 13px 18px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      background: var(--card);
    }
    .map-foot-meta strong { display: block; font-size: 13.5px; color: var(--ink); }
    .map-foot-meta span { font-size: 12px; color: var(--muted); }
    .map-foot-meta .stale { color: var(--amber); font-weight: 700; }
    .maps-btn {
      text-decoration: none;
      background: var(--lilac);
      color: var(--violet);
      font-size: 13px;
      font-weight: 700;
      padding: 8px 14px;
      border-radius: 10px;
      white-space: nowrap;
      flex-shrink: 0;
    }

    /* Callouts & info cards (matching Halo's crisp cream card anatomy) */
    .alert-card {
      border-radius: 18px;
      padding: 14px 16px;
      border: 1px solid var(--line);
      background: var(--card);
      display: flex;
      align-items: flex-start;
      gap: 12px;
    }
    .alert-card.eta { background: var(--amber-soft); border-color: var(--amber-border); }
    .alert-card.overdue { background: var(--red-soft); border-color: var(--red-border); }
    .alert-ico { flex-shrink: 0; margin-top: 2px; }
    .alert-title { display: block; font-size: 13.5px; font-weight: 700; color: var(--ink); margin-bottom: 2px; }
    .alert-card.eta .alert-title { color: var(--amber); }
    .alert-card.overdue .alert-title { color: var(--red); }
    .alert-text { display: block; font-size: 13px; line-height: 1.48; color: var(--ink-soft); }

    .info-card {
      background: var(--card);
      border: 1px solid var(--line);
      border-radius: 20px;
      padding: 14px 17px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    .info-left { display: flex; align-items: center; gap: 11px; min-width: 0; }
    .info-ico {
      width: 36px;
      height: 36px;
      border-radius: 11px;
      background: var(--lilac);
      color: var(--violet);
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .info-left strong { display: block; font-size: 13.5px; color: var(--ink); }
    .info-left span { display: block; font-size: 12px; color: var(--muted); }
    .plate-text {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 13.5px;
      font-weight: 700;
      letter-spacing: 0.08em;
      color: var(--ink);
      background: #FAF6FC;
      border: 1px solid #D9CCE0;
      border-radius: 7px;
      padding: 5px 10px;
      flex-shrink: 0;
    }

    .note-card {
      margin: 0;
      background: var(--card);
      border: 1px solid var(--line);
      border-radius: 20px;
      padding: 15px 18px;
    }
    .note-kicker {
      display: block;
      font-size: 10.5px;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--muted);
      margin-bottom: 5px;
    }
    .note-card p { margin: 0; font-size: 15px; line-height: 1.5; color: var(--ink); }

    /* Journey Timeline Card */
    .timeline-card {
      background: var(--card);
      border: 1px solid var(--line);
      border-radius: 22px;
      padding: 18px 18px 16px;
    }
    .section-kicker {
      margin: 0 0 14px;
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.09em;
      text-transform: uppercase;
      color: var(--muted);
    }
    .timeline { display: flex; flex-direction: column; }
    .ev {
      display: grid;
      grid-template-columns: 18px minmax(0, 1fr) auto;
      gap: 10px;
      align-items: start;
      padding-bottom: 16px;
      position: relative;
    }
    .ev:last-child { padding-bottom: 0; }
    .ev-rail { display: flex; justify-content: center; padding-top: 5px; }
    .ev-dot {
      width: 9px;
      height: 9px;
      border-radius: 50%;
      background: var(--violet);
      flex-shrink: 0;
    }
    .ev-dot.arrived { background: var(--safe); }
    .ev-dot.overdue { background: var(--red); }
    .ev-dot.eta { background: var(--amber); }
    .ev-dot.next {
      width: 10px;
      height: 10px;
      background: var(--card);
      border: 2.5px solid var(--violet);
    }
    .ev-dot.upcoming {
      width: 8px;
      height: 8px;
      background: var(--card);
      border: 1.5px solid #CBBFD0;
    }
    .ev-stem {
      position: absolute;
      left: 8.5px;
      top: 17px;
      bottom: -2px;
      width: 1px;
      background: var(--line);
    }
    .ev.is-upcoming .ev-stem {
      background: repeating-linear-gradient(180deg, #D9CCE0 0 3px, transparent 3px 6px);
    }
    .ev:last-child .ev-stem { display: none; }
    .ev-label { font-size: 14px; font-weight: 600; color: var(--ink); line-height: 1.32; }
    .ev.is-upcoming .ev-label { color: var(--muted); font-weight: 500; }
    .ev.is-next .ev-label { color: var(--ink); font-weight: 600; }
    .ev-sub { display: block; font-size: 12px; color: var(--muted); margin-top: 2px; }
    .ev-time {
      font-size: 12.5px;
      font-weight: 600;
      color: var(--muted);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
      padding-top: 1px;
    }
    .ev.is-next .ev-time { color: var(--violet); }

    /* Clean Bottom Action Pair (thumb-friendly, matches Halo buttons!) */
    .actions-row {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 10px;
      padding-top: 2px;
    }
    .action-btn {
      appearance: none;
      min-height: 46px;
      border-radius: 13px;
      border: 1px solid var(--line);
      background: var(--card);
      color: var(--ink);
      font-family: inherit;
      font-size: 14px;
      font-weight: 700;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 7px;
      transition: background-color 0.15s ease, border-color 0.15s ease;
    }
    .action-btn:hover { border-color: #CEBBD8; background: #FFFFFF; }
    .action-btn.primary {
      background: var(--violet);
      border-color: var(--violet);
      color: #FFFFFF;
    }
    .action-btn.done {
      background: var(--safe-soft);
      border-color: var(--safe-border);
      color: var(--safe);
    }
    .action-btn svg.spin { animation: spin 0.72s linear infinite; }
    @keyframes spin { to { transform: rotate(360deg); } }

    .join-card {
      background: var(--card);
      border: 1px solid var(--line);
      border-radius: 18px;
      padding: 15px 16px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      text-decoration: none;
      color: var(--ink);
      transition: border-color 0.15s ease, transform 0.12s ease;
    }
    .join-card:hover { border-color: #CEBBD8; }
    .join-card:active { transform: scale(0.99); }
    .join-card.is-safe {
      background: var(--safe-soft);
      border-color: var(--safe-border);
    }
    .join-copy { min-width: 0; flex: 1; }
    .join-copy strong { display: block; font-size: 14px; font-weight: 700; color: var(--ink); line-height: 1.3; }
    .join-copy span { display: block; font-size: 12.5px; color: var(--muted); line-height: 1.4; margin-top: 2px; }
    .join-card.is-safe .join-copy strong { color: #114B3F; }
    .join-card.is-safe .join-copy span { color: #2D6B5D; }
    .join-pill {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      min-height: 36px;
      padding: 0 13px;
      border-radius: 11px;
      background: var(--violet);
      color: #FFFFFF;
      font-size: 13px;
      font-weight: 700;
      white-space: nowrap;
      flex-shrink: 0;
    }
    .join-card.is-safe .join-pill { background: var(--safe); }

    .footer {
      text-align: center;
      padding: 8px 4px 0;
      font-size: 12px;
      color: var(--muted);
      line-height: 1.5;
    }
    .footer .offline { color: var(--amber); font-weight: 600; }
    .hidden { display: none !important; }

    /* MapLibre Halo-styled vector map + real avatar pin */
    .maplibregl-ctrl-attrib { display: none !important; }
    .map-attr {
      position: absolute;
      left: 10px;
      bottom: 8px;
      z-index: 440;
      font-size: 10px;
      font-weight: 600;
      color: rgba(48, 19, 51, 0.56);
      background: rgba(255, 252, 250, 0.84);
      padding: 2px 6px;
      border-radius: 5px;
      pointer-events: none;
    }
    .dot-marker {
      position: relative;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .dot-pin {
      width: 14px;
      height: 14px;
      border-radius: 50%;
      border: 2.5px solid #FFFFFF;
      box-shadow: 0 3px 8px rgba(48, 19, 51, 0.24);
    }
    .dot-pin.origin { background: #301333; }
    .dot-pin.dest {
      width: 16px;
      height: 16px;
      background: #167262;
      box-shadow: 0 0 0 6px rgba(22, 114, 98, 0.18), 0 3px 8px rgba(22, 114, 98, 0.28);
    }
    .dot-label {
      position: absolute;
      bottom: calc(100% + 7px);
      left: 50%;
      transform: translateX(-50%);
      white-space: nowrap;
      max-width: 150px;
      overflow: hidden;
      text-overflow: ellipsis;
      background: #301333;
      color: #FFFFFF;
      font-family: 'DM Sans', sans-serif;
      font-size: 11px;
      font-weight: 600;
      padding: 3px 8px;
      border-radius: 6px;
      box-shadow: 0 4px 12px rgba(48, 19, 51, 0.18);
      pointer-events: none;
      z-index: 10;
    }
    .dot-label.is-south {
      bottom: auto;
      top: calc(100% + 7px);
    }
    .live-avatar-pin {
      z-index: 30;
    }
    .live-avatar-pin {
      width: 40px;
      height: 40px;
      border-radius: 50%;
      overflow: hidden;
      background: var(--lilac);
      border: 3px solid #FFFFFF;
      box-shadow: 0 5px 16px rgba(71, 32, 234, 0.32), 0 0 0 2px var(--violet);
      display: flex;
      align-items: center;
      justify-content: center;
      font-family: 'Playfair Display', Georgia, serif;
      font-weight: 700;
      font-size: 16px;
      color: var(--ink);
    }
    .live-avatar-pin.stale { box-shadow: 0 5px 16px rgba(140, 78, 11, 0.28), 0 0 0 2px var(--amber); }
    .live-avatar-pin img { width: 100%; height: 100%; object-fit: cover; display: block; }
    .halo-tip {
      background: var(--ink);
      border: none;
      border-radius: 6px;
      color: #FFFFFF;
      font-family: 'DM Sans', sans-serif;
      font-size: 11px;
      font-weight: 600;
      padding: 4px 8px;
      box-shadow: 0 4px 12px rgba(48, 19, 51, 0.16);
    }
    .halo-tip::before { display: none; }
  </style>
</head>
<body>
  <div id="stage" class="stage">
    <div class="wrap">
      <header class="header">
        <div class="brand-group">
          <span class="brand">halo<span>.</span></span>
          <span class="brand-rule" aria-hidden="true"></span>
          <span id="brand-sub" class="brand-sub">Live trip</span>
        </div>
        <div id="header-avatar" class="header-avatar" aria-hidden="true"></div>
      </header>

      <main class="layout">
        <div class="main-col">
          <div class="intro">
            <p id="status-eyebrow" class="status-eyebrow">On the way</p>
            <h1 id="headline" class="headline">—</h1>
            <p id="headline-sub" class="headline-sub"></p>
          </div>

          <!-- Primary Halo Visual Card -->
          <section id="journey-card" class="journey-card">
            <div id="visual-stage" class="visual-stage">
              <!-- Illustrated Halo route canvas (when GPS is private) -->
              <svg id="illustrated-map" class="illustrated-map" viewBox="0 0 460 228" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
                <defs>
                  <clipPath id="illus-av-clip">
                    <circle cx="0" cy="0" r="20"/>
                  </clipPath>
                  <filter id="illus-av-shadow" x="-40%" y="-40%" width="180%" height="180%">
                    <feDropShadow dx="0" dy="3" stdDeviation="4" flood-color="#301333" flood-opacity="0.22"/>
                  </filter>
                </defs>
                <rect width="460" height="228" fill="#F0EAF7"/>
                <!-- Soft editorial city blocks & parks -->
                <rect x="20" y="18" width="84" height="58" rx="10" fill="#E4DCEF"/>
                <rect x="128" y="14" width="96" height="46" rx="10" fill="#DCE6D2"/>
                <rect x="252" y="18" width="76" height="62" rx="10" fill="#E4DCEF"/>
                <rect x="356" y="24" width="86" height="56" rx="10" fill="#E7E0F1"/>
                <rect x="18" y="102" width="68" height="84" rx="10" fill="#E7E0F1"/>
                <rect x="108" y="88" width="102" height="56" rx="10" fill="#E9E2F2"/>
                <rect x="240" y="106" width="104" height="68" rx="10" fill="#DCE6D2"/>
                <rect x="366" y="106" width="76" height="86" rx="10" fill="#E4DCEF"/>
                <rect x="98" y="168" width="118" height="46" rx="10" fill="#E7E0F1"/>
                <!-- Crisp white street grid -->
                <path d="M0 84h460M0 156h460M116 0v228M232 0v228M348 0v228" stroke="#FFFDFD" stroke-width="8" fill="none"/>
                <path d="M40 0v228M174 0v228M292 0v228M404 0v228" stroke="#FFFDFD" stroke-width="3.5" fill="none" opacity="0.72"/>
                <!-- Road underlay (framed safely inside narrow mobile crop zone x=[88..372]) -->
                <path id="illus-road-base" d="M 104 156 C 170 156, 186 78, 260 82 C 306 84, 330 68, 356 58" stroke="#D9CDE8" stroke-width="14" stroke-linecap="round" fill="none"/>
                <!-- Remaining dashed route -->
                <path id="illus-route-rem" d="M 104 156 C 170 156, 186 78, 260 82 C 306 84, 330 68, 356 58" stroke="#FFFFFF" stroke-width="4" stroke-dasharray="8 8" stroke-linecap="round" fill="none"/>
                <!-- Active violet travelled segment -->
                <path id="illus-route-done" d="M 104 156 C 170 156, 186 78, 260 82 C 306 84, 330 68, 356 58" stroke="#4720EA" stroke-width="4.5" stroke-linecap="round" fill="none"/>
                <!-- Origin dot -->
                <circle cx="104" cy="156" r="7" fill="#301333" stroke="#FFFFFF" stroke-width="3"/>
                <!-- Destination pin -->
                <circle id="illus-dest-halo" cx="356" cy="58" r="15" fill="rgba(22,114,98,0.16)"/>
                <circle id="illus-dest-dot" cx="356" cy="58" r="8" fill="#167262" stroke="#FFFFFF" stroke-width="3"/>
                <!-- Gliding Halo portrait avatar (coordinates guaranteed locked to route curve) -->
                <g id="illus-avatar-g" transform="translate(104 156)" filter="url(#illus-av-shadow)">
                  <circle id="illus-av-halo" cx="0" cy="0" r="28" fill="rgba(71,32,234,0.14)"/>
                  <circle id="illus-av-ring" cx="0" cy="0" r="23" fill="#FFFFFF" stroke="#4720EA" stroke-width="2.5"/>
                  <circle cx="0" cy="0" r="20" fill="#EEE6FA"/>
                  <image id="illus-av-img" x="-20" y="-20" width="40" height="40" preserveAspectRatio="xMidYMid slice" clip-path="url(#illus-av-clip)" href=""/>
                  <text id="illus-av-mono" x="0" y="6" text-anchor="middle" font-family="Playfair Display, Georgia, serif" font-weight="700" font-size="16" fill="#301333"></text>
                </g>
              </svg>

              <div id="illus-caption" class="map-caption-float">
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3"/></svg>
                <span>Illustrative route · Live GPS private</span>
              </div>

              <!-- Quick Check-in Dial (shown when is_checkin = true) -->
              <div id="checkin-visual" class="checkin-visual hidden">
                <div class="dial-wrap">
                  <svg viewBox="0 0 158 158" width="158" height="158" style="position:absolute;inset:0" aria-hidden="true">
                    <circle cx="79" cy="79" r="68" stroke="#E4D7EE" stroke-width="6" fill="none"/>
                    <circle id="dial-arc" cx="79" cy="79" r="68" stroke="#4720EA" stroke-width="6" fill="none" stroke-linecap="round" transform="rotate(-90 79 79)"/>
                  </svg>
                  <div id="dial-avatar" class="dial-avatar"></div>
                </div>
              </div>

              <!-- Arrived Safe Medallion (echoes Halo's You're safe screen) -->
              <div id="safe-visual" class="safe-visual hidden">
                <div class="safe-medallion">
                  <svg viewBox="0 0 146 146" width="146" height="146" aria-hidden="true">
                    <circle cx="73" cy="73" r="72" fill="#D5ECE0"/>
                    <circle cx="73" cy="73" r="56" fill="#BFE2D0"/>
                    <circle cx="73" cy="73" r="40" fill="#167262"/>
                    <path d="m56 74 12 12 23-25" stroke="#FFFFFF" stroke-width="6" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
                  </svg>
                  <div id="safe-avatar-overlay" class="safe-avatar-overlay"></div>
                </div>
              </div>
            </div>

            <div class="card-body">
              <div class="eta-row">
                <div>
                  <span id="eta-label" class="eta-label">Expected arrival</span>
                  <h2 id="eta-clock" class="eta-clock">—</h2>
                </div>
                <div class="eta-right">
                  <span id="eta-countdown" class="eta-countdown">—</span>
                  <span id="eta-sub-stat" class="eta-sub-stat"></span>
                </div>
              </div>

              <div id="route-pair" class="route-pair">
                <div class="rp-cell">
                  <span class="rp-k">From</span>
                  <span id="lbl-origin" class="rp-name">Start</span>
                  <span id="time-origin" class="rp-time">—</span>
                </div>
                <span class="rp-arrow" aria-hidden="true">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14m-5-5 5 5-5 5"/></svg>
                </span>
                <div class="rp-cell right">
                  <span class="rp-k">To</span>
                  <span id="lbl-dest" class="rp-name">Destination</span>
                  <span id="time-dest" class="rp-time">—</span>
                </div>
              </div>

              <div class="card-meta">
                <div class="cm-item">
                  <span id="meta1-k" class="cm-k">Trip</span>
                  <span id="meta1-v" class="cm-v">—</span>
                </div>
                <div class="cm-item">
                  <span id="meta2-k" class="cm-k">Deadline</span>
                  <span id="meta2-v" class="cm-v">—</span>
                </div>
                <div class="cm-item">
                  <span id="meta3-k" class="cm-k">Location</span>
                  <span id="meta3-v" class="cm-v">Private</span>
                </div>
              </div>
            </div>
          </section>

          <!-- Dynamic callouts -->
          <div id="eta-callout" class="alert-card eta hidden">
            <svg class="alert-ico" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#8C4E0B" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 7v5l3 2"/></svg>
            <div>
              <span id="eta-callout-title" class="alert-title">Time updated</span>
              <span id="eta-callout-text" class="alert-text"></span>
            </div>
          </div>

          <div id="overdue-callout" class="alert-card overdue hidden">
            <svg class="alert-ico" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#972B33" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 2.5 20h19zM12 9v4m0 3h.01"/></svg>
            <div>
              <span id="overdue-title" class="alert-title">Try reaching out directly</span>
              <span id="overdue-text" class="alert-text"></span>
            </div>
          </div>

          <!-- Vehicle Plate (matches Halo's Cab mode row) -->
          <div id="vehicle-card" class="info-card hidden">
            <div class="info-left">
              <div class="info-ico" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 11l2-5h10l2 5M3 16v-3a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v3M5 16v2m14-2v2M7 13.5h.01M17 13.5h.01"/></svg>
              </div>
              <div>
                <strong>Vehicle plate</strong>
                <span>Shared for this ride</span>
              </div>
            </div>
            <span id="plate-val" class="plate-text"></span>
          </div>

          <!-- Sender Note -->
          <figure id="note-card" class="note-card hidden">
            <span id="note-kicker" class="note-kicker">Note</span>
            <p id="note-text"></p>
          </figure>

          <!-- Journey Timeline Card -->
          <section id="timeline-card" class="timeline-card hidden">
            <h2 class="section-kicker">Journey timeline</h2>
            <div id="timeline" class="timeline"></div>
          </section>

          <!-- Utility actions -->
          <div id="actions-row" class="actions-row">
            <button id="copy-btn" class="action-btn" type="button">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 9h10v11H9zM5 15H4V4h11v1"/></svg>
              <span id="copy-label">Copy link</span>
            </button>
            <button id="refresh-btn" class="action-btn primary" type="button">
              <svg id="refresh-icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36M21 4v5h-5"/></svg>
              <span>Refresh</span>
            </button>
          </div>

          <!-- Tasteful Get Halo CTA (hidden during overdue state) -->
          <a id="join-halo-card" class="join-card" href="/get/?ref=share_active">
            <div class="join-copy">
              <strong id="join-halo-title">Want Halo for your own commutes?</strong>
              <span id="join-halo-sub">Share calm ETAs and live trips without constant texting.</span>
            </div>
            <span class="join-pill">
              <span>Get Halo</span>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14m-5-5 5 5-5 5"/></svg>
            </span>
          </a>

          <footer class="footer">
            <div id="footer-status">Auto-updates every 15s · No app required</div>
            <div>Link expires automatically when the trip ends.</div>
          </footer>
        </div>

        <!-- Dedicated Live Map Card (only shown when live GPS is enabled!) -->
        <aside id="side-col" class="side-col hidden">
          <section class="journey-card">
            <div class="visual-stage is-live-map">
              <div id="map"></div>
              <div id="map-wait-el" class="map-wait-full hidden">
                <strong id="wait-title">Waiting for GPS</strong>
                <span id="wait-sub">Live pin appears once a location update arrives.</span>
              </div>
              <span class="map-attr" aria-hidden="true">© OpenFreeMap · © OSM</span>
              <button id="recenter-btn" class="recenter-btn hidden" type="button">Recenter</button>
            </div>
            <div class="map-card-foot">
              <div class="map-foot-meta">
                <strong id="map-foot-title">Live location</strong>
                <span id="map-foot-sub">Waiting for update…</span>
              </div>
              <a id="map-link" class="maps-btn hidden" href="#" target="_blank" rel="noopener noreferrer">Open in Maps</a>
            </div>
          </section>
        </aside>
      </main>
    </div>
  </div>

  <script src="https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.js" crossorigin=""></script>
  <script>
    const TOKEN = __TOKEN_JSON__;
    const AVATAR_URL = __AVATAR_JSON__;
    let currentData = __INITIAL_JSON__;
    let lastFetchedAt = Date.now();
    let pollFailed = false;
    let pollTimer = null;
    let mapInstance = null;
    let mapReady = false;
    let pendingRoutes = { travelled: null, remaining: null };
    let liveMarker = null;
    let originMarker = null;
    let destMarker = null;
    let userMovedMap = false;
    let isProgrammaticMove = false;
    let lastBoundsPts = [];
    let forceClosed = false;
    let lastMapMeta = null;

    const HALO_MAP_STYLE = {
      version: 8,
      glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
      sources: {
        openmaptiles: {
          type: 'vector',
          url: 'https://tiles.openfreemap.org/planet',
        },
      },
      layers: [
        { id: 'background', type: 'background', paint: { 'background-color': '#F1E8F5' } },
        {
          id: 'landuse-soft',
          type: 'fill',
          source: 'openmaptiles',
          'source-layer': 'landuse',
          filter: ['in', 'class', 'park', 'grass', 'cemetery', 'hospital', 'school', 'recreation_ground'],
          paint: { 'fill-color': '#E8E0F0' },
        },
        {
          id: 'parks-landcover',
          type: 'fill',
          source: 'openmaptiles',
          'source-layer': 'landcover',
          filter: ['in', 'class', 'grass', 'wood'],
          paint: { 'fill-color': '#E2EAD9' },
        },
        {
          id: 'parks',
          type: 'fill',
          source: 'openmaptiles',
          'source-layer': 'park',
          paint: { 'fill-color': '#E2EAD9' },
        },
        {
          id: 'water',
          type: 'fill',
          source: 'openmaptiles',
          'source-layer': 'water',
          paint: { 'fill-color': '#D6CEEE' },
        },
        {
          id: 'waterway',
          type: 'line',
          source: 'openmaptiles',
          'source-layer': 'waterway',
          paint: { 'line-color': '#D6CEEE', 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1, 16, 4] },
        },
        {
          id: 'buildings',
          type: 'fill',
          source: 'openmaptiles',
          'source-layer': 'building',
          minzoom: 13,
          paint: { 'fill-color': '#E5DAEE', 'fill-opacity': 0.72 },
        },
        {
          id: 'roads-minor',
          type: 'line',
          source: 'openmaptiles',
          'source-layer': 'transportation',
          filter: ['!in', 'class', 'path', 'track', 'rail', 'ferry', 'transit', 'motorway', 'trunk', 'primary', 'secondary'],
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': '#FFFCFA',
            'line-width': ['interpolate', ['linear'], ['zoom'], 11, 0.8, 16, 5.2],
          },
        },
        {
          id: 'roads-main-casing',
          type: 'line',
          source: 'openmaptiles',
          'source-layer': 'transportation',
          filter: ['in', 'class', 'motorway', 'trunk', 'primary', 'secondary'],
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': '#E0D2EB',
            'line-width': ['interpolate', ['linear'], ['zoom'], 10, 3.0, 16, 12.2],
          },
        },
        {
          id: 'roads-main',
          type: 'line',
          source: 'openmaptiles',
          'source-layer': 'transportation',
          filter: ['in', 'class', 'motorway', 'trunk', 'primary', 'secondary'],
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': '#FFFFFF',
            'line-width': ['interpolate', ['linear'], ['zoom'], 10, 2.2, 16, 9.8],
          },
        },
        {
          id: 'place-labels',
          type: 'symbol',
          source: 'openmaptiles',
          'source-layer': 'place',
          minzoom: 10,
          filter: ['in', 'class', 'suburb', 'neighbourhood', 'quarter', 'city', 'town', 'village'],
          layout: {
            'text-field': ['coalesce', ['get', 'name:en'], ['get', 'name_en'], ['get', 'name']],
            'text-font': ['Noto Sans Bold'],
            'text-size': ['interpolate', ['linear'], ['zoom'], 10, 10.5, 15, 12],
            'text-padding': 20,
            'text-letter-spacing': 0.03,
          },
          paint: {
            'text-color': '#6F5D83',
            'text-halo-color': '#F7F2FA',
            'text-halo-width': 1.6,
          },
        },
      ],
    };

    const STALE_GPS_MS = 180000;
    const DIAL_CIRC = 2 * Math.PI * 68;

    function fmtTime(iso) {
      if (!iso) return '—';
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return '—';
      return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    }

    function fmtDuration(startMs, endMs) {
      const startMin = Math.floor(startMs / 60000);
      const endMin = Math.floor(endMs / 60000);
      const mins = Math.max(1, endMin - startMin);
      if (mins < 60) return `${mins} min`;
      const hrs = Math.floor(mins / 60);
      const rem = mins % 60;
      return rem ? `${hrs}h ${rem}m` : `${hrs}h`;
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

    function fillAvatar(el, initial, name) {
      if (!el) return;
      el.innerHTML = AVATAR_URL
        ? `<img src="${AVATAR_URL}" alt="${esc(name || '')}" />`
        : `<span class="avatar-monogram">${esc(initial || 'H')}</span>`;
    }

    function fillSvgAvatar(initial) {
      const img = document.getElementById('illus-av-img');
      const mono = document.getElementById('illus-av-mono');
      if (!img || !mono) return;
      if (AVATAR_URL) {
        img.setAttribute('href', AVATAR_URL);
        img.style.display = '';
        mono.textContent = '';
        mono.style.display = 'none';
      } else {
        img.setAttribute('href', '');
        img.style.display = 'none';
        mono.textContent = initial || 'H';
        mono.style.display = '';
      }
    }

    function updateIllustratedRoute(fraction, tone) {
      const donePath = document.getElementById('illus-route-done');
      const avGroup = document.getElementById('illus-avatar-g');
      const avRing = document.getElementById('illus-av-ring');
      const avHalo = document.getElementById('illus-av-halo');
      const destHalo = document.getElementById('illus-dest-halo');
      const destDot = document.getElementById('illus-dest-dot');
      if (!donePath || !avGroup || typeof donePath.getTotalLength !== 'function') return;

      const total = donePath.getTotalLength();
      const clamped = Math.max(0.08, Math.min(0.92, fraction));
      donePath.style.strokeDasharray = `${total}`;
      donePath.style.strokeDashoffset = `${total * (1 - clamped)}`;
      const strokeColor = tone === 'safe' ? '#167262' : tone === 'grace' ? '#8C4E0B' : tone === 'overdue' ? '#972B33' : '#4720EA';
      const haloColor = tone === 'safe' ? 'rgba(22,114,98,0.16)' : tone === 'grace' ? 'rgba(140,78,11,0.15)' : tone === 'overdue' ? 'rgba(151,43,51,0.15)' : 'rgba(71,32,234,0.14)';
      donePath.setAttribute('stroke', strokeColor);
      if (avRing) avRing.setAttribute('stroke', strokeColor);
      if (avHalo) avHalo.setAttribute('fill', haloColor);
      destHalo.setAttribute('fill', tone === 'overdue' ? 'rgba(151,43,51,0.14)' : 'rgba(22,114,98,0.16)');
      destDot.setAttribute('fill', tone === 'overdue' ? '#972B33' : '#167262');

      const pt = donePath.getPointAtLength(total * clamped);
      avGroup.setAttribute('transform', `translate(${pt.x.toFixed(1)} ${pt.y.toFixed(1)})`);
    }

    function emptyFC() {
      return { type: 'FeatureCollection', features: [] };
    }

    function lineFC(coords) {
      return coords && coords.length >= 2
        ? { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'LineString', coordinates: coords } }] }
        : emptyFC();
    }

    function syncRouteLayers() {
      if (!mapInstance || !mapReady) return;
      const tSrc = mapInstance.getSource('halo-travelled');
      const rSrc = mapInstance.getSource('halo-remaining');
      if (tSrc) tSrc.setData(lineFC(pendingRoutes.travelled));
      if (rSrc) rSrc.setData(lineFC(pendingRoutes.remaining));
    }

    function clearMap() {
      if (mapInstance) { mapInstance.remove(); mapInstance = null; }
      mapReady = false;
      pendingRoutes = { travelled: null, remaining: null };
      liveMarker = null;
      originMarker = null;
      destMarker = null;
      lastBoundsPts = [];
      userMovedMap = false;
      document.getElementById('recenter-btn').classList.add('hidden');
    }

    function fitMapToBounds() {
      if (!mapInstance || lastBoundsPts.length === 0) return;
      isProgrammaticMove = true;
      mapInstance.resize();
      if (lastBoundsPts.length === 1) {
        mapInstance.jumpTo({ center: lastBoundsPts[0], zoom: 15 });
      } else {
        const bounds = new maplibregl.LngLatBounds(lastBoundsPts[0], lastBoundsPts[0]);
        lastBoundsPts.forEach(pt => bounds.extend(pt));
        mapInstance.fitBounds(bounds, { padding: 54, maxZoom: 15.2, duration: 0 });
      }
      userMovedMap = false;
      document.getElementById('recenter-btn').classList.add('hidden');
      setTimeout(() => { isProgrammaticMove = false; }, 320);
    }

    function makeDotElement(kind, labelText, placeBelow) {
      const wrap = document.createElement('div');
      wrap.className = 'dot-marker';
      wrap.style.zIndex = '10';
      const dot = document.createElement('div');
      dot.className = `dot-pin ${kind}`;
      wrap.appendChild(dot);
      if (labelText) {
        const tip = document.createElement('span');
        tip.className = placeBelow ? 'dot-label is-south' : 'dot-label';
        tip.textContent = labelText;
        wrap.appendChild(tip);
      }
      return wrap;
    }

    function makeAvatarElement(initial, isStale) {
      const el = document.createElement('div');
      el.className = `live-avatar-pin${isStale ? ' stale' : ''}`;
      el.innerHTML = AVATAR_URL ? `<img src="${AVATAR_URL}" alt="" />` : esc(initial || 'H');
      return el;
    }

    function ensureMap(centerLngLat) {
      if (mapInstance || typeof maplibregl === 'undefined') return mapInstance;
      mapInstance = new maplibregl.Map({
        container: 'map',
        style: HALO_MAP_STYLE,
        center: centerLngLat,
        zoom: 14,
        maxZoom: 18,
        attributionControl: false,
        dragRotate: false,
        pitchWithRotate: false,
      });
      mapInstance.on('load', () => {
        mapReady = true;
        mapInstance.addSource('halo-travelled', { type: 'geojson', data: emptyFC() });
        mapInstance.addSource('halo-remaining', { type: 'geojson', data: emptyFC() });
        mapInstance.addLayer({
          id: 'halo-remaining-line',
          type: 'line',
          source: 'halo-remaining',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': '#167262', 'line-width': 3, 'line-opacity': 0.78, 'line-dasharray': [2.2, 2.4] },
        });
        mapInstance.addLayer({
          id: 'halo-travelled-line',
          type: 'line',
          source: 'halo-travelled',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': '#4720EA', 'line-width': 4, 'line-opacity': 0.92 },
        });
        syncRouteLayers();
      });
      mapInstance.on('movestart', e => {
        if (isProgrammaticMove || !e || !e.originalEvent) return;
        const t = e.originalEvent.type;
        if (!t || t === 'resize') return;
        userMovedMap = true;
        document.getElementById('recenter-btn').classList.remove('hidden');
      });
      mapInstance.on('moveend', () => {
        if (isProgrammaticMove) isProgrammaticMove = false;
      });
      return mapInstance;
    }

    function updateMap(data, isClosed) {
      const stage = document.getElementById('stage');
      const sideCol = document.getElementById('side-col');
      const waitEl = document.getElementById('map-wait-el');
      const waitTitle = document.getElementById('wait-title');
      const waitSub = document.getElementById('wait-sub');
      const footTitle = document.getElementById('map-foot-title');
      const footSub = document.getElementById('map-foot-sub');
      const mapLink = document.getElementById('map-link');

      if (isClosed || !data.include_location) {
        clearMap();
        sideCol.classList.add('hidden');
        stage.classList.remove('has-map');
        return null;
      }

      stage.classList.add('has-map');
      sideCol.classList.remove('hidden');

      const loc = data.location;
      const hasLive = Boolean(loc && typeof loc.latitude === 'number' && typeof loc.longitude === 'number');
      const oCoords = data.origin_coords;
      const dCoords = data.destination_coords;
      const hasAnyRoute = Boolean(oCoords || dCoords);

      if (!hasLive) {
        mapLink.classList.add('hidden');
        footTitle.textContent = 'Waiting for GPS';
        footSub.textContent = 'No location fix yet';
        waitTitle.textContent = `Waiting for ${data.first_name}’s location`;
        waitSub.textContent = hasAnyRoute
          ? 'The live pin appears once a reading arrives.'
          : 'Live location is enabled for this link.';

        if (hasAnyRoute && typeof maplibregl !== 'undefined') {
          const pts = [];
          if (oCoords) pts.push([oCoords.longitude, oCoords.latitude]);
          if (dCoords) pts.push([dCoords.longitude, dCoords.latitude]);
          const destIsSouth = Boolean(oCoords && dCoords && dCoords.latitude < oCoords.latitude);
          ensureMap(pts[0]);
          if (oCoords && !originMarker) {
            originMarker = new maplibregl.Marker({ element: makeDotElement('origin', data.origin_label, !destIsSouth) })
              .setLngLat([oCoords.longitude, oCoords.latitude])
              .addTo(mapInstance);
          }
          if (dCoords && !destMarker) {
            destMarker = new maplibregl.Marker({ element: makeDotElement('dest', data.destination_label, destIsSouth) })
              .setLngLat([dCoords.longitude, dCoords.latitude])
              .addTo(mapInstance);
          }
          pendingRoutes = { travelled: null, remaining: pts.length === 2 ? pts : null };
          syncRouteLayers();
          lastBoundsPts = pts;
          waitEl.className = 'map-wait-bar';
          if (!userMovedMap) setTimeout(fitMapToBounds, 30);
        } else {
          waitEl.className = 'map-wait-full';
        }
        return null;
      }

      const lat = loc.latitude;
      const lng = loc.longitude;
      const livePt = [lng, lat];
      const capturedMs = loc.captured_at ? Date.parse(loc.captured_at) : NaN;
      const isStale = Number.isFinite(capturedMs) && (Date.now() - capturedMs > STALE_GPS_MS);
      const distLabel = dCoords ? fmtDistance(lat, lng, dCoords.latitude, dCoords.longitude) : null;

      waitEl.classList.add('hidden');
      mapLink.classList.remove('hidden');
      mapLink.href = `https://maps.google.com/?q=${lat},${lng}`;
      footTitle.innerHTML = isStale
        ? '<span class="stale">Signal delayed</span>'
        : distLabel
          ? `Live · ${esc(distLabel)} left`
          : 'Live location';
      footSub.textContent = Number.isFinite(capturedMs)
        ? `Updated ${fmtTime(loc.captured_at)}`
        : 'Live pin active';

      if (typeof maplibregl !== 'undefined') {
        ensureMap(livePt);
        if (!liveMarker) {
          liveMarker = new maplibregl.Marker({ element: makeAvatarElement(data.initial, isStale) })
            .setLngLat(livePt)
            .addTo(mapInstance);
        } else {
          liveMarker.setLngLat(livePt);
          const el = liveMarker.getElement();
          if (el) el.classList.toggle('stale', isStale);
        }

        const pts = [livePt];
        let travelled = null;
        let remaining = null;
        const destIsSouth = Boolean(oCoords && dCoords && dCoords.latitude < oCoords.latitude);
        if (oCoords) {
          const o = [oCoords.longitude, oCoords.latitude];
          pts.push(o);
          travelled = [o, livePt];
          if (!originMarker) {
            originMarker = new maplibregl.Marker({ element: makeDotElement('origin', data.origin_label, !destIsSouth) })
              .setLngLat(o)
              .addTo(mapInstance);
          }
        }
        if (dCoords) {
          const d = [dCoords.longitude, dCoords.latitude];
          pts.push(d);
          remaining = [livePt, d];
          if (!destMarker) {
            destMarker = new maplibregl.Marker({ element: makeDotElement('dest', data.destination_label, destIsSouth) })
              .setLngLat(d)
              .addTo(mapInstance);
          }
        }
        pendingRoutes = { travelled, remaining };
        syncRouteLayers();
        lastBoundsPts = pts;
        if (!userMovedMap) setTimeout(fitMapToBounds, 30);
      }
      return { isStale, distLabel };
    }

    function updateFooter() {
      const data = currentData;
      const isClosed = forceClosed || data.expired || data.status === 'cancelled' || data.status === 'expired';
      const isArrived = !isClosed && data.status === 'arrived';
      const footerStatus = document.getElementById('footer-status');

      if (isClosed || isArrived) {
        footerStatus.className = '';
        footerStatus.textContent = isArrived ? 'Trip completed · No app required' : 'Link closed · No location stored';
        return;
      }
      if (pollFailed) {
        footerStatus.className = 'offline';
        footerStatus.textContent = `Offline · last update ${fmtTime(new Date(lastFetchedAt).toISOString())}`;
      } else {
        footerStatus.className = '';
        footerStatus.textContent = 'Auto-updates every 15s · No app required';
      }
    }

    function stopTimers() {
      if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
    }

    function render(data) {
      const isClosed = forceClosed || data.expired || data.status === 'cancelled' || data.status === 'expired';
      const isArrived = !isClosed && data.status === 'arrived';
      const isCheckin = Boolean(data.is_checkin);
      const startMs = Date.parse(data.started_at);
      const dueMs = Date.parse(data.expected_arrival_at);
      const alertMs = Date.parse(data.alert_at);
      const now = Date.now();
      const isOverdue = !isClosed && !isArrived && (data.status === 'overdue' || now >= alertMs);
      const isGrace = !isClosed && !isArrived && !isOverdue && now >= dueMs;
      const frac = isArrived ? 1 : Math.max(0, Math.min(1, (now - startMs) / Math.max(1, dueMs - startMs)));

      const stage = document.getElementById('stage');
      const themeMeta = document.getElementById('theme-meta');
      const brandSub = document.getElementById('brand-sub');
      const eyebrow = document.getElementById('status-eyebrow');
      const headline = document.getElementById('headline');
      const headlineSub = document.getElementById('headline-sub');
      const journeyCard = document.getElementById('journey-card');
      const visualStage = document.getElementById('visual-stage');
      const illusMap = document.getElementById('illustrated-map');
      const illusCaption = document.getElementById('illus-caption');
      const checkinVisual = document.getElementById('checkin-visual');
      const safeVisual = document.getElementById('safe-visual');
      const etaLabel = document.getElementById('eta-label');
      const etaClockEl = document.getElementById('eta-clock');
      const etaCountdown = document.getElementById('eta-countdown');
      const etaSubStat = document.getElementById('eta-sub-stat');
      const routePair = document.getElementById('route-pair');
      const meta1K = document.getElementById('meta1-k');
      const meta1V = document.getElementById('meta1-v');
      const meta2V = document.getElementById('meta2-v');
      const meta3V = document.getElementById('meta3-v');
      const etaCallout = document.getElementById('eta-callout');
      const overdueCallout = document.getElementById('overdue-callout');
      const vehicleCard = document.getElementById('vehicle-card');
      const noteCard = document.getElementById('note-card');
      const timelineCard = document.getElementById('timeline-card');
      const timeline = document.getElementById('timeline');
      const actionsRow = document.getElementById('actions-row');
      const joinCard = document.getElementById('join-halo-card');
      const joinTitle = document.getElementById('join-halo-title');
      const joinSub = document.getElementById('join-halo-sub');

      if (joinCard) {
        const refTag = isArrived ? 'share_arrived' : isClosed ? 'share_closed' : 'share_active';
        const fromParam = data.first_name ? `from=${encodeURIComponent(data.first_name)}&` : '';
        joinCard.setAttribute('href', `/get/?${fromParam}ref=${refTag}`);
        if (isOverdue) {
          joinCard.classList.add('hidden');
        } else {
          joinCard.classList.remove('hidden');
          joinCard.classList.toggle('is-safe', isArrived);
          if (isArrived) {
            joinTitle.textContent = `${data.first_name} uses Halo for safe commutes`;
            joinSub.textContent = 'Get automatic arrival updates for your own trips.';
          } else {
            joinTitle.textContent = 'Want Halo for your own commutes?';
            joinSub.textContent = 'Share calm ETAs and live trips without constant texting.';
          }
        }
      }

      fillAvatar(document.getElementById('header-avatar'), data.initial, data.first_name);
      fillSvgAvatar(data.initial);
      fillAvatar(document.getElementById('dial-avatar'), data.initial, data.first_name);
      fillAvatar(document.getElementById('safe-avatar-overlay'), data.initial, data.first_name);

      lastMapMeta = updateMap(data, isClosed || isArrived);
      const hasMap = !isClosed && !isArrived && data.include_location;

      const stateCls = isArrived ? 'state-safe' : isClosed ? 'state-closed' : isOverdue ? 'state-overdue' : isGrace ? 'state-grace' : '';
      stage.className = `stage${stateCls ? ' ' + stateCls : ''}${hasMap ? ' has-map' : ''}`;
      themeMeta.content = isArrived ? '#D8EFE2' : isClosed ? '#EFE9F3' : isOverdue ? '#F5D9D5' : isGrace ? '#F8E6CA' : '#EEE4FA';

      brandSub.textContent = isCheckin ? 'Check-in' : hasMap ? 'Live trip' : 'Trip update';

      const etaClock = fmtTime(data.expected_arrival_at);
      const startClock = fmtTime(data.started_at);
      const alertClock = fmtTime(data.alert_at);
      const events = Array.isArray(data.events) ? data.events : [];
      const latestEtaEvent = [...events].reverse().find(ev => ev.kind === 'eta_updated');
      const modeLabel = !isCheckin && data.travel_mode_label ? ` · ${data.travel_mode_label}` : '';

      document.getElementById('lbl-origin').textContent = data.origin_label;
      document.getElementById('lbl-dest').textContent = data.destination_label;
      document.getElementById('time-origin').textContent = `Left ${startClock}`;
      document.getElementById('time-dest').textContent = isArrived
        ? `Arrived ${fmtTime(data.closed_at || data.expected_arrival_at)}`
        : `ETA ${etaClock}`;
      routePair.classList.toggle('hidden', isCheckin);

      meta1K.textContent = isCheckin ? 'Window' : 'Trip';
      meta1V.textContent = fmtDuration(startMs, dueMs);
      meta2V.textContent = alertClock;
      if (isArrived) {
        meta3V.textContent = 'Safe';
        meta3V.className = 'cm-v safe';
      } else if (hasMap) {
        meta3V.textContent = lastMapMeta && lastMapMeta.isStale ? 'Delayed' : 'Live GPS';
        meta3V.className = 'cm-v violet';
      } else {
        meta3V.textContent = 'Private';
        meta3V.className = 'cm-v';
      }

      if (isClosed) {
        document.title = 'halo. — Link closed';
        eyebrow.textContent = 'Closed';
        headline.textContent = 'This link has closed.';
        headlineSub.textContent = 'Halo tracking links stop working automatically once a trip ends, is revoked, or expires.';
        journeyCard.classList.add('hidden');
        etaCallout.classList.add('hidden');
        overdueCallout.classList.add('hidden');
        vehicleCard.classList.add('hidden');
        noteCard.classList.add('hidden');
        timelineCard.classList.add('hidden');
        actionsRow.classList.add('hidden');
        stopTimers();
        updateFooter();
        return;
      }

      journeyCard.classList.remove('hidden');
      actionsRow.classList.remove('hidden');

      // Pick the right visual stage inside the main card.
      if (isArrived) {
        visualStage.className = 'visual-stage is-compact';
        illusMap.classList.add('hidden');
        illusCaption.classList.add('hidden');
        checkinVisual.classList.add('hidden');
        safeVisual.classList.remove('hidden');
      } else if (isCheckin) {
        visualStage.className = 'visual-stage is-compact';
        illusMap.classList.add('hidden');
        illusCaption.classList.add('hidden');
        safeVisual.classList.add('hidden');
        checkinVisual.classList.remove('hidden');
        const arc = document.getElementById('dial-arc');
        if (arc) {
          arc.setAttribute('stroke', isOverdue ? '#972B33' : isGrace ? '#8C4E0B' : '#4720EA');
          arc.style.strokeDasharray = `${DIAL_CIRC}`;
          arc.style.strokeDashoffset = `${DIAL_CIRC * (1 - Math.max(0.05, frac))}`;
        }
      } else if (hasMap) {
        // Real Leaflet map card is shown — hide the illustrated fallback so there is never a duplicate map.
        visualStage.className = 'visual-stage hidden';
        illusMap.classList.add('hidden');
        illusCaption.classList.add('hidden');
        safeVisual.classList.add('hidden');
        checkinVisual.classList.add('hidden');
      } else {
        visualStage.className = 'visual-stage';
        safeVisual.classList.add('hidden');
        checkinVisual.classList.add('hidden');
        illusMap.classList.remove('hidden');
        illusCaption.classList.remove('hidden');
        updateIllustratedRoute(frac, isOverdue ? 'overdue' : isGrace ? 'grace' : 'active');
      }

      if (isArrived) {
        document.title = `${data.first_name} arrived safe — halo.`;
        eyebrow.textContent = `Safe${modeLabel}`;
        headline.textContent = `${data.first_name} ${isCheckin ? 'checked in safe.' : 'arrived safe.'}`;
        headlineSub.innerHTML = isCheckin
          ? `Confirmed at <strong>${fmtTime(data.closed_at || data.expected_arrival_at)}</strong>.`
          : `Reached <strong>${esc(data.destination_label)}</strong> at ${fmtTime(data.closed_at || data.expected_arrival_at)}.`;
        etaLabel.textContent = 'Confirmed safe';
        etaClockEl.textContent = fmtTime(data.closed_at || data.expected_arrival_at);
        etaCountdown.textContent = 'Completed';
        etaSubStat.textContent = 'Link closed';
        etaCallout.classList.add('hidden');
        overdueCallout.classList.add('hidden');
        actionsRow.classList.add('hidden');
        stopTimers();
      } else if (isOverdue) {
        document.title = `Overdue — ${data.first_name} · halo.`;
        eyebrow.textContent = `Overdue${modeLabel}`;
        headline.textContent = 'Check-in overdue.';
        headlineSub.innerHTML = `${esc(data.first_name)} hasn’t confirmed safe yet.`;
        etaLabel.textContent = 'Was expected';
        etaClockEl.textContent = etaClock;
        etaCountdown.textContent = 'Overdue';
        etaSubStat.textContent = `Deadline ${alertClock}`;
        overdueCallout.classList.remove('hidden');
        document.getElementById('overdue-title').textContent = `Try reaching ${data.first_name} directly`;
        document.getElementById('overdue-text').textContent = `The check-in deadline passed at ${alertClock}. Consider calling or messaging them.`;
      } else if (isGrace) {
        document.title = `Due now — ${data.first_name} · halo.`;
        eyebrow.textContent = `Grace period${modeLabel}`;
        headline.textContent = isCheckin ? 'Check-in due now.' : 'Arriving shortly.';
        headlineSub.innerHTML = `Waiting for <strong>${esc(data.first_name)}</strong> to confirm safe.`;
        etaLabel.textContent = 'Expected';
        etaClockEl.textContent = etaClock;
        etaCountdown.textContent = 'Grace period';
        etaSubStat.textContent = `Deadline ${alertClock}`;
        overdueCallout.classList.add('hidden');
      } else {
        document.title = isCheckin
          ? `${data.first_name}’s check-in · halo.`
          : `${data.first_name} to ${data.destination_label} · halo.`;
        eyebrow.textContent = isCheckin ? 'Active check-in' : `On the way${modeLabel}`;
        headline.textContent = isCheckin
          ? `${data.first_name}’s check-in.`
          : `${data.first_name} is on the way.`;
        headlineSub.innerHTML = lastMapMeta && lastMapMeta.distLabel
          ? `About <strong>${esc(lastMapMeta.distLabel)}</strong> from ${esc(data.destination_label)}.`
          : isCheckin
            ? `Due to confirm safe by <strong>${etaClock}</strong>.`
            : `Heading to <strong>${esc(data.destination_label)}</strong>.`;
        etaLabel.textContent = isCheckin ? 'Check-in due' : 'Expected arrival';
        etaClockEl.textContent = etaClock;
        etaCountdown.textContent = isCheckin ? 'Active' : 'On time';
        etaSubStat.textContent = `Buffer to ${alertClock}`;
        overdueCallout.classList.add('hidden');
      }

      if (!isArrived && latestEtaEvent && latestEtaEvent.new_eta) {
        etaCallout.classList.remove('hidden');
        document.getElementById('eta-callout-title').textContent = `Time updated to ${fmtTime(latestEtaEvent.new_eta)}`;
        document.getElementById('eta-callout-text').textContent = `${data.first_name} adjusted this at ${fmtTime(latestEtaEvent.at)}.`;
      } else {
        etaCallout.classList.add('hidden');
      }

      if (data.vehicle_plate) {
        vehicleCard.classList.remove('hidden');
        document.getElementById('plate-val').textContent = data.vehicle_plate;
      } else {
        vehicleCard.classList.add('hidden');
      }

      if (data.note) {
        noteCard.classList.remove('hidden');
        document.getElementById('note-kicker').textContent = isCheckin ? 'Check-in note' : `Note from ${data.first_name}`;
        document.getElementById('note-text').textContent = data.note;
      } else {
        noteCard.classList.add('hidden');
      }

      const items = events.map(ev => ({
        label: ev.label,
        sub: ev.kind === 'eta_updated' && ev.new_eta ? `New time: ${fmtTime(ev.new_eta)}` : '',
        time: fmtTime(ev.at),
        dotCls: ev.kind === 'arrived' ? 'arrived' : ev.kind === 'overdue' ? 'overdue' : ev.kind === 'eta_updated' ? 'eta' : '',
        stateCls: '',
      }));

      if (!isClosed && !isArrived && !isOverdue) {
        items.push({
          label: isCheckin ? 'Check-in expected' : `Expected at ${data.destination_label}`,
          sub: isGrace ? 'Waiting for confirmation' : '',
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
        timelineCard.classList.remove('hidden');
        timeline.innerHTML = items.map(item =>
          `<div class="ev ${item.stateCls}">` +
            `<div class="ev-rail"><span class="ev-dot ${item.dotCls}"></span></div>` +
            `<span class="ev-stem" aria-hidden="true"></span>` +
            `<div><div class="ev-label">${esc(item.label)}</div>${item.sub ? `<span class="ev-sub">${esc(item.sub)}</span>` : ''}</div>` +
            `<div class="ev-time">${esc(item.time)}</div>` +
          `</div>`
        ).join('');
      } else {
        timelineCard.classList.add('hidden');
      }

      updateFooter();
    }

    async function poll() {
      const icon = document.getElementById('refresh-icon');
      icon.classList.add('spin');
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
          updateFooter();
          return;
        }
        currentData = await res.json();
        lastFetchedAt = Date.now();
        pollFailed = false;
        render(currentData);
      } catch (_e) {
        pollFailed = true;
        updateFooter();
      } finally {
        icon.classList.remove('spin');
      }
    }

    document.getElementById('refresh-btn').addEventListener('click', poll);
    document.getElementById('recenter-btn').addEventListener('click', fitMapToBounds);
    document.getElementById('copy-btn').addEventListener('click', async () => {
      const btn = document.getElementById('copy-btn');
      const lbl = document.getElementById('copy-label');
      try {
        await navigator.clipboard.writeText(window.location.href);
        btn.classList.add('done');
        lbl.textContent = 'Copied';
        setTimeout(() => {
          btn.classList.remove('done');
          lbl.textContent = 'Copy link';
        }, 1600);
      } catch (_e) {}
    });

    render(currentData);

    if (!currentData.expired && currentData.status !== 'arrived' && currentData.status !== 'cancelled') {
      pollTimer = setInterval(poll, 15000);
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
