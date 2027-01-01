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
  <link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;700&family=Playfair+Display:wght@700;800&display=swap" rel="stylesheet" />
  <style>
    :root{--paper:#FFF9F7;--surface:#FFFCFA;--ink:#301333;--muted:#705D73;--line:#E7DCE8;--violet:#4720EA}
    *{box-sizing:border-box}
    html,body{margin:0;padding:0;background:var(--paper);color:var(--ink);font-family:'DM Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;-webkit-font-smoothing:antialiased}
    body{min-height:100svh;display:flex;flex-direction:column;justify-content:space-between;padding:24px 20px 32px;max-width:560px;margin:0 auto}
    .topbar{padding-bottom:16px;border-bottom:1px solid var(--line);display:flex;align-items:baseline;gap:12px}
    .brand{font-family:'Playfair Display',Georgia,serif;font-weight:800;font-size:30px;letter-spacing:-0.048em;line-height:1;color:var(--ink)}
    .brand span{color:var(--violet)}
    main{padding:48px 0}
    .card{background:var(--surface);border:1px solid var(--line);border-radius:24px;padding:32px 26px}
    .mark{width:44px;height:44px;border-radius:14px;background:#F4EEF7;border:1px solid var(--line);display:inline-flex;align-items:center;justify-content:center;color:var(--muted);margin-bottom:20px}
    h1{font-family:'Playfair Display',Georgia,serif;font-weight:700;font-size:clamp(30px,6.5vw,40px);line-height:1.08;letter-spacing:-0.032em;margin:0 0 12px;text-wrap:balance}
    p{color:var(--muted);font-size:15px;line-height:1.58;margin:0;max-width:42ch}
    footer{border-top:1px solid var(--line);padding-top:16px;font-size:12.5px;color:var(--muted);display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap}
  </style>
</head>
<body>
  <header class="topbar"><span class="brand">halo<span>.</span></span></header>
  <main>
    <div class="card">
      <div class="mark" aria-hidden="true">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3m-4 4v3"/></svg>
      </div>
      <h1>This link has closed.</h1>
      <p>For privacy, Halo tracking links stop working automatically the moment a trip ends, is revoked, or expires.</p>
    </div>
  </main>
  <footer><span>No location data is stored on this page.</span><span>halo.</span></footer>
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
  <link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;700&family=Playfair+Display:wght@700;800&display=swap" rel="stylesheet" />
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" crossorigin="" />
  <style>
    :root {
      --paper: #FFF9F7;
      --surface: #FFFCFA;
      --ink: #301333;
      --muted: #6E5B72;
      --line: #E7DCE8;
      --line-soft: #F0E9F2;
      --violet: #4720EA;
      --violet-soft: #EEE6FA;
      --violet-text: #4720EA;
      --safe: #167262;
      --safe-soft: #E5F4EE;
      --safe-border: #C3E1D4;
      --amber: #8C4E0B;
      --amber-soft: #FBF1E1;
      --amber-border: #EED4AD;
      --red: #972B33;
      --rose: #F9E7E8;
      --rose-border: #ECC5C8;
      --neutral-soft: #F3EDF6;
    }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      background: var(--paper);
      color: var(--ink);
      font-family: 'DM Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      -webkit-font-smoothing: antialiased;
      text-rendering: optimizeLegibility;
    }
    body {
      min-height: 100svh;
      padding: 18px 18px 34px;
    }
    .shell {
      width: 100%;
      max-width: 600px;
      margin: 0 auto;
      transition: max-width 0.2s ease;
    }
    @media (min-width: 860px) {
      body { padding: 26px 32px 44px; }
      .shell.has-map { max-width: 1040px; }
    }

    /* Header */
    .topbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding-bottom: 16px;
      border-bottom: 1px solid var(--line);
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
      font-size: 30px;
      letter-spacing: -0.048em;
      line-height: 1;
      color: var(--ink);
    }
    .brand .dot { color: var(--violet); }
    .brand-divider {
      width: 1px;
      height: 14px;
      background: var(--line);
      align-self: center;
    }
    .brand-tag {
      font-size: 13px;
      font-weight: 500;
      color: var(--muted);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .topbar-actions {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-shrink: 0;
    }
    .pill-btn {
      appearance: none;
      border: 1px solid var(--line);
      background: var(--surface);
      color: var(--ink);
      border-radius: 999px;
      height: 36px;
      padding: 0 13px;
      font-family: inherit;
      font-size: 12.5px;
      font-weight: 600;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      transition: background-color 0.15s ease, border-color 0.15s ease, opacity 0.15s ease;
    }
    .pill-btn:hover { border-color: #D2C3D8; background: #FFFFFF; }
    .pill-btn:active { opacity: 0.7; }
    .pill-btn.done {
      border-color: var(--safe-border);
      background: var(--safe-soft);
      color: var(--safe);
    }
    .pill-btn svg.spin { animation: spin 0.75s linear infinite; }
    @keyframes spin { to { transform: rotate(360deg); } }

    /* Responsive mobile-first grid:
       On phones, live trips put HEAD -> MAP (above the fold!) -> DETAILS.
       On desktop with a live map, HEAD + DETAILS stack left, MAP sticks right.
       Without a map (updates-only / check-in / arrived), centered 600px single column. */
    .layout {
      display: grid;
      grid-template-columns: 1fr;
      grid-template-areas:
        "head"
        "map"
        "details";
      gap: 20px;
      padding-top: 22px;
      align-items: start;
    }
    .area-head { grid-area: head; min-width: 0; }
    .area-map { grid-area: map; min-width: 0; }
    .area-details { grid-area: details; min-width: 0; }

    @media (min-width: 860px) {
      .layout { padding-top: 32px; gap: 22px; }
      .shell.has-map .layout {
        grid-template-columns: minmax(0, 1.02fr) minmax(400px, 1fr);
        grid-template-rows: auto 1fr;
        grid-template-areas:
          "head map"
          "details map";
        column-gap: 44px;
        row-gap: 0;
      }
      .shell.has-map .area-map { position: sticky; top: 24px; }
    }

    /* Status pill & hero typography */
    .status-row {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 8px;
      margin-bottom: 14px;
    }
    .status-pill {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      padding: 5px 11px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 700;
      letter-spacing: 0.015em;
      background: var(--violet-soft);
      color: var(--violet-text);
    }
    .status-pill.safe { background: var(--safe-soft); color: var(--safe); }
    .status-pill.grace { background: var(--amber-soft); color: var(--amber); }
    .status-pill.overdue { background: var(--rose); color: var(--red); }
    .status-pill.closed { background: var(--neutral-soft); color: var(--muted); }
    .sdot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: currentColor;
      position: relative;
      flex-shrink: 0;
    }
    .status-pill.live .sdot::after {
      content: '';
      position: absolute;
      inset: -4px;
      border-radius: 50%;
      background: currentColor;
      opacity: 0.3;
      animation: pulse 2.2s ease-out infinite;
    }
    @keyframes pulse {
      0% { transform: scale(0.75); opacity: 0.42; }
      100% { transform: scale(2.15); opacity: 0; }
    }
    .meta-chip {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 5px 10px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 600;
      color: var(--muted);
      background: var(--surface);
      border: 1px solid var(--line);
    }
    .meta-chip.warn {
      background: var(--amber-soft);
      border-color: var(--amber-border);
      color: var(--amber);
    }

    .safe-mark {
      width: 44px;
      height: 44px;
      border-radius: 50%;
      background: var(--safe);
      color: #FFFFFF;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      margin-bottom: 14px;
    }
    .hero-title {
      font-family: 'Playfair Display', Georgia, serif;
      font-weight: 700;
      font-size: clamp(32px, 6.2vw, 48px);
      line-height: 1.06;
      letter-spacing: -0.036em;
      margin: 0 0 10px;
      color: var(--ink);
      font-variant-numeric: tabular-nums;
      text-wrap: balance;
    }
    .hero-sub {
      font-size: 15px;
      line-height: 1.52;
      color: var(--muted);
      margin: 0;
      max-width: 46ch;
    }
    .hero-sub strong { color: var(--ink); font-weight: 700; }

    /* Callouts (ETA changed / Overdue guidance) */
    .callout {
      margin-top: 16px;
      border-radius: 16px;
      padding: 13px 15px;
      display: flex;
      align-items: flex-start;
      gap: 11px;
      border: 1px solid var(--line);
      background: var(--surface);
    }
    .callout.eta-shift {
      background: var(--amber-soft);
      border-color: var(--amber-border);
    }
    .callout.overdue {
      background: var(--rose);
      border-color: var(--rose-border);
    }
    .callout-icon {
      flex-shrink: 0;
      margin-top: 1px;
    }
    .callout-body { min-width: 0; }
    .callout-title {
      display: block;
      font-size: 13.5px;
      font-weight: 700;
      color: var(--ink);
      margin-bottom: 2px;
    }
    .callout.eta-shift .callout-title { color: var(--amber); }
    .callout.overdue .callout-title { color: var(--red); }
    .callout-text {
      display: block;
      font-size: 13px;
      line-height: 1.48;
      color: var(--muted);
    }
    .callout.overdue .callout-text { color: #6E2D33; }

    /* Map card */
    .map-card {
      background: var(--surface);
      border: 1px solid var(--line);
      border-radius: 22px;
      overflow: hidden;
      box-shadow: 0 10px 28px rgba(48, 19, 51, 0.05);
    }
    .map-stage {
      position: relative;
      width: 100%;
      height: 295px;
      background: #F1EAF5;
    }
    @media (min-width: 860px) {
      .map-stage { height: 470px; }
    }
    #map { width: 100%; height: 100%; }
    .map-waiting-overlay {
      position: absolute;
      inset: 0;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      text-align: center;
      padding: 24px;
      background: linear-gradient(180deg, rgba(255,249,247,0.88), rgba(244,238,248,0.92));
      gap: 10px;
      z-index: 450;
    }
    .map-waiting-overlay.partial {
      inset: auto 12px 12px 12px;
      border-radius: 14px;
      padding: 11px 14px;
      flex-direction: row;
      text-align: left;
      background: rgba(255, 252, 250, 0.94);
      border: 1px solid var(--line);
      backdrop-filter: blur(8px);
      box-shadow: 0 6px 18px rgba(48, 19, 51, 0.08);
    }
    .waiting-dot {
      width: 10px;
      height: 10px;
      border-radius: 50%;
      background: var(--violet);
      flex-shrink: 0;
      animation: softBlink 1.8s ease-in-out infinite;
    }
    @keyframes softBlink {
      0%, 100% { opacity: 1; transform: scale(1); }
      50% { opacity: 0.4; transform: scale(0.82); }
    }
    .map-waiting-overlay strong {
      font-size: 14px;
      font-weight: 700;
      color: var(--ink);
    }
    .map-waiting-overlay span {
      font-size: 12.5px;
      line-height: 1.45;
      color: var(--muted);
      max-width: 30ch;
    }
    .recenter-btn {
      position: absolute;
      right: 12px;
      bottom: 12px;
      z-index: 500;
      appearance: none;
      border: 1px solid var(--line);
      background: rgba(255, 252, 250, 0.96);
      color: var(--ink);
      border-radius: 999px;
      padding: 7px 12px;
      font-family: inherit;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 5px;
      box-shadow: 0 4px 12px rgba(48, 19, 51, 0.12);
    }
    .recenter-btn:active { opacity: 0.72; }
    .map-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 13px 16px;
      border-top: 1px solid var(--line);
      background: var(--surface);
    }
    .map-bar-meta { min-width: 0; }
    .map-bar-title {
      display: flex;
      align-items: center;
      gap: 7px;
      font-size: 13.5px;
      font-weight: 700;
      color: var(--ink);
    }
    .map-bar-dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: var(--violet);
      flex-shrink: 0;
    }
    .map-bar-dot.stale { background: var(--amber); }
    .map-bar-dot.wait { background: var(--muted); }
    .map-bar-sub {
      display: block;
      font-size: 12px;
      color: var(--muted);
      margin-top: 2px;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .map-open {
      text-decoration: none;
      color: var(--violet);
      font-size: 13px;
      font-weight: 700;
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 8px 13px;
      border-radius: 999px;
      background: var(--violet-soft);
      white-space: nowrap;
      flex-shrink: 0;
      transition: opacity 0.15s ease;
    }
    .map-open:hover { opacity: 0.85; }

    /* Details card — crisp, flat, cohesive rhythm */
    .details-panel {
      display: flex;
      flex-direction: column;
      gap: 18px;
    }
    @media (min-width: 860px) {
      .shell.has-map .details-panel { padding-top: 24px; }
    }
    .progress-card {
      background: var(--surface);
      border: 1px solid var(--line);
      border-radius: 20px;
      padding: 18px 18px 16px;
    }
    .rail-bar {
      position: relative;
      height: 5px;
      background: var(--line-soft);
      border-radius: 999px;
      overflow: visible;
    }
    .rail-fill {
      position: absolute;
      top: 0;
      left: 0;
      height: 100%;
      width: 0%;
      background: var(--violet);
      border-radius: 999px;
      transition: width 0.55s cubic-bezier(0.22, 1, 0.36, 1);
    }
    .rail-fill.safe { background: var(--safe); }
    .rail-fill.grace { background: var(--amber); }
    .rail-fill.overdue { background: var(--red); }
    .rail-knob {
      position: absolute;
      top: 50%;
      left: 0%;
      width: 13px;
      height: 13px;
      border-radius: 50%;
      background: var(--surface);
      border: 3px solid var(--violet);
      transform: translate(-50%, -50%);
      transition: left 0.55s cubic-bezier(0.22, 1, 0.36, 1);
      box-shadow: 0 1px 4px rgba(48, 19, 51, 0.14);
    }
    .rail-knob.safe { border-color: var(--safe); background: var(--safe); }
    .rail-knob.grace { border-color: var(--amber); }
    .rail-knob.overdue { border-color: var(--red); }
    .rail-endpoints {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 16px;
      margin-top: 13px;
    }
    .endpoint {
      min-width: 0;
      max-width: 48%;
    }
    .endpoint.right { text-align: right; }
    .endpoint small {
      display: block;
      font-size: 10.5px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--muted);
      margin-bottom: 2px;
    }
    .endpoint b {
      display: block;
      font-size: 14px;
      font-weight: 700;
      color: var(--ink);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .checkin-meter-head {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 12px;
      margin-bottom: 10px;
    }
    .checkin-meter-head strong {
      font-size: 13.5px;
      font-weight: 700;
      color: var(--ink);
    }
    .checkin-meter-head span {
      font-size: 12.5px;
      font-weight: 600;
      color: var(--muted);
      font-variant-numeric: tabular-nums;
    }

    /* Flat 3-cell ledger */
    .ledger {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      border-top: 1px solid var(--line);
      border-bottom: 1px solid var(--line);
      padding: 15px 0;
      gap: 12px;
    }
    .ledger-cell { min-width: 0; }
    .ledger-cell + .ledger-cell {
      border-left: 1px solid var(--line-soft);
      padding-left: 13px;
    }
    .ledger-label {
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--muted);
      margin-bottom: 4px;
    }
    .ledger-val {
      font-size: 15.5px;
      font-weight: 700;
      color: var(--ink);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    /* Plate & note */
    .vehicle-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 12px 15px;
      background: var(--surface);
      border: 1px solid var(--line);
      border-radius: 14px;
      font-size: 13.5px;
    }
    .vehicle-label {
      color: var(--muted);
      font-weight: 600;
      display: inline-flex;
      align-items: center;
      gap: 7px;
    }
    .plate {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 13px;
      font-weight: 700;
      letter-spacing: 0.07em;
      color: var(--ink);
      background: var(--paper);
      border: 1px solid var(--line);
      border-radius: 7px;
      padding: 3px 9px;
    }
    .note-card {
      margin: 0;
      background: var(--surface);
      border: 1px solid var(--line);
      border-left: 3px solid var(--violet);
      border-radius: 14px;
      padding: 13px 15px;
    }
    .note-card small {
      display: block;
      font-size: 10.5px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--muted);
      margin-bottom: 4px;
    }
    .note-card p {
      margin: 0;
      font-size: 14.5px;
      line-height: 1.5;
      color: var(--ink);
    }

    /* Activity timeline */
    .timeline-card {
      background: var(--surface);
      border: 1px solid var(--line);
      border-radius: 20px;
      padding: 18px 18px 16px;
    }
    .block-kicker {
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--muted);
      margin: 0 0 14px;
    }
    .timeline { display: flex; flex-direction: column; }
    .ev {
      display: grid;
      grid-template-columns: 16px minmax(0, 1fr) auto;
      gap: 11px;
      align-items: start;
      padding-bottom: 14px;
      position: relative;
    }
    .ev:last-child { padding-bottom: 0; }
    .ev-rail {
      display: flex;
      justify-content: center;
      padding-top: 6px;
    }
    .ev-dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: var(--violet);
      flex-shrink: 0;
    }
    .ev-dot.arrived { background: var(--safe); }
    .ev-dot.overdue { background: var(--red); }
    .ev-dot.eta { background: var(--amber); }
    .ev-dot.neutral { background: var(--muted); }
    .ev-stem {
      position: absolute;
      left: 7.5px;
      top: 16px;
      bottom: -2px;
      width: 1px;
      background: var(--line);
    }
    .ev:last-child .ev-stem { display: none; }
    .ev-label {
      font-size: 13.5px;
      font-weight: 500;
      color: var(--ink);
      line-height: 1.38;
    }
    .ev-time {
      font-size: 12px;
      font-weight: 600;
      color: var(--muted);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
      padding-top: 1px;
    }

    /* Updates-only quiet note */
    .privacy-note {
      display: flex;
      align-items: center;
      gap: 9px;
      padding: 11px 14px;
      border-radius: 13px;
      background: #F6F0F9;
      color: var(--muted);
      font-size: 12.5px;
      line-height: 1.45;
    }
    .privacy-note svg { flex-shrink: 0; color: var(--violet); }

    /* Footer */
    .footer {
      margin-top: 30px;
      padding-top: 16px;
      border-top: 1px solid var(--line);
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      gap: 8px 18px;
      font-size: 12px;
      color: var(--muted);
    }
    .footer .offline-warn { color: var(--amber); font-weight: 600; }
    .hidden { display: none !important; }

    /* Leaflet styling tuned to Halo */
    .leaflet-tile-pane { filter: saturate(0.72) contrast(0.96) brightness(1.01); }
    .sender-pin {
      width: 34px;
      height: 34px;
      border-radius: 50%;
      background: #4720EA;
      border: 3px solid #FFFFFF;
      color: #FFFFFF;
      font-family: 'DM Sans', sans-serif;
      font-size: 14px;
      font-weight: 700;
      display: flex;
      align-items: center;
      justify-content: center;
      box-shadow: 0 4px 14px rgba(71, 32, 234, 0.42);
      position: relative;
    }
    .sender-pin::after {
      content: '';
      position: absolute;
      inset: -9px;
      border-radius: 50%;
      border: 2px solid rgba(71, 32, 234, 0.34);
      animation: pinPulse 2.2s ease-out infinite;
    }
    .sender-pin.stale {
      background: #8C4E0B;
      box-shadow: 0 4px 12px rgba(140, 78, 11, 0.35);
    }
    .sender-pin.stale::after { animation: none; opacity: 0; }
    @keyframes pinPulse {
      0% { transform: scale(0.72); opacity: 0.72; }
      100% { transform: scale(1.65); opacity: 0; }
    }
    .halo-tip {
      background: rgba(48, 19, 51, 0.92);
      border: none;
      border-radius: 8px;
      color: #FFFFFF;
      font-family: 'DM Sans', sans-serif;
      font-size: 11px;
      font-weight: 600;
      padding: 4px 8px;
      box-shadow: 0 4px 10px rgba(48, 19, 51, 0.16);
    }
    .halo-tip::before { display: none; }

    @media (max-width: 420px) {
      .brand-divider, .brand-tag { display: none; }
      .ledger { gap: 8px; }
      .ledger-cell + .ledger-cell { padding-left: 10px; }
      .ledger-val { font-size: 14.5px; }
      .pill-btn { padding: 0 11px; font-size: 12px; }
    }
  </style>
