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
  <link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=Playfair+Display:wght@700;800&display=swap" rel="stylesheet" />
  <style>
    :root{--paper:#FFF9F7;--surface:#FFFCFA;--ink:#2D1232;--muted:#6D5A73;--line:#E7DCE8;--violet:#4720EA}
    *{box-sizing:border-box}
    html,body{margin:0;padding:0;background:radial-gradient(ellipse 85% 320px at 50% -40px,#EFE4FA 0%,rgba(255,249,247,0) 75%),var(--paper);color:var(--ink);font-family:'DM Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;-webkit-font-smoothing:antialiased}
    body{min-height:100svh;display:flex;flex-direction:column;justify-content:space-between;padding:24px 20px 32px;max-width:520px;margin:0 auto}
    .topbar{padding-bottom:16px}
    .brand{font-family:'Playfair Display',Georgia,serif;font-weight:800;font-size:30px;letter-spacing:-0.048em;line-height:1;color:var(--ink)}
    .brand span{color:var(--violet)}
    main{padding:24px 0}
    .card{background:#F5EFF9;border:1px solid #E3D7EE;border-radius:28px;padding:34px 26px;text-align:center}
    .mark{width:50px;height:50px;border-radius:50%;background:#FFFFFF;border:1px solid #E2D5EC;display:inline-flex;align-items:center;justify-content:center;color:var(--muted);margin-bottom:18px;box-shadow:0 4px 16px rgba(45,18,50,0.06)}
    h1{font-family:'Playfair Display',Georgia,serif;font-weight:700;font-size:clamp(30px,7vw,38px);line-height:1.08;letter-spacing:-0.032em;margin:0 0 12px;text-wrap:balance}
    p{color:var(--muted);font-size:15px;line-height:1.58;margin:0 auto;max-width:34ch}
    footer{border-top:1px solid var(--line);padding-top:16px;font-size:12px;color:var(--muted);display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap}
  </style>
</head>
<body>
  <header class="topbar"><span class="brand">halo<span>.</span></span></header>
  <main>
    <div class="card">
      <div class="mark" aria-hidden="true">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3m-4 4v3"/></svg>
      </div>
      <h1>This link has closed.</h1>
      <p>For privacy, Halo tracking links close automatically the moment a trip ends, is revoked, or expires.</p>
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
  <link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=Playfair+Display:wght@700;800&display=swap" rel="stylesheet" />
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" crossorigin="" />
  <style>
    :root {
      --paper: #FFF9F7;
      --surface: #FFFFFF;
      --ink: #21193D;
      --ink-soft: #4E4366;
      --muted: #766B8A;
      --line: #ECE5F3;
      --line-strong: #DFD5EA;
      --violet: #4720EA;
      --violet-soft: #EEE8FC;
      --violet-text: #4320BD;
      --safe: #167262;
      --safe-deep: #114B3F;
      --safe-soft: #E9F6EF;
      --safe-border: #C3E4D4;
      --amber: #9A5509;
      --amber-soft: #FFF2DC;
      --amber-border: #F1D5A7;
      --red: #AE301D;
      --rose-soft: #FCEEEB;
      --rose-border: #F0C4BC;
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
    body {
      background:
        radial-gradient(ellipse 95% 260px at 50% -30px, #F1E8FB 0%, rgba(255, 249, 247, 0) 76%),
        var(--paper);
    }
    body.tone-safe {
      background:
        radial-gradient(ellipse 95% 280px at 50% -30px, #DFF3E8 0%, rgba(255, 249, 247, 0) 76%),
        var(--paper);
    }
    body.tone-overdue {
      background:
        radial-gradient(ellipse 95% 260px at 50% -30px, #F9DFDA 0%, rgba(255, 249, 247, 0) 76%),
        var(--paper);
    }

    .shell {
      width: 100%;
      max-width: 520px;
      margin: 0 auto;
      min-height: 100svh;
      display: flex;
      flex-direction: column;
    }

    /* Top bar — sits cleanly over ivory OR floats over map on mobile */
    .topbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 18px 20px 10px;
      position: relative;
      z-index: 600;
    }
    .shell.has-map .topbar {
      position: absolute;
      top: 0;
      left: 0;
      right: 0;
      max-width: 520px;
      margin: 0 auto;
      padding: 14px 16px;
      pointer-events: none;
    }
    .shell.has-map .topbar > * { pointer-events: auto; }
    .brand {
      font-family: 'Playfair Display', Georgia, serif;
      font-weight: 800;
      font-size: 28px;
      letter-spacing: -0.05em;
      line-height: 1;
      color: var(--ink);
    }
    .brand .dot { color: var(--violet); }
    .shell.has-map .brand {
      font-size: 22px;
      padding: 8px 14px 9px;
      border-radius: 999px;
      background: rgba(255, 252, 250, 0.94);
      border: 1px solid rgba(236, 229, 243, 0.95);
      backdrop-filter: blur(10px);
      box-shadow: 0 4px 14px rgba(33, 25, 61, 0.1);
    }
    .topbar-actions {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .icon-btn {
      appearance: none;
      width: 38px;
      height: 38px;
      border-radius: 50%;
      border: 1px solid var(--line);
      background: rgba(255, 255, 255, 0.94);
      color: var(--ink);
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      backdrop-filter: blur(8px);
      box-shadow: 0 3px 10px rgba(33, 25, 61, 0.08);
      transition: transform 0.12s ease, background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease;
    }
    .icon-btn:hover { background: #FFFFFF; border-color: var(--line-strong); }
    .icon-btn:active { transform: scale(0.94); }
    .icon-btn.done {
      background: var(--safe-soft);
      border-color: var(--safe-border);
      color: var(--safe);
    }
    .icon-btn svg.spin { animation: spin 0.72s linear infinite; }
    @keyframes spin { to { transform: rotate(360deg); } }

    /* Layout: mobile stacks Map -> Overlapping Ivory Sheet */
    .layout {
      flex: 1;
      display: flex;
      flex-direction: column;
    }
    .map-col {
      order: 1;
      min-width: 0;
    }
    .main-col {
      order: 2;
      flex: 1;
      display: flex;
      flex-direction: column;
      gap: 16px;
      padding: 8px 20px 28px;
      min-width: 0;
    }
    .shell.has-map .main-col {
      position: relative;
      z-index: 480;
      margin-top: -24px;
      border-top-left-radius: 28px;
      border-top-right-radius: 28px;
      background: var(--paper);
      padding: 20px 20px 28px;
      box-shadow: 0 -8px 28px rgba(33, 25, 61, 0.07);
    }

    @media (min-width: 900px) {
      .shell { padding: 20px 28px 36px; }
      .shell.has-map { max-width: 1020px; }
      .shell.has-map .topbar {
        position: static;
        max-width: none;
        padding: 4px 0 20px;
        pointer-events: auto;
      }
      .shell.has-map .brand {
        font-size: 30px;
        padding: 0;
        background: transparent;
        border: none;
        box-shadow: none;
        backdrop-filter: none;
      }
      .shell.has-map .layout {
        display: grid;
        grid-template-columns: minmax(0, 440px) minmax(0, 1fr);
        column-gap: 32px;
        align-items: start;
      }
      .shell.has-map .main-col {
        order: 1;
        margin-top: 0;
        border-radius: 0;
        background: transparent;
        padding: 4px 0 24px;
        box-shadow: none;
      }
      .shell.has-map .map-col {
        order: 2;
        position: sticky;
        top: 24px;
      }
    }

    /* Map hero stage */
    .map-card {
      background: #EFEAF8;
      overflow: hidden;
    }
    .map-stage {
      position: relative;
      width: 100%;
      height: 330px;
      background: #EFEAF8;
    }
    @media (min-width: 900px) {
      .map-card {
        background: #FFFFFF;
        border: 1px solid var(--line);
        border-radius: 26px;
        box-shadow: 0 18px 40px -22px rgba(33, 25, 61, 0.16);
      }
      .map-stage { height: 500px; }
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
      padding: 24px 24px 44px;
      background: linear-gradient(180deg, rgba(255,249,247,0.88), rgba(238,232,252,0.92));
      gap: 6px;
      z-index: 450;
    }
    .map-waiting-overlay.partial {
      inset: auto 14px 36px 14px;
      border-radius: 16px;
      padding: 10px 14px;
      flex-direction: row;
      text-align: left;
      background: rgba(255, 252, 250, 0.95);
      border: 1px solid var(--line);
      backdrop-filter: blur(8px);
      box-shadow: 0 6px 18px rgba(33, 25, 61, 0.08);
    }
    @media (min-width: 900px) {
      .map-waiting-overlay.partial { inset: auto 14px 14px 14px; }
    }
    .waiting-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: var(--violet);
      flex-shrink: 0;
      animation: softBlink 1.8s ease-in-out infinite;
    }
    @keyframes softBlink {
      0%, 100% { opacity: 1; transform: scale(1); }
      50% { opacity: 0.4; transform: scale(0.8); }
    }
    .map-waiting-overlay strong { font-size: 13px; font-weight: 700; color: var(--ink); }
    .map-waiting-overlay span { font-size: 12px; line-height: 1.4; color: var(--muted); }

    .map-float-bottom {
      position: absolute;
      left: 14px;
      right: 14px;
      bottom: 36px;
      z-index: 500;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      pointer-events: none;
    }
    @media (min-width: 900px) {
      .map-float-bottom { bottom: 14px; }
    }
    .map-float-bottom > * { pointer-events: auto; }
    .map-pill {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      padding: 7px 12px;
      border-radius: 999px;
      background: rgba(255, 252, 250, 0.95);
      border: 1px solid rgba(236, 229, 243, 0.95);
      backdrop-filter: blur(8px);
      font-size: 12px;
      font-weight: 600;
      color: var(--ink);
      box-shadow: 0 4px 14px rgba(33, 25, 61, 0.1);
      max-width: 72%;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .map-bar-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--violet); flex-shrink: 0; }
    .map-bar-dot.stale { background: var(--amber); }
    .map-bar-dot.wait { background: var(--muted); }
    .map-controls {
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }
    .map-chip-btn {
      appearance: none;
      text-decoration: none;
      border: 1px solid rgba(236, 229, 243, 0.95);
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
      box-shadow: 0 4px 14px rgba(33, 25, 61, 0.1);
    }
    .map-chip-btn.accent { color: var(--violet); }

    /* ─── Editorial Hero (Open on Warm Ivory, matching LiveJourney.tsx) ─── */
    .hero-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
    }
    .status-pill {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      min-height: 29px;
      padding: 0 11px;
      border-radius: 999px;
      background: var(--violet-soft);
      color: var(--violet-text);
      font-size: 12px;
      font-weight: 700;
      white-space: nowrap;
    }
    .status-pill.safe { background: var(--safe-soft); color: var(--safe); }
    .status-pill.grace { background: var(--amber-soft); color: var(--amber); }
    .status-pill.overdue { background: var(--rose-soft); color: var(--red); }
    .status-pill.closed { background: #F0EAF5; color: var(--muted); }
    .sdot {
      width: 6.5px;
      height: 6.5px;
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
      opacity: 0.4;
      animation: pulse 2.2s ease-out infinite;
    }
    @keyframes pulse {
      0% { transform: scale(0.7); opacity: 0.45; }
      100% { transform: scale(2.1); opacity: 0; }
    }

    .sender-chip {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      padding: 4px 10px 4px 4px;
      border-radius: 999px;
      background: #FFFFFF;
      border: 1px solid var(--line);
      min-width: 0;
      max-width: 58%;
    }
    .avatar-disc {
      width: 24px;
      height: 24px;
      border-radius: 50%;
      background: var(--ink);
      color: #FFFFFF;
      font-family: 'Playfair Display', Georgia, serif;
      font-size: 12px;
      font-weight: 700;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .avatar-disc.safe { background: var(--safe); }
    .avatar-disc.overdue { background: var(--red); }
    .sender-chip-text {
      font-size: 12.5px;
      font-weight: 600;
      color: var(--ink);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    /* Big editorial Playfair metric */
    .hero-metric {
      display: flex;
      flex-direction: column;
      gap: 6px;
      padding-top: 2px;
    }
    .metric-row {
      display: flex;
      align-items: baseline;
      flex-wrap: wrap;
      gap: 4px 10px;
    }
    .hero-display {
      font-family: 'Playfair Display', Georgia, serif;
      font-weight: 700;
      font-size: clamp(44px, 12.5vw, 54px);
      line-height: 1.02;
      letter-spacing: -0.035em;
      color: var(--ink);
      font-variant-numeric: tabular-nums;
      margin: 0;
    }
    .hero-display.headline {
      font-size: clamp(34px, 9.5vw, 44px);
      line-height: 1.06;
    }
    .hero-dest {
      font-size: 15.5px;
      font-weight: 500;
      color: var(--muted);
    }
    .hero-sub {
      margin: 0;
      font-size: 14px;
      line-height: 1.48;
      color: var(--ink-soft);
    }
    .hero-sub strong { color: var(--ink); font-weight: 700; }

    /* Signature Halo 3-Stop Timeline (mirrors JourneyTimeline in LiveJourney.tsx) */
    .halo-timeline {
      display: flex;
      flex-direction: column;
      gap: 5px;
      padding: 4px 0 2px;
    }
    .tl-bar {
      position: relative;
      height: 18px;
      display: flex;
      align-items: center;
    }
    .tl-seg-main {
      position: relative;
      flex: 1;
      height: 3px;
      background: #DCD3EF;
      border-radius: 999px;
    }
    .tl-seg-fill {
      position: absolute;
      left: 0;
      top: 0;
      bottom: 0;
      width: 0%;
      background: var(--violet);
      border-radius: 999px;
      transition: width 0.6s cubic-bezier(0.22, 1, 0.36, 1);
    }
    .tl-seg-grace {
      flex: 1;
      height: 2px;
      background: repeating-linear-gradient(
        90deg,
        #B9610A 0px,
        #B9610A 4px,
        transparent 4px,
        transparent 7px
      );
    }
    .tl-node {
      width: 11px;
      height: 11px;
      border-radius: 50%;
      flex-shrink: 0;
      position: relative;
      z-index: 2;
    }
    .tl-node.start { background: var(--violet); }
    .tl-node.due { background: var(--paper); border: 2px solid var(--violet); }
    .tl-node.alert { background: var(--paper); border: 2px solid #B9610A; }
    .tl-cursor {
      position: absolute;
      top: 50%;
      left: 0%;
      width: 12px;
      height: 12px;
      border-radius: 50%;
      background: var(--paper);
      border: 2.5px solid var(--violet);
      transform: translate(-50%, -50%);
      z-index: 3;
      transition: left 0.6s cubic-bezier(0.22, 1, 0.36, 1);
    }
    .tl-cursor::after {
      content: '';
      position: absolute;
      inset: -6px;
      border-radius: 50%;
      background: var(--violet);
      opacity: 0.28;
      animation: pulse 2.2s ease-out infinite;
    }
    .halo-timeline.safe .tl-seg-fill,
    .halo-timeline.safe .tl-node.start { background: var(--safe); }
    .halo-timeline.safe .tl-node.due { background: var(--safe); border-color: var(--safe); }
    .halo-timeline.safe .tl-seg-grace { background: #C8E6D7; }
    .halo-timeline.safe .tl-node.alert { border-color: #9ACBB3; }
    .halo-timeline.overdue .tl-seg-fill,
    .halo-timeline.overdue .tl-node.start { background: var(--red); }
    .halo-timeline.overdue .tl-node.due,
    .halo-timeline.overdue .tl-node.alert { border-color: var(--red); }
    .tl-times {
      display: grid;
      grid-template-columns: 1fr 1fr 1fr;
      gap: 6px;
    }
    .tl-col { display: flex; flex-direction: column; gap: 1px; }
    .tl-col.mid { text-align: center; }
    .tl-col.end { text-align: right; }
    .tl-label { font-size: 11px; color: var(--muted); }
    .tl-val { font-size: 13px; font-weight: 700; color: var(--ink); font-variant-numeric: tabular-nums; }
    .tl-val.amber { color: var(--amber); }

    /* Clean White Hairline Route Card (matches sharingCard in LiveJourney.tsx) */
    .route-card {
      background: #FFFFFF;
      border: 1px solid var(--line);
      border-radius: 18px;
      overflow: hidden;
    }
    .route-stops {
      padding: 14px 16px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .stop-row {
      display: flex;
      align-items: center;
      gap: 12px;
      min-width: 0;
    }
    .stop-mark {
      width: 18px;
      display: flex;
      justify-content: center;
      flex-shrink: 0;
    }
    .stop-dot-origin {
      width: 9px;
      height: 9px;
      border-radius: 50%;
      border: 2.5px solid var(--ink);
      background: #FFFFFF;
    }
    .stop-dot-dest {
      width: 10px;
      height: 10px;
      border-radius: 50%;
      background: var(--violet);
      box-shadow: 0 0 0 3px var(--violet-soft);
    }
    .stop-dot-dest.safe { background: var(--safe); box-shadow: 0 0 0 3px var(--safe-soft); }
    .stop-copy {
      flex: 1;
      min-width: 0;
    }
    .stop-kicker {
      display: block;
      font-size: 11px;
      color: var(--muted);
      line-height: 1.2;
    }
    .stop-name {
      display: block;
      font-size: 14.5px;
      font-weight: 700;
      color: var(--ink);
      line-height: 1.3;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .stop-time {
      font-size: 12.5px;
      font-weight: 600;
      color: var(--muted);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .route-divider {
      height: 1px;
      background: #F3EDF8;
      margin: 0 16px;
    }
    .route-meta-row {
      padding: 11px 16px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      flex-wrap: wrap;
      background: #FFFEFE;
    }
    .privacy-inline {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 12.5px;
      font-weight: 500;
      color: var(--muted);
    }
    .privacy-dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: var(--violet);
    }
    .plate {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 12px;
      font-weight: 700;
      letter-spacing: 0.08em;
      color: var(--ink);
      background: #F7F2FB;
      border: 1px solid #DFD3EC;
      border-radius: 7px;
      padding: 3px 9px;
    }

    /* Callouts (ETA shift / Overdue guidance) */
    .callout {
      border-radius: 16px;
      padding: 13px 15px;
      display: flex;
      align-items: flex-start;
      gap: 10px;
      border: 1px solid var(--line);
      background: #FFFFFF;
    }
    .callout.eta-shift { background: var(--amber-soft); border-color: var(--amber-border); }
    .callout.overdue { background: var(--rose-soft); border-color: var(--rose-border); }
    .callout-icon { flex-shrink: 0; margin-top: 2px; }
    .callout-title { display: block; font-size: 13.5px; font-weight: 700; margin-bottom: 2px; color: var(--ink); }
    .callout.eta-shift .callout-title { color: var(--amber); }
    .callout.overdue .callout-title { color: var(--red); }
    .callout-text { display: block; font-size: 13px; line-height: 1.45; color: var(--ink-soft); }

    .note-card {
      margin: 0;
      background: #FFFFFF;
      border: 1px solid var(--line);
      border-left: 3px solid var(--violet);
      border-radius: 16px;
      padding: 13px 15px;
    }
    .note-card small {
      display: block;
      font-size: 10.5px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.07em;
      color: var(--muted);
      margin-bottom: 3px;
    }
    .note-card p { margin: 0; font-size: 14px; line-height: 1.48; color: var(--ink); }

    /* Open-canvas Activity timeline */
    .timeline-section {
      padding: 14px 2px 0;
      border-top: 1px solid var(--line);
    }
    .kicker {
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.09em;
      text-transform: uppercase;
      color: var(--muted);
      margin: 0 0 12px;
    }
    .timeline { display: flex; flex-direction: column; }
    .ev {
      display: grid;
      grid-template-columns: 16px minmax(0, 1fr) auto;
      gap: 10px;
      align-items: start;
      padding-bottom: 13px;
      position: relative;
    }
    .ev:last-child { padding-bottom: 0; }
    .ev-rail { display: flex; justify-content: center; padding-top: 5px; }
    .ev-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: var(--violet);
      box-shadow: 0 0 0 3px #EFE7FB;
      flex-shrink: 0;
    }
    .ev-dot.arrived { background: var(--safe); box-shadow: 0 0 0 3px #E2F3EA; }
    .ev-dot.overdue { background: var(--red); box-shadow: 0 0 0 3px #F8E3E5; }
    .ev-dot.eta { background: var(--amber); box-shadow: 0 0 0 3px #FAEDD8; }
    .ev-dot.neutral { background: var(--muted); box-shadow: 0 0 0 3px #EFE9F2; }
    .ev-stem {
      position: absolute;
      left: 7.5px;
      top: 16px;
      bottom: -2px;
      width: 1.5px;
      background: var(--line);
    }
    .ev:last-child .ev-stem { display: none; }
    .ev-label { font-size: 13.5px; font-weight: 600; color: var(--ink); line-height: 1.35; }
    .ev-time {
      font-size: 12px;
      font-weight: 600;
      color: var(--muted);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
      padding-top: 1px;
    }

    /* Closed card */
    .closed-card {
      background: #FFFFFF;
      border: 1px solid var(--line);
      border-radius: 24px;
      padding: 32px 24px;
      text-align: center;
      margin-top: 16px;
    }
    .closed-mark {
      width: 48px;
      height: 48px;
      border-radius: 50%;
      background: var(--violet-soft);
      color: var(--violet);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      margin-bottom: 14px;
    }

    /* Footer */
    .footer {
      margin-top: auto;
      padding: 14px 20px 24px;
      border-top: 1px solid var(--line);
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 6px 14px;
      font-size: 12px;
      color: var(--muted);
    }
    @media (min-width: 900px) {
      .footer { padding: 16px 0 0; }
    }
    .footer .offline-warn { color: var(--amber); font-weight: 600; }
    .hidden { display: none !important; }

    /* Leaflet Halo styling */
    .leaflet-tile-pane { filter: saturate(0.72) contrast(0.96) brightness(1.02); }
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
    .sender-pin.stale { background: #9A5509; box-shadow: 0 4px 12px rgba(154, 85, 9, 0.35); }
    .sender-pin.stale::after { animation: none; opacity: 0; }
    @keyframes pinPulse {
      0% { transform: scale(0.72); opacity: 0.72; }
      100% { transform: scale(1.65); opacity: 0; }
    }
    .halo-tip {
      background: rgba(33, 25, 61, 0.92);
      border: none;
      border-radius: 8px;
      color: #FFFFFF;
      font-family: 'DM Sans', sans-serif;
      font-size: 11px;
      font-weight: 600;
      padding: 4px 8px;
      box-shadow: 0 4px 10px rgba(33, 25, 61, 0.16);
    }
    .halo-tip::before { display: none; }
  </style>
</head>
<body>
  <div id="shell" class="shell">
    <header class="topbar">
      <span class="brand">halo<span class="dot">.</span></span>
      <div class="topbar-actions">
        <button id="copy-btn" class="icon-btn" type="button" aria-label="Copy link" title="Copy link">
          <svg id="copy-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M9 9h10v11H9zM5 15H4V4h11v1"/>
          </svg>
        </button>
        <button id="refresh-btn" class="icon-btn" type="button" aria-label="Refresh status" title="Refresh status">
          <svg id="refresh-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M21 12a9 9 0 1 1-2.64-6.36M21 4v5h-5"/>
          </svg>
        </button>
      </div>
    </header>

    <main class="layout">
      <!-- Interactive Map Stage (top hero on mobile, right column on desktop) -->
      <aside id="map-col" class="map-col hidden">
        <div class="map-card">
          <div class="map-stage">
            <div id="map"></div>
            <div id="map-waiting" class="map-waiting-overlay hidden">
              <span class="waiting-dot" aria-hidden="true"></span>
              <strong id="wait-title">Waiting for GPS signal</strong>
              <span id="wait-sub">The live pin will appear as soon as a reading arrives.</span>
            </div>
            <div id="map-float-bottom" class="map-float-bottom">
              <div class="map-pill">
                <span id="map-bar-dot" class="map-bar-dot"></span>
                <span id="map-bar-label">Live location</span>
              </div>
              <div class="map-controls">
                <button id="recenter-btn" class="map-chip-btn hidden" type="button">Recenter</button>
                <a id="map-link" class="map-chip-btn accent hidden" href="#" target="_blank" rel="noopener noreferrer">
                  <span>Maps</span>
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17 17 7M9 7h8v8"/></svg>
                </a>
              </div>
            </div>
          </div>
        </div>
      </aside>

      <!-- Main Editorial Sheet -->
      <div class="main-col">
        <div id="active-content">
          <div style="display:flex;flex-direction:column;gap:16px">
            <div class="hero-head">
              <div id="status-pill" class="status-pill live">
                <span class="sdot" aria-hidden="true"></span>
                <span id="status-text">In progress</span>
              </div>
              <div class="sender-chip">
                <div id="avatar-disc" class="avatar-disc" aria-hidden="true">H</div>
                <span id="sender-chip-text" class="sender-chip-text">—</span>
              </div>
            </div>

            <div class="hero-metric">
              <div class="metric-row">
                <h1 id="hero-display" class="hero-display">—</h1>
                <span id="hero-dest" class="hero-dest"></span>
              </div>
              <p id="hero-sub" class="hero-sub">Checking latest status…</p>
            </div>

            <!-- Signature Halo 3-Stop Timeline -->
            <div id="halo-timeline" class="halo-timeline">
              <div class="tl-bar">
                <span class="tl-node start" aria-hidden="true"></span>
                <div class="tl-seg-main">
                  <div id="tl-fill" class="tl-seg-fill"></div>
                  <span id="tl-cursor" class="tl-cursor" aria-hidden="true"></span>
                </div>
                <span class="tl-node due" aria-hidden="true"></span>
                <div class="tl-seg-grace"></div>
                <span class="tl-node alert" aria-hidden="true"></span>
              </div>
              <div class="tl-times">
                <div class="tl-col">
                  <span class="tl-label">Left</span>
                  <span id="tl-start" class="tl-val">—</span>
                </div>
                <div class="tl-col mid">
                  <span id="tl-due-label" class="tl-label">Due</span>
                  <span id="tl-due" class="tl-val">—</span>
                </div>
                <div class="tl-col end">
                  <span class="tl-label">Halo alerts</span>
                  <span id="tl-alert" class="tl-val amber">—</span>
                </div>
              </div>
            </div>

            <!-- Clean Route & Privacy Card -->
            <section id="route-card" class="route-card">
              <div id="route-stops" class="route-stops">
                <div class="stop-row">
                  <div class="stop-mark"><span class="stop-dot-origin"></span></div>
                  <div class="stop-copy">
                    <span class="stop-kicker">From</span>
                    <span id="lbl-origin" class="stop-name">Start</span>
                  </div>
                  <span id="time-origin" class="stop-time">—</span>
                </div>
                <div class="stop-row">
                  <div class="stop-mark"><span id="dest-dot" class="stop-dot-dest"></span></div>
                  <div class="stop-copy">
                    <span class="stop-kicker">To</span>
                    <span id="lbl-dest" class="stop-name">Destination</span>
                  </div>
                  <span id="time-dest" class="stop-time">—</span>
                </div>
              </div>
              <div id="route-divider" class="route-divider"></div>
              <div class="route-meta-row">
                <span id="privacy-inline" class="privacy-inline">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3m-4 4v3"/></svg>
                  <span>Live location stays private</span>
                </span>
                <span id="plate-val" class="plate hidden"></span>
              </div>
            </section>

            <!-- Dynamic Callouts -->
            <div id="eta-callout" class="callout eta-shift hidden">
              <svg class="callout-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#9A5509" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 7v5l3 2"/></svg>
              <div>
                <span id="eta-callout-title" class="callout-title">Time updated</span>
                <span id="eta-callout-text" class="callout-text"></span>
              </div>
            </div>

            <div id="overdue-callout" class="callout overdue hidden">
              <svg class="callout-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#AE301D" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 2.5 20h19zM12 9v4m0 3h.01"/></svg>
              <div>
                <span id="overdue-title" class="callout-title">Try reaching out directly</span>
                <span id="overdue-text" class="callout-text"></span>
              </div>
            </div>

            <figure id="note-card" class="note-card hidden">
              <small id="note-kicker">Note</small>
              <p id="note-text"></p>
            </figure>

            <section id="timeline-section" class="timeline-section hidden">
              <h2 class="kicker">Activity</h2>
              <div id="timeline" class="timeline"></div>
            </section>
          </div>
        </div>

        <!-- Clean Closed State -->
        <section id="closed-content" class="closed-card hidden">
          <div class="closed-mark" aria-hidden="true">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3m-4 4v3"/></svg>
          </div>
          <h1 class="hero-display headline" style="margin-bottom:10px">This link has closed.</h1>
          <p class="hero-sub" style="max-width:34ch;margin:0 auto">For privacy, Halo links close automatically once a trip ends, is revoked, or expires.</p>
        </section>
      </div>
    </main>

    <footer class="footer">
      <span id="updated-row">Auto-updates every 15s</span>
      <span id="footer-right">Closes automatically on arrival</span>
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
    let footerTimer = null;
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

    const STALE_GPS_MS = 180000;
    const COPY_ICON = '<path d="M9 9h10v11H9zM5 15H4V4h11v1"/>';
    const CHECK_ICON = '<path d="m5 12 4 4L19 6"/>';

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
      const mapCol = document.getElementById('map-col');
      const waitEl = document.getElementById('map-waiting');
      const waitTitle = document.getElementById('wait-title');
      const waitSub = document.getElementById('wait-sub');
      const mapLink = document.getElementById('map-link');
      const mapBarDot = document.getElementById('map-bar-dot');
      const mapBarLabel = document.getElementById('map-bar-label');

      if (isClosed || !data.include_location) {
        clearMap();
        mapCol.classList.add('hidden');
        shell.classList.remove('has-map');
        return null;
      }

      shell.classList.add('has-map');
      mapCol.classList.remove('hidden');

      const loc = data.location;
      const hasLive = Boolean(loc && typeof loc.latitude === 'number' && typeof loc.longitude === 'number');
      const oCoords = data.origin_coords;
      const dCoords = data.destination_coords;
      const hasAnyRoute = Boolean(oCoords || dCoords);

      if (!hasLive) {
        mapLink.classList.add('hidden');
        mapBarDot.className = 'map-bar-dot wait';
        mapBarLabel.textContent = 'Waiting for GPS…';
        waitTitle.textContent = `Waiting for ${data.first_name}’s GPS`;
        waitSub.textContent = hasAnyRoute
          ? 'Live pin appears once a GPS reading arrives.'
          : 'Live location is on. Map updates automatically.';

        if (hasAnyRoute && typeof L !== 'undefined') {
          const pts = [];
          if (oCoords) pts.push([oCoords.latitude, oCoords.longitude]);
          if (dCoords) pts.push([dCoords.latitude, dCoords.longitude]);
          ensureMap(pts[0]);
          if (oCoords && !originMarker) {
            originMarker = L.circleMarker([oCoords.latitude, oCoords.longitude], {
              radius: 6, color: '#FFFFFF', weight: 2.5, fillColor: '#21193D', fillOpacity: 1,
            }).bindTooltip(data.origin_label, { className: 'halo-tip', direction: 'top', offset: [0, -6] }).addTo(mapInstance);
          }
          if (dCoords && !destMarker) {
            destMarker = L.circleMarker([dCoords.latitude, dCoords.longitude], {
              radius: 7, color: '#FFFFFF', weight: 2.5, fillColor: '#167262', fillOpacity: 1,
            }).bindTooltip(data.destination_label, { className: 'halo-tip', direction: 'top', offset: [0, -6] }).addTo(mapInstance);
          }
          if (pts.length === 2 && !remainingLine) {
            remainingLine = L.polyline(pts, { color: '#4720EA', weight: 3, opacity: 0.5, dashArray: '6 8' }).addTo(mapInstance);
          }
          lastBoundsPts = pts;
          waitEl.className = 'map-waiting-overlay partial';
          if (!userMovedMap) setTimeout(fitMapToBounds, 30);
        } else {
          waitEl.className = 'map-waiting-overlay';
        }
        return null;
      }

      const lat = loc.latitude;
      const lng = loc.longitude;
      const capturedMs = loc.captured_at ? Date.parse(loc.captured_at) : NaN;
      const isStale = Number.isFinite(capturedMs) && (Date.now() - capturedMs > STALE_GPS_MS);
      const distLabel = dCoords ? fmtDistance(lat, lng, dCoords.latitude, dCoords.longitude) : null;

      waitEl.classList.add('hidden');
      mapLink.classList.remove('hidden');
      mapLink.href = `https://maps.google.com/?q=${lat},${lng}`;
      mapBarDot.className = isStale ? 'map-bar-dot stale' : 'map-bar-dot';
      mapBarLabel.textContent = isStale
        ? `Signal delayed · ${Number.isFinite(capturedMs) ? fmtAgo(capturedMs) : 'updating'}`
        : distLabel
          ? `Live · ${distLabel}`
          : Number.isFinite(capturedMs)
            ? `Live · ${fmtAgo(capturedMs)}`
            : 'Live location';

      if (typeof L !== 'undefined') {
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
              radius: 6, color: '#FFFFFF', weight: 2.5, fillColor: '#21193D', fillOpacity: 1,
            }).bindTooltip(data.origin_label, { className: 'halo-tip', direction: 'top', offset: [0, -6] }).addTo(mapInstance);
          }
          if (!travelledLine) {
            travelledLine = L.polyline([o, [lat, lng]], { color: '#4720EA', weight: 4, opacity: 0.88 }).addTo(mapInstance);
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
            remainingLine = L.polyline([[lat, lng], d], { color: '#167262', weight: 3, opacity: 0.65, dashArray: '6 8' }).addTo(mapInstance);
          } else {
            remainingLine.setLatLngs([[lat, lng], d]);
          }
        }
        lastBoundsPts = pts;
        if (!userMovedMap) setTimeout(fitMapToBounds, 30);
      }
      return { isStale, distLabel };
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
        row.textContent = `Offline · last update ${fmtAgo(lastFetchedAt)}`;
        return;
      }
      row.className = '';
      row.textContent = `Updated ${fmtAgo(lastFetchedAt)} · Auto-refreshes`;
    }

    function render(data) {
      const isClosed = forceClosed || data.expired || data.status === 'cancelled' || data.status === 'expired';
      const isArrived = !isClosed && data.status === 'arrived';
      const isCheckin = Boolean(data.is_checkin);

      const activeContent = document.getElementById('active-content');
      const closedContent = document.getElementById('closed-content');
      const statusPill = document.getElementById('status-pill');
      const statusText = document.getElementById('status-text');
      const avatarDisc = document.getElementById('avatar-disc');
      const senderChipText = document.getElementById('sender-chip-text');
      const heroDisplay = document.getElementById('hero-display');
      const heroDest = document.getElementById('hero-dest');
      const heroSub = document.getElementById('hero-sub');
      const haloTimeline = document.getElementById('halo-timeline');
      const tlFill = document.getElementById('tl-fill');
      const tlCursor = document.getElementById('tl-cursor');
      const routeStops = document.getElementById('route-stops');
      const routeDivider = document.getElementById('route-divider');
      const destDot = document.getElementById('dest-dot');
      const privacyInline = document.getElementById('privacy-inline');
      const plateVal = document.getElementById('plate-val');
      const etaCallout = document.getElementById('eta-callout');
      const overdueCallout = document.getElementById('overdue-callout');
      const noteCard = document.getElementById('note-card');
      const timelineSection = document.getElementById('timeline-section');
      const timeline = document.getElementById('timeline');
      const footerRight = document.getElementById('footer-right');
      const copyBtn = document.getElementById('copy-btn');
      const refreshBtn = document.getElementById('refresh-btn');

      const mapMeta = updateMap(data, isClosed || isArrived);
      document.body.className = isArrived ? 'tone-safe' : (!isClosed && data.status === 'overdue') ? 'tone-overdue' : '';

      if (isClosed) {
        document.title = 'halo. — Link closed';
        activeContent.classList.add('hidden');
        closedContent.classList.remove('hidden');
        footerRight.textContent = 'No location data stored';
        refreshBtn.classList.add('hidden');
        copyBtn.classList.add('hidden');
        if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
        if (tickTimer) { clearInterval(tickTimer); tickTimer = null; }
        if (footerTimer) { clearInterval(footerTimer); footerTimer = null; }
        updateFooter();
        return;
      }

      activeContent.classList.remove('hidden');
      closedContent.classList.add('hidden');

      avatarDisc.textContent = data.initial || 'H';
      avatarDisc.className = isArrived ? 'avatar-disc safe' : data.status === 'overdue' ? 'avatar-disc overdue' : 'avatar-disc';
      senderChipText.textContent = data.travel_mode_label
        ? `${data.first_name} · ${data.travel_mode_label}`
        : data.first_name;

      const startMs = Date.parse(data.started_at);
      const dueMs = Date.parse(data.expected_arrival_at);
      const alertMs = Date.parse(data.alert_at);
      const now = Date.now();
      const totalSpan = Math.max(1, dueMs - startMs);
      const rawPct = isArrived ? 100 : Math.max(0, Math.min(100, Math.round(((now - startMs) / totalSpan) * 100)));
      tlFill.style.width = `${rawPct}%`;
      if (isArrived || rawPct <= 4 || rawPct >= 96) {
        tlCursor.classList.add('hidden');
      } else {
        tlCursor.classList.remove('hidden');
        tlCursor.style.left = `${rawPct}%`;
      }

      const etaClock = fmtTime(data.expected_arrival_at);
      const startClock = fmtTime(data.started_at);
      const alertClock = fmtTime(data.alert_at);
      const minsLeft = Math.max(0, Math.ceil((dueMs - now) / 60000));
      const events = Array.isArray(data.events) ? data.events : [];
      const latestEtaEvent = [...events].reverse().find(ev => ev.kind === 'eta_updated');

      document.getElementById('tl-start').textContent = startClock;
      document.getElementById('tl-due').textContent = isArrived ? fmtTime(data.closed_at || data.expected_arrival_at) : etaClock;
      document.getElementById('tl-due-label').textContent = isArrived ? 'Arrived' : 'Due';
      document.getElementById('tl-alert').textContent = alertClock;

      document.getElementById('lbl-origin').textContent = data.origin_label;
      document.getElementById('lbl-dest').textContent = data.destination_label;
      document.getElementById('time-origin').textContent = startClock;
      document.getElementById('time-dest').textContent = isArrived ? fmtTime(data.closed_at || data.expected_arrival_at) : etaClock;
      destDot.className = isArrived ? 'stop-dot-dest safe' : 'stop-dot-dest';

      if (isCheckin) {
        routeStops.classList.add('hidden');
        routeDivider.classList.add('hidden');
      } else {
        routeStops.classList.remove('hidden');
        routeDivider.classList.remove('hidden');
      }

      if (data.include_location && !isArrived) {
        const label = mapMeta && mapMeta.distLabel
          ? `Live location on · ${mapMeta.distLabel}`
          : mapMeta && mapMeta.isStale
            ? 'Live location on · signal delayed'
            : 'Live location on';
        privacyInline.innerHTML = '<span class="privacy-dot" aria-hidden="true"></span><span>' + esc(label) + '</span>';
      } else {
        privacyInline.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3m-4 4v3"/></svg><span>Live location stays private</span>';
      }

      if (data.vehicle_plate) {
        plateVal.classList.remove('hidden');
        plateVal.textContent = data.vehicle_plate;
      } else {
        plateVal.classList.add('hidden');
      }

      if (isArrived) {
        document.title = `${data.first_name} arrived safe — halo.`;
        statusPill.className = 'status-pill safe';
        statusText.textContent = 'Arrived safe';
        haloTimeline.className = 'halo-timeline safe';
        heroDisplay.className = 'hero-display headline';
        heroDisplay.textContent = `${data.first_name} ${isCheckin ? 'checked in safe.' : 'arrived safe.'}`;
        heroDest.textContent = '';
        heroSub.innerHTML = `Confirmed at <strong>${fmtTime(data.closed_at || data.expected_arrival_at)}</strong>.`;
        etaCallout.classList.add('hidden');
        overdueCallout.classList.add('hidden');
        footerRight.textContent = 'This link is now closed';
        refreshBtn.classList.add('hidden');
        copyBtn.classList.add('hidden');
        if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
        if (tickTimer) { clearInterval(tickTimer); tickTimer = null; }
        if (footerTimer) { clearInterval(footerTimer); footerTimer = null; }
      } else {
        refreshBtn.classList.remove('hidden');
        copyBtn.classList.remove('hidden');
        footerRight.textContent = 'Closes automatically on arrival';

        if (data.status === 'overdue' || now >= alertMs) {
          document.title = `Overdue — ${data.first_name} · halo.`;
          statusPill.className = 'status-pill overdue live';
          statusText.textContent = 'Check-in overdue';
          haloTimeline.className = 'halo-timeline overdue';
          heroDisplay.className = 'hero-display headline';
          heroDisplay.textContent = 'Check-in overdue.';
          heroDest.textContent = '';
          heroSub.innerHTML = `Expected by <strong>${etaClock}</strong> · deadline passed at <strong>${alertClock}</strong>.`;
          overdueCallout.classList.remove('hidden');
          document.getElementById('overdue-title').textContent = `Try reaching ${data.first_name} directly`;
          document.getElementById('overdue-text').textContent = 'Consider calling or messaging them to confirm they’re okay.';
        } else if (now >= dueMs) {
          document.title = `Arriving shortly — ${data.first_name} · halo.`;
          statusPill.className = 'status-pill grace live';
          statusText.textContent = 'Grace period';
          haloTimeline.className = 'halo-timeline';
          heroDisplay.className = 'hero-display headline';
          heroDisplay.textContent = 'Check-in due';
          heroDest.textContent = '';
          heroSub.innerHTML = `Waiting for <strong>${esc(data.first_name)}</strong> to confirm safe by <strong>${alertClock}</strong>.`;
          overdueCallout.classList.add('hidden');
        } else {
          document.title = isCheckin
            ? `${data.first_name}’s check-in · halo.`
            : `${data.first_name} to ${data.destination_label} · halo.`;
          statusPill.className = 'status-pill live';
          statusText.textContent = isCheckin ? 'Check-in active' : 'In progress';
          haloTimeline.className = 'halo-timeline';
          heroDisplay.className = 'hero-display';
          heroDisplay.textContent = minsLeft > 0 ? `${minsLeft} min` : 'Arriving';
          heroDest.textContent = isCheckin ? 'to check-in' : `to ${data.destination_label}`;
          heroSub.innerHTML = `Expected by <strong>${etaClock}</strong> · Halo alerts at <strong>${alertClock}</strong>.`;
          overdueCallout.classList.add('hidden');
        }

        if (latestEtaEvent && latestEtaEvent.new_eta) {
          etaCallout.classList.remove('hidden');
          document.getElementById('eta-callout-title').textContent = `Arrival updated to ${fmtTime(latestEtaEvent.new_eta)}`;
          document.getElementById('eta-callout-text').textContent = `${data.first_name} adjusted this at ${fmtTime(latestEtaEvent.at)}.`;
        } else {
          etaCallout.classList.add('hidden');
        }
      }

      if (data.note) {
        noteCard.classList.remove('hidden');
        document.getElementById('note-kicker').textContent = isCheckin ? 'Check-in note' : `Note from ${data.first_name}`;
        document.getElementById('note-text').textContent = data.note;
      } else {
        noteCard.classList.add('hidden');
      }

      if (events.length) {
        timelineSection.classList.remove('hidden');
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
        timelineSection.classList.add('hidden');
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
      const icon = document.getElementById('copy-icon');
      try {
        await navigator.clipboard.writeText(window.location.href);
        btn.classList.add('done');
        icon.innerHTML = CHECK_ICON;
        setTimeout(() => {
          btn.classList.remove('done');
          icon.innerHTML = COPY_ICON;
        }, 1600);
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