</head>
<body>
  <div id="shell" class="shell">
    <header class="topbar">
      <div class="brand-group">
        <span class="brand">halo<span class="dot">.</span></span>
        <span class="brand-divider" aria-hidden="true"></span>
        <span id="brand-tag" class="brand-tag">Trip update</span>
      </div>
      <div class="topbar-actions">
        <button id="copy-btn" class="pill-btn" type="button" aria-label="Copy share link">
          <svg id="copy-icon" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M9 9h10v11H9zM5 15H4V4h11v1"/>
          </svg>
          <span id="copy-label">Copy</span>
        </button>
        <button id="refresh-btn" class="pill-btn" type="button" aria-label="Refresh trip status">
          <svg id="refresh-icon" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M21 12a9 9 0 1 1-2.64-6.36M21 4v5h-5"/>
          </svg>
          <span>Refresh</span>
        </button>
      </div>
    </header>

    <main class="layout">
      <section class="area-head">
        <div class="status-row">
          <div id="status-pill" class="status-pill live">
            <span class="sdot" aria-hidden="true"></span>
            <span id="status-text">Live</span>
          </div>
          <span id="mode-chip" class="meta-chip hidden"></span>
          <span id="distance-chip" class="meta-chip hidden"></span>
          <span id="stale-chip" class="meta-chip warn hidden">Signal delayed</span>
        </div>

        <div id="safe-mark" class="safe-mark hidden" aria-hidden="true">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 4 4L19 6"/></svg>
        </div>

        <h1 id="headline" class="hero-title">—</h1>
        <p id="sub" class="hero-sub">Checking the latest status…</p>

        <div id="eta-callout" class="callout eta-shift hidden">
          <svg class="callout-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#8C4E0B" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 7v5l3 2"/></svg>
          <div class="callout-body">
            <span id="eta-callout-title" class="callout-title">Arrival time updated</span>
            <span id="eta-callout-text" class="callout-text"></span>
          </div>
        </div>

        <div id="overdue-callout" class="callout overdue hidden">
          <svg class="callout-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#972B33" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 2.5 20h19zM12 9v4m0 3h.01"/></svg>
          <div class="callout-body">
            <span id="overdue-title" class="callout-title">Try reaching out directly</span>
            <span id="overdue-text" class="callout-text"></span>
          </div>
        </div>
      </section>

      <aside id="map-section" class="area-map hidden">
        <div class="map-card">
          <div class="map-stage">
            <div id="map"></div>
            <div id="map-waiting" class="map-waiting-overlay hidden">
              <span class="waiting-dot" aria-hidden="true"></span>
              <strong id="wait-title">Waiting for GPS signal</strong>
              <span id="wait-sub">Live location is enabled for this link. The map will update as soon as a reading arrives.</span>
            </div>
            <button id="recenter-btn" class="recenter-btn hidden" type="button">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2v4m0 12v4M2 12h4m12 0h4m-2 0a8 8 0 1 1-16 0 8 8 0 1 1 16 0ZM12 10v4m-2-2h4"/></svg>
              <span>Recenter</span>
            </button>
          </div>
          <div class="map-bar">
            <div class="map-bar-meta">
              <div class="map-bar-title">
                <span id="map-bar-dot" class="map-bar-dot"></span>
                <span id="map-bar-label">Live location</span>
              </div>
              <span id="map-updated" class="map-bar-sub">Waiting for update…</span>
            </div>
            <a id="map-link" class="map-open hidden" href="#" target="_blank" rel="noopener noreferrer">
              <span>Maps</span>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17 17 7M9 7h8v8"/></svg>
            </a>
          </div>
        </div>
      </aside>

      <section class="area-details">
        <div class="details-panel">
          <div id="progress-card" class="progress-card">
            <div id="checkin-meter-head" class="checkin-meter-head hidden">
              <strong>Check-in window</strong>
              <span id="checkin-meter-pct">—</span>
            </div>
            <div class="rail-bar">
              <div id="rail-fill" class="rail-fill"></div>
              <div id="rail-knob" class="rail-knob"></div>
            </div>
            <div id="rail-endpoints" class="rail-endpoints">
              <div class="endpoint">
                <small>From</small>
                <b id="lbl-origin">Start</b>
              </div>
              <div class="endpoint right">
                <small>To</small>
                <b id="lbl-dest">Destination</b>
              </div>
            </div>
          </div>

          <div class="ledger">
            <div class="ledger-cell">
              <div id="first-label" class="ledger-label">Departed</div>
              <div id="started" class="ledger-val">—</div>
            </div>
            <div class="ledger-cell">
              <div id="second-label" class="ledger-label">Expected</div>
              <div id="eta" class="ledger-val">—</div>
            </div>
            <div class="ledger-cell">
              <div id="third-label" class="ledger-label">Deadline</div>
              <div id="third-val" class="ledger-val">—</div>
            </div>
          </div>

          <div id="vehicle-row" class="vehicle-row hidden">
            <span class="vehicle-label">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 11l2-5h10l2 5M3 16v-3a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v3M5 16v2m14-2v2M7 13.5h.01M17 13.5h.01"/></svg>
              Vehicle plate
            </span>
            <span id="plate-val" class="plate"></span>
          </div>

          <figure id="note-card" class="note-card hidden">
            <small id="note-kicker">Note</small>
            <p id="note-text"></p>
          </figure>

          <div id="privacy-note" class="privacy-note hidden">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3m-4 4v3"/></svg>
            <span id="privacy-note-text">Live GPS stays private on this link. Status updates arrive automatically.</span>
          </div>

          <div id="timeline-card" class="timeline-card hidden">
            <h2 class="block-kicker">Activity</h2>
            <div id="timeline" class="timeline"></div>
          </div>
        </div>
      </section>
    </main>

    <footer class="footer">
      <span id="updated-row">No app required · Auto-updates every 15s</span>
      <span id="footer-right">Link expires automatically when the trip ends.</span>
    </footer>
  </div>

  <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js" crossorigin=""></script>
  <script>
    const TOKEN = __TOKEN_JSON__;
    let currentData = __INITIAL_JSON__;
    let lastFetchedAt = Date.now();
    let pollFailed = false;
    let pollTimer = null;
    let tickTimer = null;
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
    let footerTimer = null;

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

    function fmtDistance(lat1, lon1, lat2, lon2) {
      const R = 6371000;
      const toRad = x => (x * Math.PI) / 180;
      const dLat = toRad(lat2 - lat1);
      const dLon = toRad(lon2 - lon1);
      const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
      const meters = 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
      if (meters < 1000) return `~${Math.max(50, Math.round(meters / 10) * 10)} m away`;
      return `~${(meters / 1000).toFixed(1)} km away`;
    }

    function esc(str) {
      const el = document.createElement('div');
      el.textContent = str == null ? '' : String(str);
      return el.innerHTML;
    }

    function clearMap() {
      if (mapInstance) {
        mapInstance.remove();
        mapInstance = null;
      }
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
      const shell = document.getElementById('shell');
      const mapSection = document.getElementById('map-section');
      const waitEl = document.getElementById('map-waiting');
      const waitTitle = document.getElementById('wait-title');
      const waitSub = document.getElementById('wait-sub');
      const mapLink = document.getElementById('map-link');
      const mapBarDot = document.getElementById('map-bar-dot');
      const mapBarLabel = document.getElementById('map-bar-label');
      const mapUpdated = document.getElementById('map-updated');
      const distChip = document.getElementById('distance-chip');
      const staleChip = document.getElementById('stale-chip');

      if (isClosed || !data.include_location) {
        clearMap();
        mapSection.classList.add('hidden');
        shell.classList.remove('has-map');
        distChip.classList.add('hidden');
        staleChip.classList.add('hidden');
        return;
      }

      shell.classList.add('has-map');
      mapSection.classList.remove('hidden');

      const loc = data.location;
      const hasLive = Boolean(loc && typeof loc.latitude === 'number' && typeof loc.longitude === 'number');
      const oCoords = data.origin_coords;
      const dCoords = data.destination_coords;
      const hasAnyRoute = Boolean(oCoords || dCoords);

      if (!hasLive) {
        distChip.classList.add('hidden');
        staleChip.classList.add('hidden');
        mapLink.classList.add('hidden');
        mapBarDot.className = 'map-bar-dot wait';
        mapBarLabel.textContent = 'Waiting for GPS';
        mapUpdated.textContent = 'No location fix yet';
        waitTitle.textContent = `Waiting for ${data.first_name}’s GPS`;
        waitSub.textContent = hasAnyRoute
          ? 'Live pin appears here once a GPS update arrives.'
          : 'Live location is enabled. The map will appear once the first reading arrives.';

        if (hasAnyRoute && typeof L !== 'undefined') {
          const pts = [];
          if (oCoords) pts.push([oCoords.latitude, oCoords.longitude]);
          if (dCoords) pts.push([dCoords.latitude, dCoords.longitude]);
          ensureMap(pts[0]);
          if (oCoords && !originMarker) {
            originMarker = L.circleMarker([oCoords.latitude, oCoords.longitude], {
              radius: 6, color: '#FFFFFF', weight: 2.5, fillColor: '#6E5B72', fillOpacity: 1,
            }).bindTooltip(data.origin_label, { className: 'halo-tip', direction: 'top', offset: [0, -6] }).addTo(mapInstance);
          }
          if (dCoords && !destMarker) {
            destMarker = L.circleMarker([dCoords.latitude, dCoords.longitude], {
              radius: 7, color: '#FFFFFF', weight: 2.5, fillColor: '#167262', fillOpacity: 1,
            }).bindTooltip(data.destination_label, { className: 'halo-tip', direction: 'top', offset: [0, -6] }).addTo(mapInstance);
          }
          if (pts.length === 2 && !remainingLine) {
            remainingLine = L.polyline(pts, { color: '#4720EA', weight: 2.5, opacity: 0.55, dashArray: '6 8' }).addTo(mapInstance);
          }
          lastBoundsPts = pts;
          waitEl.className = 'map-waiting-overlay partial';
          if (!userMovedMap) setTimeout(fitMapToBounds, 30);
        } else {
          waitEl.className = 'map-waiting-overlay';
        }
        return;
      }

      const lat = loc.latitude;
      const lng = loc.longitude;
      const capturedMs = loc.captured_at ? Date.parse(loc.captured_at) : NaN;
      const isStale = Number.isFinite(capturedMs) && (Date.now() - capturedMs > STALE_GPS_MS);

      waitEl.classList.add('hidden');
      mapLink.classList.remove('hidden');
      mapLink.href = `https://maps.google.com/?q=${lat},${lng}`;
      mapBarDot.className = isStale ? 'map-bar-dot stale' : 'map-bar-dot';
      mapBarLabel.textContent = isStale ? 'Last known location' : 'Live location';
      mapUpdated.textContent = Number.isFinite(capturedMs)
        ? `Updated ${fmtTime(loc.captured_at)} · ${fmtAgo(capturedMs)}`
        : 'Live pin active';
      staleChip.classList.toggle('hidden', !isStale);

      if (dCoords) {
        distChip.textContent = fmtDistance(lat, lng, dCoords.latitude, dCoords.longitude);
        distChip.classList.remove('hidden');
      } else {
        distChip.classList.add('hidden');
      }

      if (typeof L === 'undefined') return;
      ensureMap([lat, lng]);

      const pinHtml = `<div class="sender-pin${isStale ? ' stale' : ''}">${esc(data.initial || 'H')}</div>`;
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
            radius: 6, color: '#FFFFFF', weight: 2.5, fillColor: '#6E5B72', fillOpacity: 1,
          }).bindTooltip(data.origin_label, { className: 'halo-tip', direction: 'top', offset: [0, -6] }).addTo(mapInstance);
        }
        if (!travelledLine) {
          travelledLine = L.polyline([o, [lat, lng]], { color: '#4720EA', weight: 3.5, opacity: 0.82 }).addTo(mapInstance);
        } else {
          travelledLine.setLatLngs([o, [lat, lng]]);
        }
      }
      if (dCoords) {
        const d = [dCoords.latitude, dCoords.longitude];
        pts.push(d);
        if (!destMarker) {
          destMarker = L.circleMarker(d, {
            radius: 7, color: '#FFFFFF', weight: 2.5, fillColor: '#167262', fillOpacity: 1,
          }).bindTooltip(data.destination_label, { className: 'halo-tip', direction: 'top', offset: [0, -6] }).addTo(mapInstance);
        }
        if (!remainingLine) {
          remainingLine = L.polyline([[lat, lng], d], { color: '#167262', weight: 2.5, opacity: 0.65, dashArray: '6 8' }).addTo(mapInstance);
        } else {
          remainingLine.setLatLngs([[lat, lng], d]);
        }
      }

      lastBoundsPts = pts;
      if (!userMovedMap) setTimeout(fitMapToBounds, 30);
    }

    function updateFooter() {
      const row = document.getElementById('updated-row');
      if (forceClosed || currentData.expired || currentData.status === 'arrived' || currentData.status === 'cancelled') {
        row.className = '';
        row.textContent = 'Trip ended · No app required';
        return;
      }
      if (pollFailed) {
        row.className = 'offline-warn';
        row.textContent = `Connection lost · showing update from ${fmtAgo(lastFetchedAt)}`;
        return;
      }
      row.className = '';
      row.textContent = `Updated ${fmtAgo(lastFetchedAt)} · Auto-refreshes every 15s`;
    }

    function render(data) {
      const isClosed = forceClosed || data.expired || data.status === 'cancelled' || data.status === 'expired';
      const isArrived = !isClosed && data.status === 'arrived';
      const isCheckin = Boolean(data.is_checkin);

      const brandTag = document.getElementById('brand-tag');
      const statusPill = document.getElementById('status-pill');
      const statusText = document.getElementById('status-text');
      const modeChip = document.getElementById('mode-chip');
      const safeMark = document.getElementById('safe-mark');
      const headline = document.getElementById('headline');
      const sub = document.getElementById('sub');
      const etaCallout = document.getElementById('eta-callout');
      const overdueCallout = document.getElementById('overdue-callout');
      const progressCard = document.getElementById('progress-card');
      const checkinHead = document.getElementById('checkin-meter-head');
      const railEndpoints = document.getElementById('rail-endpoints');
      const railFill = document.getElementById('rail-fill');
      const railKnob = document.getElementById('rail-knob');
      const vehicleRow = document.getElementById('vehicle-row');
      const noteCard = document.getElementById('note-card');
      const privacyNote = document.getElementById('privacy-note');
      const timelineCard = document.getElementById('timeline-card');
      const timeline = document.getElementById('timeline');
      const footerRight = document.getElementById('footer-right');
      const copyBtn = document.getElementById('copy-btn');
      const refreshBtn = document.getElementById('refresh-btn');

      brandTag.textContent = isCheckin
        ? 'Safety check-in'
        : data.include_location && !isClosed
          ? 'Live trip'
          : 'Trip update';

      if (!isCheckin && data.travel_mode_label && !isClosed) {
        modeChip.textContent = data.travel_mode_label;
        modeChip.classList.remove('hidden');
      } else {
        modeChip.classList.add('hidden');
      }

      document.getElementById('first-label').textContent = 'Started';
      document.getElementById('second-label').textContent = isCheckin ? 'Due' : 'Expected';
      document.getElementById('third-label').textContent = 'Deadline';
      document.getElementById('started').textContent = fmtTime(data.started_at);
      document.getElementById('eta').textContent = fmtTime(data.expected_arrival_at);
      document.getElementById('third-val').textContent = fmtTime(data.alert_at);

      document.getElementById('lbl-origin').textContent = data.origin_label;
      document.getElementById('lbl-dest').textContent = data.destination_label;

      const startMs = Date.parse(data.started_at);
      const dueMs = Date.parse(data.expected_arrival_at);
      const alertMs = Date.parse(data.alert_at);
      const now = Date.now();
      const totalSpan = Math.max(1, dueMs - startMs);
      const livePct = isArrived ? 100 : Math.max(4, Math.min(100, Math.round(((now - startMs) / totalSpan) * 100)));
      railFill.style.width = `${livePct}%`;
      railKnob.style.left = `${livePct}%`;

      if (isCheckin) {
        checkinHead.classList.remove('hidden');
        railEndpoints.classList.add('hidden');
        const minsLeft = Math.max(0, Math.ceil((dueMs - now) / 60000));
        document.getElementById('checkin-meter-pct').textContent = isArrived
          ? 'Checked in'
          : now >= dueMs
            ? 'Deadline window'
            : `${minsLeft} min left`;
      } else {
        checkinHead.classList.add('hidden');
        railEndpoints.classList.remove('hidden');
      }

      const etaClock = fmtTime(data.expected_arrival_at);
      const alertClock = fmtTime(data.alert_at);
      const minsLeft = Math.max(0, Math.ceil((dueMs - now) / 60000));
      const events = Array.isArray(data.events) ? data.events : [];
      const latestEtaEvent = [...events].reverse().find(ev => ev.kind === 'eta_updated');

      if (isArrived) {
        document.title = `${data.first_name} arrived safe — halo.`;
        statusPill.className = 'status-pill safe';
        statusText.textContent = isCheckin ? 'Checked in safe' : 'Arrived safe';
        safeMark.classList.remove('hidden');
        headline.textContent = `${data.first_name} ${isCheckin ? 'checked in safe.' : 'arrived safe.'}`;
        sub.innerHTML = isCheckin
          ? `Confirmed safe at <strong>${fmtTime(data.closed_at || data.expected_arrival_at)}</strong>.`
          : `Checked in at <strong>${fmtTime(data.closed_at || data.expected_arrival_at)}</strong> at ${esc(data.destination_label)}.`;
        railFill.className = 'rail-fill safe';
        railKnob.className = 'rail-knob safe';
        etaCallout.classList.add('hidden');
        overdueCallout.classList.add('hidden');
        privacyNote.classList.remove('hidden');
        document.getElementById('privacy-note-text').textContent = 'Live updates and location closed automatically once they arrived safe.';
        footerRight.textContent = 'This Halo link is now closed.';
        refreshBtn.classList.add('hidden');
        copyBtn.classList.add('hidden');
        if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
        if (tickTimer) { clearInterval(tickTimer); tickTimer = null; }
        if (footerTimer) { clearInterval(footerTimer); footerTimer = null; }
      } else if (isClosed) {
        document.title = 'halo. — Link closed';
        statusPill.className = 'status-pill closed';
        statusText.textContent = 'Closed';
        safeMark.classList.add('hidden');
        headline.textContent = 'This link has closed.';
        sub.textContent = 'For privacy, live updates and location data are no longer available.';
        progressCard.classList.add('hidden');
        etaCallout.classList.add('hidden');
        overdueCallout.classList.add('hidden');
        vehicleRow.classList.add('hidden');
        noteCard.classList.add('hidden');
        privacyNote.classList.add('hidden');
        timelineCard.classList.add('hidden');
        footerRight.textContent = 'No location data is stored on this page.';
        refreshBtn.classList.add('hidden');
        copyBtn.classList.add('hidden');
        if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
        if (tickTimer) { clearInterval(tickTimer); tickTimer = null; }
        if (footerTimer) { clearInterval(footerTimer); footerTimer = null; }
        updateMap(data, true);
        updateFooter();
        return;
      } else {
        safeMark.classList.add('hidden');
        progressCard.classList.remove('hidden');
        refreshBtn.classList.remove('hidden');
        copyBtn.classList.remove('hidden');

        if (data.status === 'overdue' || now >= alertMs) {
          document.title = `Overdue — ${data.first_name} · halo.`;
          statusPill.className = 'status-pill overdue live';
          statusText.textContent = 'Overdue';
          headline.textContent = 'Check-in overdue.';
          sub.innerHTML = `${esc(data.first_name)} hasn’t checked in yet. Expected time was <strong>${etaClock}</strong>.`;
          railFill.className = 'rail-fill overdue';
          railKnob.className = 'rail-knob overdue';
          overdueCallout.classList.remove('hidden');
          document.getElementById('overdue-title').textContent = `Try reaching ${data.first_name} directly`;
          document.getElementById('overdue-text').textContent = `The check-in deadline passed at ${alertClock}. Consider calling or messaging them to confirm they’re okay.`;
        } else if (now >= dueMs) {
          document.title = `Arriving shortly — ${data.first_name} · halo.`;
          statusPill.className = 'status-pill grace live';
          statusText.textContent = 'Grace period';
          headline.textContent = isCheckin ? 'Check-in due now.' : 'Arriving shortly.';
          sub.innerHTML = `Expected at <strong>${etaClock}</strong>. Deadline is <strong>${alertClock}</strong>.`;
          railFill.className = 'rail-fill grace';
          railKnob.className = 'rail-knob grace';
          overdueCallout.classList.add('hidden');
        } else {
          document.title = isCheckin
            ? `${data.first_name}’s check-in · halo.`
            : `${data.first_name} to ${data.destination_label} · halo.`;
          statusPill.className = 'status-pill live';
          statusText.textContent = isCheckin ? 'Check-in active' : 'On the way';
          headline.textContent = isCheckin
            ? `Check-in by ${etaClock}.`
            : `${data.destination_label} by ${etaClock}.`;
          sub.innerHTML = isCheckin
            ? `<strong>${esc(data.first_name)}</strong> will confirm safe in about <strong>${minsLeft} min</strong>.`
            : minsLeft > 0
              ? `<strong>${esc(data.first_name)}</strong> is on the way · about <strong>${minsLeft} min</strong> left.`
              : `<strong>${esc(data.first_name)}</strong> is arriving now.`;
          railFill.className = 'rail-fill';
          railKnob.className = 'rail-knob';
          overdueCallout.classList.add('hidden');
        }

        if (latestEtaEvent && latestEtaEvent.new_eta) {
          etaCallout.classList.remove('hidden');
          document.getElementById('eta-callout-title').textContent = `Updated to ${fmtTime(latestEtaEvent.new_eta)}`;
          document.getElementById('eta-callout-text').textContent = `${data.first_name} updated this time at ${fmtTime(latestEtaEvent.at)}.`;
        } else {
          etaCallout.classList.add('hidden');
        }

        if (!data.include_location) {
          privacyNote.classList.remove('hidden');
          document.getElementById('privacy-note-text').textContent = 'Live GPS stays private on this link. You’ll still see status and safe arrival updates automatically.';
        } else {
          privacyNote.classList.add('hidden');
        }
        footerRight.textContent = 'Link expires automatically when the trip ends.';
      }

      if (data.vehicle_plate) {
        vehicleRow.classList.remove('hidden');
        document.getElementById('plate-val').textContent = data.vehicle_plate;
      } else {
        vehicleRow.classList.add('hidden');
      }

      if (data.note) {
        noteCard.classList.remove('hidden');
        document.getElementById('note-kicker').textContent = isCheckin ? 'Check-in note' : `Note from ${data.first_name}`;
        document.getElementById('note-text').textContent = data.note;
      } else {
        noteCard.classList.add('hidden');
      }

      updateMap(data, isClosed || isArrived);

      if (events.length) {
        timelineCard.classList.remove('hidden');
        timeline.innerHTML = events.map(ev => {
          const dotCls = ev.kind === 'arrived'
            ? 'ev-dot arrived'
            : ev.kind === 'overdue'
              ? 'ev-dot overdue'
              : ev.kind === 'eta_updated'
                ? 'ev-dot eta'
                : ev.kind === 'cancelled'
                  ? 'ev-dot neutral'
                  : 'ev-dot';
          const extra = ev.kind === 'eta_updated' && ev.new_eta ? ` · ${fmtTime(ev.new_eta)}` : '';
          return `<div class="ev"><div class="ev-rail"><span class="${dotCls}"></span></div><span class="ev-stem" aria-hidden="true"></span><div class="ev-label">${esc(ev.label + extra)}</div><div class="ev-time">${fmtTime(ev.at)}</div></div>`;
        }).join('');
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
      const label = document.getElementById('copy-label');
      try {
        await navigator.clipboard.writeText(window.location.href);
        btn.classList.add('done');
        label.textContent = 'Copied';
        setTimeout(() => {
          btn.classList.remove('done');
          label.textContent = 'Copy';
        }, 1800);
      } catch (_e) {
        // Clipboard unavailable in restricted webview.
      }
    });

    render(currentData);

    if (!currentData.expired && currentData.status !== 'arrived' && currentData.status !== 'cancelled') {
      pollTimer = setInterval(poll, 15000);
      tickTimer = setInterval(() => {
        if (forceClosed || currentData.expired || currentData.status === 'arrived' || currentData.status === 'cancelled') return;
        render(currentData);
      }, 30000);
      footerTimer = setInterval(updateFooter, 5000);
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
    first_name = html.escape(initial["first_name"])
    dest = html.escape(initial["destination_label"])
    if initial["is_checkin"]:
        og_title = f"halo. · {first_name}'s safety check-in"
        og_desc = "Live check-in status on Halo. No app required — link closes automatically once they confirm safe."
    else:
        og_title = f"halo. · {first_name}'s trip to {dest}"
        og_desc = html.escape(
            f"Live trip status from {initial['origin_label']} to {initial['destination_label']}. Link closes automatically on arrival."
        )

    page = (
        _SHARE_PAGE_TEMPLATE
        .replace("__OG_TITLE__", og_title)
        .replace("__OG_DESC__", og_desc)
        .replace("__PAGE_TITLE__", og_title)
        .replace("__TOKEN_JSON__", token_json)
        .replace("__INITIAL_JSON__", initial_json)
    )
    return _apply_privacy_headers(HttpResponse(page))
