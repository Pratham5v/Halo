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
  <meta name="theme-color" content="#1D1233" />
  <title>halo. — Link closed</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=Playfair+Display:wght@700;800&display=swap" rel="stylesheet" />
  <style>
    :root{--paper:#FFF9F7;--ink:#26102B;--muted:#6D5A73;--violet:#6B46FF}
    *{box-sizing:border-box}
    html,body{margin:0;padding:0;min-height:100svh;background:linear-gradient(165deg,#1A102E 0%,#281647 55%,#1A112D 100%);color:#FFF;font-family:'DM Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;-webkit-font-smoothing:antialiased}
    body{display:flex;flex-direction:column;justify-content:space-between;padding:28px 24px 36px;max-width:480px;margin:0 auto;position:relative;overflow:hidden}
    .halo-bg{position:fixed;inset:0;pointer-events:none;opacity:.5}
    .brand{font-family:'Playfair Display',Georgia,serif;font-weight:800;font-size:30px;letter-spacing:-0.05em;line-height:1;position:relative;z-index:1}
    .brand span{color:#9E86FF}
    main{text-align:center;position:relative;z-index:1;padding:36px 0}
    .crest{width:64px;height:64px;border-radius:50%;background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.16);display:inline-flex;align-items:center;justify-content:center;color:#E7DCFA;margin-bottom:22px;backdrop-filter:blur(10px)}
    h1{font-family:'Playfair Display',Georgia,serif;font-weight:700;font-size:clamp(34px,8vw,44px);line-height:1.05;letter-spacing:-0.035em;margin:0 0 14px;text-wrap:balance}
    p{color:rgba(238,229,252,.78);font-size:15.5px;line-height:1.6;margin:0 auto;max-width:34ch}
    footer{position:relative;z-index:1;border-top:1px solid rgba(255,255,255,.12);padding-top:16px;font-size:12px;color:rgba(224,212,242,.62);display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap}
  </style>
</head>
<body>
  <svg class="halo-bg" viewBox="0 0 400 700" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <circle cx="200" cy="310" r="110" fill="none" stroke="rgba(167,139,250,0.16)" stroke-width="1"/>
    <circle cx="200" cy="310" r="185" fill="none" stroke="rgba(167,139,250,0.1)" stroke-width="1"/>
    <circle cx="200" cy="310" r="270" fill="none" stroke="rgba(167,139,250,0.06)" stroke-width="1"/>
  </svg>
  <header class="brand">halo<span>.</span></header>
  <main>
    <div class="crest" aria-hidden="true">
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3m-4 4v3"/></svg>
    </div>
    <h1>This link has closed.</h1>
    <p>For privacy, Halo tracking links close automatically the moment a trip ends, is revoked, or expires.</p>
  </main>
  <footer><span>No location data is stored.</span><span>halo.</span></footer>
</body>
</html>"""


_SHARE_PAGE_TEMPLATE = """<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover" />
  <meta name="robots" content="noindex,nofollow" />
  <meta id="theme-meta" name="theme-color" content="#1D1233" />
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
      --card: #FFFFFF;
      --ink: #240E2A;
      --ink-soft: #563F5D;
      --muted: #76627C;
      --line: #E8DDE9;
      --violet: #4720EA;
      --violet-bright: #9E86FF;
      --safe: #167262;
      --safe-bright: #5EE0BA;
      --amber: #A65A0A;
      --amber-bright: #F4B96A;
      --red: #A32630;
      --red-bright: #FF8C8C;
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

    /* Full-bleed responsive stage */
    .app-shell {
      min-height: 100svh;
      display: flex;
      flex-direction: column;
      background: var(--paper);
    }

    /* ─── Atmospheric Deep-Plum Halo Hero Banner ─── */
    .hero-band {
      position: relative;
      overflow: hidden;
      background:
        radial-gradient(ellipse 90% 90% at 50% -10%, rgba(126, 86, 255, 0.34) 0%, rgba(126, 86, 255, 0) 68%),
        linear-gradient(170deg, #170E29 0%, #241443 58%, #1C1034 100%);
      color: #FFFFFF;
      padding: max(18px, env(safe-area-inset-top)) 20px 64px;
      transition: background 0.35s ease;
    }
    .app-shell.state-safe .hero-band {
      background:
        radial-gradient(ellipse 90% 90% at 50% -10%, rgba(62, 198, 158, 0.28) 0%, rgba(62, 198, 158, 0) 68%),
        linear-gradient(170deg, #0B2E26 0%, #12483C 60%, #0E372E 100%);
    }
    .app-shell.state-grace .hero-band {
      background:
        radial-gradient(ellipse 90% 90% at 50% -10%, rgba(244, 179, 80, 0.26) 0%, rgba(244, 179, 80, 0) 68%),
        linear-gradient(170deg, #2A190C 0%, #3E2613 60%, #2C1A0C 100%);
    }
    .app-shell.state-overdue .hero-band {
      background:
        radial-gradient(ellipse 90% 90% at 50% -10%, rgba(255, 108, 108, 0.28) 0%, rgba(255, 108, 108, 0) 68%),
        linear-gradient(170deg, #2E0D14 0%, #4A1620 60%, #320F16 100%);
    }
    .app-shell.state-closed .hero-band {
      background: linear-gradient(170deg, #23182E 0%, #30223E 100%);
      padding-bottom: 48px;
    }

    /* Concentric Halo rings SVG atmosphere */
    .hero-rings {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      pointer-events: none;
      opacity: 0.72;
    }
    .ring-pulse {
      transform-origin: center;
      animation: haloBreath 5.5s ease-in-out infinite;
    }
    @keyframes haloBreath {
      0%, 100% { opacity: 0.35; }
      50% { opacity: 0.78; }
    }

    .hero-inner {
      position: relative;
      z-index: 2;
      max-width: 520px;
      margin: 0 auto;
    }
    @media (min-width: 900px) {
      .hero-band { padding: 26px 32px 76px; }
      .app-shell.has-map .hero-inner { max-width: 1040px; }
    }

    /* Minimal translucent topbar */
    .topbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      margin-bottom: 24px;
    }
    .brand-group {
      display: flex;
      align-items: baseline;
      gap: 10px;
    }
    .brand {
      font-family: 'Playfair Display', Georgia, serif;
      font-weight: 800;
      font-size: 30px;
      letter-spacing: -0.05em;
      line-height: 1;
      color: #FFFFFF;
    }
    .brand .dot { color: var(--violet-bright); }
    .app-shell.state-safe .brand .dot { color: var(--safe-bright); }
    .app-shell.state-grace .brand .dot { color: var(--amber-bright); }
    .app-shell.state-overdue .brand .dot { color: var(--red-bright); }

    .status-chip {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      padding: 6px 12px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.12);
      border: 1px solid rgba(255, 255, 255, 0.18);
      color: #FFFFFF;
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      backdrop-filter: blur(10px);
    }
    .status-dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: var(--violet-bright);
      position: relative;
      flex-shrink: 0;
    }
    .app-shell.state-safe .status-dot { background: var(--safe-bright); }
    .app-shell.state-grace .status-dot { background: var(--amber-bright); }
    .app-shell.state-overdue .status-dot { background: var(--red-bright); }
    .app-shell.state-closed .status-dot { background: rgba(255,255,255,0.5); }
    .status-chip.live .status-dot::after {
      content: '';
      position: absolute;
      inset: -4px;
      border-radius: 50%;
      background: inherit;
      opacity: 0.55;
      animation: dotPulse 2s ease-out infinite;
    }
    @keyframes dotPulse {
      0% { transform: scale(0.7); opacity: 0.65; }
      100% { transform: scale(2.4); opacity: 0; }
    }
    .topbar-right {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .glass-btn {
      appearance: none;
      width: 38px;
      height: 38px;
      border-radius: 50%;
      border: 1px solid rgba(255, 255, 255, 0.18);
      background: rgba(255, 255, 255, 0.09);
      color: #FFFFFF;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      backdrop-filter: blur(10px);
      transition: background-color 0.15s ease, transform 0.12s ease;
    }
    .glass-btn:hover { background: rgba(255, 255, 255, 0.16); }
    .glass-btn:active { transform: scale(0.93); }
    .glass-btn.done {
      background: rgba(94, 224, 186, 0.22);
      border-color: rgba(94, 224, 186, 0.5);
      color: var(--safe-bright);
    }
    .glass-btn svg.spin { animation: spin 0.7s linear infinite; }
    @keyframes spin { to { transform: rotate(360deg); } }

    /* Hero centerpiece layout */
    .hero-main {
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
      gap: 10px;
      padding: 6px 0 4px;
    }
    @media (min-width: 900px) {
      .app-shell.has-map .hero-main {
        align-items: flex-start;
        text-align: left;
      }
      .app-shell.has-map .hero-identity { justify-content: flex-start; }
      .app-shell.has-map .clock-row { justify-content: flex-start; }
      .app-shell.has-map .hero-sub { margin: 0; }
    }

    .hero-identity {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 10px;
      margin-bottom: 6px;
    }
    .hero-avatar {
      width: 36px;
      height: 36px;
      border-radius: 50%;
      background: linear-gradient(145deg, #8B6BFF, #4720EA);
      border: 2px solid rgba(255, 255, 255, 0.85);
      color: #FFFFFF;
      font-family: 'Playfair Display', Georgia, serif;
      font-weight: 700;
      font-size: 16px;
      display: flex;
      align-items: center;
      justify-content: center;
      box-shadow: 0 0 0 4px rgba(158, 134, 255, 0.22);
    }
    .app-shell.state-safe .hero-avatar {
      background: linear-gradient(145deg, #32B892, #167262);
      box-shadow: 0 0 0 4px rgba(94, 224, 186, 0.22);
    }
    .app-shell.state-overdue .hero-avatar {
      background: linear-gradient(145deg, #E04B4B, #972B33);
      box-shadow: 0 0 0 4px rgba(255, 140, 140, 0.24);
    }
    .identity-text {
      font-size: 15px;
      font-weight: 600;
      color: rgba(255, 255, 255, 0.94);
    }
    .identity-sep {
      color: rgba(255, 255, 255, 0.35);
      font-weight: 400;
    }
    .identity-mode {
      font-size: 13.5px;
      font-weight: 500;
      color: rgba(232, 222, 248, 0.78);
    }

    .safe-burst {
      width: 68px;
      height: 68px;
      border-radius: 50%;
      background: rgba(94, 224, 186, 0.16);
      border: 1px solid rgba(94, 224, 186, 0.42);
      display: flex;
      align-items: center;
      justify-content: center;
      margin: 4px 0 6px;
      box-shadow: 0 0 0 10px rgba(94, 224, 186, 0.08);
    }
    .safe-burst-core {
      width: 48px;
      height: 48px;
      border-radius: 50%;
      background: #1DB38B;
      color: #FFFFFF;
      display: flex;
      align-items: center;
      justify-content: center;
    }

    .hero-kicker {
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      color: #C7B6F5;
      margin: 0;
    }
    .app-shell.state-safe .hero-kicker { color: #9DEFD5; }
    .app-shell.state-grace .hero-kicker { color: #F7CE90; }
    .app-shell.state-overdue .hero-kicker { color: #FFB3B3; }
    .app-shell.state-closed .hero-kicker { color: rgba(255,255,255,0.55); }

    .clock-row {
      display: flex;
      align-items: baseline;
      justify-content: center;
      flex-wrap: wrap;
      gap: 12px;
      margin-top: 2px;
    }
    .hero-clock {
      font-family: 'Playfair Display', Georgia, serif;
      font-weight: 700;
      font-size: clamp(56px, 15vw, 72px);
      line-height: 0.96;
      letter-spacing: -0.042em;
      color: #FFFFFF;
      font-variant-numeric: tabular-nums;
      margin: 0;
    }
    .hero-headline {
      font-family: 'Playfair Display', Georgia, serif;
      font-weight: 700;
      font-size: clamp(34px, 9vw, 46px);
      line-height: 1.05;
      letter-spacing: -0.036em;
      color: #FFFFFF;
      margin: 0;
      text-wrap: balance;
    }
    .countdown-chip {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 7px 14px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.14);
      border: 1px solid rgba(255, 255, 255, 0.24);
      color: #FFFFFF;
      font-size: 13.5px;
      font-weight: 700;
      font-variant-numeric: tabular-nums;
      backdrop-filter: blur(8px);
    }
    .countdown-chip .tick-dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: var(--violet-bright);
      animation: softBlink 1.5s ease-in-out infinite;
    }
    .app-shell.state-grace .countdown-chip .tick-dot { background: var(--amber-bright); }
    @keyframes softBlink {
      0%, 100% { opacity: 1; }
      50% { opacity: 0.35; }
    }

    .hero-sub {
      margin: 4px auto 0;
      font-size: 14.5px;
      line-height: 1.5;
      color: rgba(236, 228, 250, 0.8);
      max-width: 38ch;
    }
    .hero-sub strong { color: #FFFFFF; font-weight: 700; }

    /* ─── Overlapping Main Sheet ─── */
    .body-wrap {
      position: relative;
      z-index: 3;
      width: 100%;
      max-width: 520px;
      margin: -42px auto 0;
      padding: 0 16px 38px;
      flex: 1;
      display: flex;
      flex-direction: column;
      gap: 16px;
    }
    @media (min-width: 900px) {
      .body-wrap { padding: 0 24px 48px; }
      .app-shell.has-map .body-wrap {
        max-width: 1040px;
        margin-top: -54px;
        display: grid;
        grid-template-columns: minmax(0, 440px) minmax(0, 1fr);
        column-gap: 28px;
        align-items: start;
      }
      .app-shell.has-map .map-slot {
        position: sticky;
        top: 24px;
      }
    }
    .stack-col {
      display: flex;
      flex-direction: column;
      gap: 15px;
      min-width: 0;
    }
    .map-slot { min-width: 0; }

    /* Floating Route Ticket Card (overlaps dark hero!) */
    .ticket-card {
      background: var(--card);
      border-radius: 24px;
      border: 1px solid #EBE1EE;
      overflow: hidden;
      box-shadow:
        0 20px 44px -20px rgba(27, 17, 46, 0.22),
        0 4px 12px rgba(27, 17, 46, 0.05);
    }
    /* Subtle abstract editorial route strip when live GPS is private (purely decorative, clearly labeled) */
    .route-visual {
      padding: 20px 20px 18px;
      background:
        radial-gradient(circle at 12% 30%, rgba(71, 32, 234, 0.05) 0%, transparent 45%),
        radial-gradient(circle at 88% 70%, rgba(22, 114, 98, 0.06) 0%, transparent 45%),
        linear-gradient(180deg, #FAF6FE 0%, #FFFFFF 100%);
      border-bottom: 1px dashed #E7DDEC;
    }
    .app-shell.state-safe .route-visual {
      background: linear-gradient(180deg, #F0FAF4 0%, #FFFFFF 100%);
      border-bottom-color: #CFE6D9;
    }
    .app-shell.state-overdue .route-visual {
      background: linear-gradient(180deg, #FCF2F3 0%, #FFFFFF 100%);
      border-bottom-color: #ECCBD0;
    }
    .track-stage {
      position: relative;
      height: 36px;
      display: flex;
      align-items: center;
      margin-bottom: 14px;
    }
    .track-rail {
      position: relative;
      width: 100%;
      height: 5px;
      border-radius: 999px;
      background: repeating-linear-gradient(
        90deg,
        #DFD3EC 0px,
        #DFD3EC 6px,
        transparent 6px,
        transparent 12px
      );
    }
    .app-shell.state-safe .track-rail { background: #C2E2D1; }
    .app-shell.state-grace .track-rail { background: #EFD9B6; }
    .app-shell.state-overdue .track-rail { background: #EDC9CD; }
    .track-fill {
      position: absolute;
      left: 0;
      top: 0;
      height: 100%;
      width: 10%;
      border-radius: 999px;
      background: linear-gradient(90deg, #6E49FF, #4720EA);
      transition: width 0.7s cubic-bezier(0.22, 1, 0.36, 1);
    }
    .app-shell.state-safe .track-fill { background: var(--safe); }
    .app-shell.state-grace .track-fill { background: #C97A18; }
    .app-shell.state-overdue .track-fill { background: var(--red); }

    .node-start {
      position: absolute;
      left: 0;
      top: 50%;
      width: 12px;
      height: 12px;
      border-radius: 50%;
      background: var(--ink);
      border: 2.5px solid #FFFFFF;
      transform: translate(-15%, -50%);
      box-shadow: 0 2px 6px rgba(36, 14, 42, 0.25);
      z-index: 2;
    }
    .node-end {
      position: absolute;
      right: 0;
      top: 50%;
      width: 14px;
      height: 14px;
      border-radius: 50%;
      background: #FFFFFF;
      border: 3px solid var(--safe);
      transform: translate(15%, -50%);
      z-index: 2;
    }
    .app-shell.state-safe .node-end { background: var(--safe); }
    .node-mover {
      position: absolute;
      left: 14%;
      top: 50%;
      width: 34px;
      height: 34px;
      border-radius: 50%;
      background: var(--violet);
      color: #FFFFFF;
      border: 3px solid #FFFFFF;
      display: flex;
      align-items: center;
      justify-content: center;
      transform: translate(-50%, -50%);
      box-shadow: 0 6px 16px rgba(71, 32, 234, 0.36), 0 0 0 5px rgba(71, 32, 234, 0.14);
      transition: left 0.7s cubic-bezier(0.22, 1, 0.36, 1);
      z-index: 3;
    }
    .app-shell.state-safe .node-mover {
      background: var(--safe);
      box-shadow: 0 6px 16px rgba(22, 114, 98, 0.3), 0 0 0 5px rgba(22, 114, 98, 0.12);
    }
    .app-shell.state-grace .node-mover {
      background: #C97A18;
      box-shadow: 0 6px 16px rgba(166, 90, 10, 0.32), 0 0 0 5px rgba(201, 122, 24, 0.16);
    }
    .app-shell.state-overdue .node-mover {
      background: var(--red);
      box-shadow: 0 6px 16px rgba(163, 38, 48, 0.34), 0 0 0 5px rgba(163, 38, 48, 0.16);
    }

    .endpoints {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 16px;
    }
    .ep { min-width: 0; max-width: 48%; }
    .ep.right { text-align: right; }
    .ep-kicker {
      display: block;
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--muted);
      margin-bottom: 3px;
    }
    .ep-name {
      display: block;
      font-size: 16px;
      font-weight: 700;
      color: var(--ink);
      line-height: 1.2;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .ep-time {
      display: block;
      font-size: 12.5px;
      font-weight: 600;
      color: var(--muted);
      font-variant-numeric: tabular-nums;
      margin-top: 2px;
    }
    .checkin-labels {
      display: flex;
      justify-content: space-between;
      font-size: 12.5px;
      font-weight: 600;
      color: var(--muted);
      font-variant-numeric: tabular-nums;
    }

    /* Ticket metrics strip */
    .ticket-stats {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      background: #FFFFFF;
    }
    .stat {
      padding: 14px 12px;
      text-align: center;
      min-width: 0;
    }
    .stat + .stat { border-left: 1px solid #F0E8F2; }
    .stat-k {
      display: block;
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.07em;
      text-transform: uppercase;
      color: var(--muted);
      margin-bottom: 3px;
    }
    .stat-v {
      display: block;
      font-size: 14px;
      font-weight: 700;
      color: var(--ink);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .stat-v.gps-on { color: var(--violet); }
    .stat-v.safe-txt { color: var(--safe); }

    /* Callouts */
    .callout {
      border-radius: 18px;
      padding: 14px 16px;
      display: flex;
      align-items: flex-start;
      gap: 11px;
      border: 1px solid var(--line);
      background: #FFFFFF;
    }
    .callout.eta { background: #FDF4E6; border-color: #EED5AE; }
    .callout.overdue { background: #FCEBED; border-color: #ECC3C9; }
    .callout-icon { flex-shrink: 0; margin-top: 1px; }
    .callout-title { display: block; font-size: 13.5px; font-weight: 700; margin-bottom: 2px; color: var(--ink); }
    .callout.eta .callout-title { color: #8C4E0B; }
    .callout.overdue .callout-title { color: var(--red); }
    .callout-text { display: block; font-size: 13px; line-height: 1.48; color: var(--ink-soft); }
    .callout.overdue .callout-text { color: #6E2B32; }

    /* Vehicle plate card (realistic embossed badge) */
    .plate-card {
      background: #FFFFFF;
      border: 1px solid var(--line);
      border-radius: 20px;
      padding: 14px 16px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      box-shadow: 0 4px 14px rgba(36, 14, 42, 0.04);
    }
    .plate-left {
      display: flex;
      align-items: center;
      gap: 11px;
      min-width: 0;
    }
    .plate-ico {
      width: 38px;
      height: 38px;
      border-radius: 12px;
      background: #F4EEFC;
      color: var(--violet);
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .plate-left strong { display: block; font-size: 13.5px; color: var(--ink); }
    .plate-left span { display: block; font-size: 12px; color: var(--muted); }
    .plate-badge {
      display: inline-flex;
      align-items: center;
      border: 1.8px solid #240E2A;
      border-radius: 8px;
      background: #FFFFFF;
      overflow: hidden;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 13px;
      font-weight: 800;
      letter-spacing: 0.08em;
      color: #240E2A;
      flex-shrink: 0;
    }
    .plate-stripe {
      width: 9px;
      align-self: stretch;
      background: var(--violet);
    }
    .plate-num { padding: 5px 10px; }

    /* Sender note */
    .note-card {
      margin: 0;
      background: #FFFFFF;
      border: 1px solid var(--line);
      border-left: 4px solid var(--violet);
      border-radius: 18px;
      padding: 15px 17px;
      box-shadow: 0 4px 14px rgba(36, 14, 42, 0.04);
    }
    .note-card small {
      display: block;
      font-size: 10.5px;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--muted);
      margin-bottom: 5px;
    }
    .note-card p { margin: 0; font-size: 15px; line-height: 1.5; color: var(--ink); }

    /* Interactive Live Map Card */
    .map-card {
      background: #FFFFFF;
      border: 1px solid #E6DAE9;
      border-radius: 24px;
      overflow: hidden;
      box-shadow:
        0 20px 44px -20px rgba(27, 17, 46, 0.22),
        0 4px 12px rgba(27, 17, 46, 0.05);
    }
    .map-stage {
      position: relative;
      width: 100%;
      height: 310px;
      background: #EFE9F5;
    }
    @media (min-width: 900px) {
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
      padding: 24px;
      background: linear-gradient(180deg, rgba(250,246,254,0.92), rgba(242,235,253,0.95));
      gap: 8px;
      z-index: 450;
    }
    .map-waiting-overlay.partial {
      inset: auto 12px 12px 12px;
      border-radius: 14px;
      padding: 11px 14px;
      flex-direction: row;
      text-align: left;
      background: rgba(255,255,255,0.95);
      border: 1px solid var(--line);
      backdrop-filter: blur(8px);
      box-shadow: 0 6px 18px rgba(27,17,46,0.1);
    }
    .waiting-dot {
      width: 9px;
      height: 9px;
      border-radius: 50%;
      background: var(--violet);
      flex-shrink: 0;
      animation: softBlink 1.7s ease-in-out infinite;
    }
    .map-waiting-overlay strong { font-size: 13.5px; color: var(--ink); }
    .map-waiting-overlay span { font-size: 12px; line-height: 1.45; color: var(--muted); max-width: 30ch; }
    .recenter-btn {
      position: absolute;
      right: 12px;
      bottom: 12px;
      z-index: 500;
      appearance: none;
      border: 1px solid var(--line);
      background: rgba(255,255,255,0.96);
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
      box-shadow: 0 4px 14px rgba(27,17,46,0.14);
    }
    .map-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 14px 16px;
      border-top: 1px solid #EFE7F2;
      background: #FFFFFF;
    }
    .map-bar-title {
      display: flex;
      align-items: center;
      gap: 7px;
      font-size: 13.5px;
      font-weight: 700;
      color: var(--ink);
    }
    .map-bar-dot { width: 7.5px; height: 7.5px; border-radius: 50%; background: var(--violet); flex-shrink: 0; }
    .map-bar-dot.stale { background: #C97A18; }
    .map-bar-dot.wait { background: var(--muted); }
    .map-bar-sub {
      display: block;
      font-size: 12px;
      color: var(--muted);
      margin-top: 2px;
    }
    .map-open {
      text-decoration: none;
      color: #FFFFFF;
      background: var(--violet);
      font-size: 12.5px;
      font-weight: 700;
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 8px 14px;
      border-radius: 999px;
      white-space: nowrap;
      flex-shrink: 0;
    }

    /* Journey Timeline Card (includes upcoming expected milestones so it feels COMPLETE!) */
    .timeline-card {
      background: #FFFFFF;
      border: 1px solid var(--line);
      border-radius: 22px;
      padding: 18px 18px 16px;
      box-shadow: 0 4px 14px rgba(36, 14, 42, 0.04);
    }
    .section-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 14px;
    }
    .kicker {
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.09em;
      text-transform: uppercase;
      color: var(--muted);
      margin: 0;
    }
    .timeline { display: flex; flex-direction: column; }
    .ev {
      display: grid;
      grid-template-columns: 20px minmax(0, 1fr) auto;
      gap: 10px;
      align-items: start;
      padding-bottom: 16px;
      position: relative;
    }
    .ev:last-child { padding-bottom: 0; }
    .ev-rail { display: flex; justify-content: center; padding-top: 4px; }
    .ev-dot {
      width: 10px;
      height: 10px;
      border-radius: 50%;
      background: var(--violet);
      box-shadow: 0 0 0 4px #EFE7FB;
      flex-shrink: 0;
    }
    .ev-dot.arrived { background: var(--safe); box-shadow: 0 0 0 4px #E0F2EA; }
    .ev-dot.overdue { background: var(--red); box-shadow: 0 0 0 4px #F9E2E5; }
    .ev-dot.eta { background: #C97A18; box-shadow: 0 0 0 4px #FBF0DC; }
    .ev-dot.upcoming {
      background: #FFFFFF;
      border: 2px solid #CEBFDA;
      box-shadow: none;
    }
    .ev-dot.next {
      background: #FFFFFF;
      border: 2.5px solid var(--violet);
      box-shadow: 0 0 0 4px rgba(71, 32, 234, 0.12);
    }
    .ev-stem {
      position: absolute;
      left: 9.25px;
      top: 17px;
      bottom: -2px;
      width: 1.5px;
      background: #E8DCEB;
    }
    .ev.is-upcoming .ev-stem {
      background: repeating-linear-gradient(180deg, #DCCFE3 0 4px, transparent 4px 8px);
    }
    .ev:last-child .ev-stem { display: none; }
    .ev-label { font-size: 14px; font-weight: 600; color: var(--ink); line-height: 1.32; }
    .ev.is-upcoming .ev-label { color: var(--muted); font-weight: 500; }
    .ev.is-next .ev-label { color: var(--ink); font-weight: 600; }
    .ev-sub { display: block; font-size: 12px; color: var(--muted); font-weight: 400; margin-top: 2px; }
    .ev-time {
      font-size: 12.5px;
      font-weight: 600;
      color: var(--muted);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
      padding-top: 1px;
    }
    .ev.is-next .ev-time { color: var(--violet); font-weight: 700; }

    /* Calm trust & brand reassurance card */
    .trust-card {
      background: #F6F0FA;
      border: 1px solid #E7DCED;
      border-radius: 20px;
      padding: 15px 17px;
      display: flex;
      align-items: flex-start;
      gap: 12px;
    }
    .trust-ico {
      width: 34px;
      height: 34px;
      border-radius: 11px;
      background: #FFFFFF;
      border: 1px solid #E4D8EC;
      color: var(--violet);
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .trust-copy strong { display: block; font-size: 13.5px; color: var(--ink); margin-bottom: 2px; }
    .trust-copy span { display: block; font-size: 12.5px; line-height: 1.48; color: var(--muted); }

    /* Footer */
    .footer {
      text-align: center;
      padding: 8px 4px 0;
      font-size: 12px;
      color: var(--muted);
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .footer-brand {
      font-family: 'Playfair Display', Georgia, serif;
      font-weight: 800;
      font-size: 16px;
      color: var(--ink);
      letter-spacing: -0.04em;
    }
    .footer-brand span { color: var(--violet); }
    .offline-warn { color: #A65A0A; font-weight: 600; }
    .hidden { display: none !important; }

    /* Leaflet Halo styling */
    .leaflet-tile-pane { filter: saturate(0.76) contrast(0.97) brightness(1.01); }
    .sender-pin {
      width: 36px;
      height: 36px;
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
      box-shadow: 0 4px 16px rgba(71, 32, 234, 0.45);
      position: relative;
    }
    .sender-pin::after {
      content: '';
      position: absolute;
      inset: -10px;
      border-radius: 50%;
      border: 2px solid rgba(71, 32, 234, 0.36);
      animation: pinPulse 2.2s ease-out infinite;
    }
    .sender-pin.stale { background: #A65A0A; }
    .sender-pin.stale::after { animation: none; opacity: 0; }
    @keyframes pinPulse {
      0% { transform: scale(0.7); opacity: 0.78; }
      100% { transform: scale(1.7); opacity: 0; }
    }
    .halo-tip {
      background: rgba(23, 14, 41, 0.92);
      border: none;
      border-radius: 8px;
      color: #FFFFFF;
      font-family: 'DM Sans', sans-serif;
      font-size: 11px;
      font-weight: 600;
      padding: 4px 8px;
      box-shadow: 0 4px 12px rgba(23, 14, 41, 0.22);
    }
    .halo-tip::before { display: none; }
  </style>
</head>
<body>
  <div id="shell" class="app-shell">
    <!-- Atmospheric Deep-Plum Halo Hero Band -->
    <header class="hero-band">
      <svg class="hero-rings" viewBox="0 0 600 420" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <circle class="ring-pulse" cx="300" cy="210" r="105" fill="none" stroke="rgba(255,255,255,0.08)" stroke-width="1"/>
        <circle cx="300" cy="210" r="175" fill="none" stroke="rgba(255,255,255,0.055)" stroke-width="1"/>
        <circle class="ring-pulse" style="animation-delay:1.8s" cx="300" cy="210" r="250" fill="none" stroke="rgba(255,255,255,0.04)" stroke-width="1"/>
        <circle cx="300" cy="210" r="335" fill="none" stroke="rgba(255,255,255,0.025)" stroke-width="1"/>
      </svg>

      <div class="hero-inner">
        <div class="topbar">
          <div class="brand-group">
            <span class="brand">halo<span class="dot">.</span></span>
            <div id="status-chip" class="status-chip live">
              <span class="status-dot" aria-hidden="true"></span>
              <span id="status-text">On the way</span>
            </div>
          </div>
          <div class="topbar-right">
            <button id="copy-btn" class="glass-btn" type="button" aria-label="Copy link" title="Copy link">
              <svg id="copy-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M9 9h10v11H9zM5 15H4V4h11v1"/>
              </svg>
            </button>
            <button id="refresh-btn" class="glass-btn" type="button" aria-label="Refresh status" title="Refresh status">
              <svg id="refresh-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M21 12a9 9 0 1 1-2.64-6.36M21 4v5h-5"/>
              </svg>
            </button>
          </div>
        </div>

        <div class="hero-main">
          <div id="hero-identity" class="hero-identity">
            <div id="hero-avatar" class="hero-avatar" aria-hidden="true">H</div>
            <span id="identity-text" class="identity-text">—</span>
            <span id="identity-sep" class="identity-sep" aria-hidden="true">·</span>
            <span id="identity-mode" class="identity-mode">Trip</span>
          </div>

          <div id="safe-burst" class="safe-burst hidden" aria-hidden="true">
            <div class="safe-burst-core">
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.7" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 4 4L19 6"/></svg>
            </div>
          </div>

          <p id="hero-kicker" class="hero-kicker">Expected arrival</p>

          <div id="clock-row" class="clock-row">
            <h1 id="hero-clock" class="hero-clock">—</h1>
            <span id="countdown-chip" class="countdown-chip">
              <span class="tick-dot" aria-hidden="true"></span>
              <span id="countdown-val">—</span>
            </span>
          </div>

          <h1 id="hero-headline" class="hero-headline hidden">—</h1>
          <p id="hero-sub" class="hero-sub">Checking the latest status…</p>
        </div>
      </div>
    </header>

    <!-- Overlapping Main Sheet -->
    <main class="body-wrap">
      <div class="stack-col">
        <!-- Elevated Route Ticket Card -->
        <section id="ticket-card" class="ticket-card">
          <div class="route-visual">
            <div class="track-stage">
              <div class="track-rail">
                <div id="track-fill" class="track-fill"></div>
              </div>
              <span class="node-start" aria-hidden="true"></span>
              <div id="node-mover" class="node-mover" aria-hidden="true"></div>
              <span class="node-end" aria-hidden="true"></span>
            </div>

            <div id="endpoints" class="endpoints">
              <div class="ep">
                <span class="ep-kicker">From</span>
                <span id="lbl-origin" class="ep-name">Start</span>
                <span id="time-origin" class="ep-time">—</span>
              </div>
              <div class="ep right">
                <span class="ep-kicker">To</span>
                <span id="lbl-dest" class="ep-name">Destination</span>
                <span id="time-dest" class="ep-time">—</span>
              </div>
            </div>

            <div id="checkin-labels" class="checkin-labels hidden">
              <span id="checkin-start">Started —</span>
              <span id="checkin-due">Due —</span>
            </div>
          </div>

          <div class="ticket-stats">
            <div class="stat">
              <span id="stat1-k" class="stat-k">Trip</span>
              <span id="stat1-v" class="stat-v">—</span>
            </div>
            <div class="stat">
              <span id="stat2-k" class="stat-k">Deadline</span>
              <span id="stat2-v" class="stat-v">—</span>
            </div>
            <div class="stat">
              <span id="stat3-k" class="stat-k">Location</span>
              <span id="stat3-v" class="stat-v">Private</span>
            </div>
          </div>
        </section>

        <!-- Dynamic Alerts -->
        <div id="eta-callout" class="callout eta hidden">
          <svg class="callout-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#8C4E0B" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 7v5l3 2"/></svg>
          <div>
            <span id="eta-callout-title" class="callout-title">Time updated</span>
            <span id="eta-callout-text" class="callout-text"></span>
          </div>
        </div>

        <div id="overdue-callout" class="callout overdue hidden">
          <svg class="callout-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#A32630" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 2.5 20h19zM12 9v4m0 3h.01"/></svg>
          <div>
            <span id="overdue-title" class="callout-title">Try reaching out directly</span>
            <span id="overdue-text" class="callout-text"></span>
          </div>
        </div>

        <!-- Realistic Vehicle Plate Card -->
        <div id="plate-card" class="plate-card hidden">
          <div class="plate-left">
            <div class="plate-ico" aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 11l2-5h10l2 5M3 16v-3a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v3M5 16v2m14-2v2M7 13.5h.01M17 13.5h.01"/></svg>
            </div>
            <div>
              <strong>Vehicle plate</strong>
              <span>Shared for this trip</span>
            </div>
          </div>
          <div class="plate-badge">
            <span class="plate-stripe" aria-hidden="true"></span>
            <span id="plate-val" class="plate-num"></span>
          </div>
        </div>

        <!-- Sender Note -->
        <figure id="note-card" class="note-card hidden">
          <small id="note-kicker">Note</small>
          <p id="note-text"></p>
        </figure>

        <!-- Journey Timeline (with upcoming expected milestones!) -->
        <section id="timeline-card" class="timeline-card hidden">
          <div class="section-head">
            <h2 class="kicker">Journey timeline</h2>
          </div>
          <div id="timeline" class="timeline"></div>
        </section>

        <!-- Calm Trust / Privacy Reassurance Card -->
        <div id="trust-card" class="trust-card">
          <div class="trust-ico" aria-hidden="true">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3m-4 4v3"/></svg>
          </div>
          <div class="trust-copy">
            <strong id="trust-title">Protected by Halo</strong>
            <span id="trust-text">Live GPS stays private on this link. This page refreshes automatically and expires the moment they arrive safe.</span>
          </div>
        </div>

        <footer class="footer">
          <span id="updated-row">Auto-updates every 15s · No app required</span>
          <span class="footer-brand">halo<span>.</span></span>
        </footer>
      </div>

      <!-- Interactive Map Slot (only shown when live GPS is enabled) -->
      <aside id="map-slot" class="map-slot hidden">
        <div class="map-card">
          <div class="map-stage">
            <div id="map"></div>
            <div id="map-waiting" class="map-waiting-overlay hidden">
              <span class="waiting-dot" aria-hidden="true"></span>
              <strong id="wait-title">Waiting for GPS signal</strong>
              <span id="wait-sub">Live pin appears here once a GPS update arrives.</span>
            </div>
            <button id="recenter-btn" class="recenter-btn hidden" type="button">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2v4m0 12v4M2 12h4m12 0h4m-2 0a8 8 0 1 1-16 0 8 8 0 1 1 16 0ZM12 10v4m-2-2h4"/></svg>
              <span>Recenter</span>
            </button>
          </div>
          <div class="map-bar">
            <div>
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
    </main>
  </div>

  <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js" crossorigin=""></script>
  <script>
    const TOKEN = __TOKEN_JSON__;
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

    const MODE_ICONS = {
      cab: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 11l2-5h10l2 5M3 16v-3a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v3M5 16v2m14-2v2"/></svg>',
      drive: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 11l2-5h10l2 5M3 16v-3a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v3M5 16v2m14-2v2"/></svg>',
      transit: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 5a3 3 0 0 1 3-3h6a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3H9a3 3 0 0 1-3-3V5Zm0 6h12M8 21l2-4m6 4-2-4"/></svg>',
      walk: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="13" cy="5" r="2"/><path d="m10 21 2-6 3 2v4M9 11l3-2 3 2 2 3M12 9v6"/></svg>',
      check: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.7" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 4 4L19 6"/></svg>',
      arrow: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14m-6-6 6 6-6 6"/></svg>',
    };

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

    function fmtCountdown(msLeft) {
      const totalSec = Math.max(0, Math.floor(msLeft / 1000));
      if (totalSec <= 0) return 'Arriving now';
      const mins = Math.floor(totalSec / 60);
      const secs = totalSec % 60;
      if (mins >= 60) {
        const hrs = Math.floor(mins / 60);
        const remM = mins % 60;
        return `${hrs}h ${remM}m left`;
      }
      if (mins === 0) return `${secs}s left`;
      return `${mins}m ${String(secs).padStart(2, '0')}s left`;
    }

    function fmtDuration(startMs, endMs) {
      const mins = Math.max(1, Math.round((endMs - startMs) / 60000));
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
      const shell = document.getElementById('shell');
      const mapSlot = document.getElementById('map-slot');
      const waitEl = document.getElementById('map-waiting');
      const waitTitle = document.getElementById('wait-title');
      const waitSub = document.getElementById('wait-sub');
      const mapLink = document.getElementById('map-link');
      const mapBarDot = document.getElementById('map-bar-dot');
      const mapBarLabel = document.getElementById('map-bar-label');
      const mapUpdated = document.getElementById('map-updated');

      if (isClosed || !data.include_location) {
        clearMap();
        mapSlot.classList.add('hidden');
        shell.classList.remove('has-map');
        return null;
      }

      shell.classList.add('has-map');
      mapSlot.classList.remove('hidden');

      const loc = data.location;
      const hasLive = Boolean(loc && typeof loc.latitude === 'number' && typeof loc.longitude === 'number');
      const oCoords = data.origin_coords;
      const dCoords = data.destination_coords;
      const hasAnyRoute = Boolean(oCoords || dCoords);

      if (!hasLive) {
        mapLink.classList.add('hidden');
        mapBarDot.className = 'map-bar-dot wait';
        mapBarLabel.textContent = 'Waiting for GPS';
        mapUpdated.textContent = 'No location fix yet';
        waitTitle.textContent = `Waiting for ${data.first_name}’s GPS`;
        waitSub.textContent = hasAnyRoute
          ? 'Live pin appears once a GPS reading arrives.'
          : 'Live location is enabled. Map updates automatically.';

        if (hasAnyRoute && typeof L !== 'undefined') {
          const pts = [];
          if (oCoords) pts.push([oCoords.latitude, oCoords.longitude]);
          if (dCoords) pts.push([dCoords.latitude, dCoords.longitude]);
          ensureMap(pts[0]);
          if (oCoords && !originMarker) {
            originMarker = L.circleMarker([oCoords.latitude, oCoords.longitude], {
              radius: 6.5, color: '#FFFFFF', weight: 2.5, fillColor: '#240E2A', fillOpacity: 1,
            }).bindTooltip(data.origin_label, { className: 'halo-tip', direction: 'top', offset: [0, -6] }).addTo(mapInstance);
          }
          if (dCoords && !destMarker) {
            destMarker = L.circleMarker([dCoords.latitude, dCoords.longitude], {
              radius: 7, color: '#FFFFFF', weight: 2.5, fillColor: '#167262', fillOpacity: 1,
            }).bindTooltip(data.destination_label, { className: 'halo-tip', direction: 'top', offset: [0, -6] }).addTo(mapInstance);
          }
          if (pts.length === 2 && !remainingLine) {
            remainingLine = L.polyline(pts, { color: '#4720EA', weight: 2.5, opacity: 0.52, dashArray: '6 8' }).addTo(mapInstance);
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
      mapBarLabel.textContent = isStale ? 'Signal delayed' : distLabel ? `Live · ${distLabel} left` : 'Live location';
      mapUpdated.textContent = Number.isFinite(capturedMs)
        ? `Updated ${fmtTime(loc.captured_at)} · ${fmtAgo(capturedMs)}`
        : 'Live pin active';

      if (typeof L !== 'undefined') {
        ensureMap([lat, lng]);
        const pinHtml = `<div class="sender-pin${isStale ? ' stale' : ''}">${esc(data.initial || 'H')}</div>`;
        if (!liveMarker) {
          liveMarker = L.marker([lat, lng], {
            icon: L.divIcon({ className: '', html: pinHtml, iconSize: [36, 36], iconAnchor: [18, 18] }),
            zIndexOffset: 600,
          }).addTo(mapInstance);
        } else {
          liveMarker.setLatLng([lat, lng]);
          liveMarker.setIcon(L.divIcon({ className: '', html: pinHtml, iconSize: [36, 36], iconAnchor: [18, 18] }));
        }

        const pts = [[lat, lng]];
        if (oCoords) {
          const o = [oCoords.latitude, oCoords.longitude];
          pts.push(o);
          if (!originMarker) {
            originMarker = L.circleMarker(o, {
              radius: 6.5, color: '#FFFFFF', weight: 2.5, fillColor: '#240E2A', fillOpacity: 1,
            }).bindTooltip(data.origin_label, { className: 'halo-tip', direction: 'top', offset: [0, -6] }).addTo(mapInstance);
          }
          if (!travelledLine) {
            travelledLine = L.polyline([o, [lat, lng]], { color: '#4720EA', weight: 3.5, opacity: 0.88 }).addTo(mapInstance);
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
            remainingLine = L.polyline([[lat, lng], d], { color: '#167262', weight: 2.5, opacity: 0.7, dashArray: '6 8' }).addTo(mapInstance);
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

      const row = document.getElementById('updated-row');
      if (isClosed || isArrived) {
        row.className = '';
        row.textContent = isArrived ? 'Trip completed · Link closed' : 'Link closed · No location stored';
        return;
      }
      if (pollFailed) {
        row.className = 'offline-warn';
        row.textContent = `Offline · last update ${fmtAgo(lastFetchedAt)}`;
      } else {
        row.className = '';
        row.textContent = `Updated ${fmtAgo(lastFetchedAt)} · Auto-refreshes every 15s`;
      }

      const startMs = Date.parse(data.started_at);
      const dueMs = Date.parse(data.expected_arrival_at);
      const alertMs = Date.parse(data.alert_at);
      const now = Date.now();
      const totalSpan = Math.max(1, dueMs - startMs);
      const pct = Math.max(0, Math.min(100, ((now - startMs) / totalSpan) * 100));
      const moverPct = Math.max(10, Math.min(90, pct));

      if (data.status !== 'overdue' && now < dueMs) {
        document.getElementById('countdown-val').textContent = fmtCountdown(dueMs - now);
        document.getElementById('track-fill').style.width = `${moverPct}%`;
        document.getElementById('node-mover').style.left = `${moverPct}%`;
      } else if (data.status !== 'overdue' && now >= dueMs && now < alertMs) {
        document.getElementById('countdown-val').textContent = `Due ${fmtTime(data.expected_arrival_at)}`;
      }

      if (lastMapMeta && data.location && data.location.captured_at) {
        const capMs = Date.parse(data.location.captured_at);
        if (Number.isFinite(capMs)) {
          document.getElementById('map-updated').textContent = `Updated ${fmtTime(data.location.captured_at)} · ${fmtAgo(capMs)}`;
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

      const shell = document.getElementById('shell');
      const themeMeta = document.getElementById('theme-meta');
      const statusChip = document.getElementById('status-chip');
      const statusText = document.getElementById('status-text');
      const heroAvatar = document.getElementById('hero-avatar');
      const identityText = document.getElementById('identity-text');
      const identityMode = document.getElementById('identity-mode');
      const safeBurst = document.getElementById('safe-burst');
      const heroKicker = document.getElementById('hero-kicker');
      const clockRow = document.getElementById('clock-row');
      const heroClock = document.getElementById('hero-clock');
      const heroHeadline = document.getElementById('hero-headline');
      const heroSub = document.getElementById('hero-sub');
      const ticketCard = document.getElementById('ticket-card');
      const endpoints = document.getElementById('endpoints');
      const checkinLabels = document.getElementById('checkin-labels');
      const trackFill = document.getElementById('track-fill');
      const nodeMover = document.getElementById('node-mover');
      const etaCallout = document.getElementById('eta-callout');
      const overdueCallout = document.getElementById('overdue-callout');
      const plateCard = document.getElementById('plate-card');
      const noteCard = document.getElementById('note-card');
      const timelineCard = document.getElementById('timeline-card');
      const timeline = document.getElementById('timeline');
      const trustCard = document.getElementById('trust-card');
      const trustTitle = document.getElementById('trust-title');
      const trustText = document.getElementById('trust-text');
      const copyBtn = document.getElementById('copy-btn');
      const refreshBtn = document.getElementById('refresh-btn');

      lastMapMeta = updateMap(data, isClosed || isArrived);
      const hasMap = !isClosed && !isArrived && data.include_location;

      const stateCls = isArrived
        ? 'state-safe'
        : isClosed
          ? 'state-closed'
          : (data.status === 'overdue' || now >= alertMs)
            ? 'state-overdue'
            : now >= dueMs
              ? 'state-grace'
              : '';
      shell.className = `app-shell${stateCls ? ' ' + stateCls : ''}${hasMap ? ' has-map' : ''}`;
      themeMeta.content = isArrived ? '#0B2E26' : isClosed ? '#23182E' : (data.status === 'overdue' || now >= alertMs) ? '#2E0D14' : now >= dueMs ? '#2A190C' : '#170E29';

      heroAvatar.textContent = data.initial || 'H';
      identityText.textContent = data.first_name;
      identityMode.textContent = isCheckin ? 'Safety check-in' : (data.travel_mode_label || 'Trip update');

      const etaClock = fmtTime(data.expected_arrival_at);
      const startClock = fmtTime(data.started_at);
      const alertClock = fmtTime(data.alert_at);
      const events = Array.isArray(data.events) ? data.events : [];
      const latestEtaEvent = [...events].reverse().find(ev => ev.kind === 'eta_updated');

      const totalSpan = Math.max(1, dueMs - startMs);
      const rawPct = isArrived ? 100 : Math.max(0, Math.min(100, ((now - startMs) / totalSpan) * 100));
      const moverPct = isArrived ? 94 : Math.max(10, Math.min(90, rawPct));
      trackFill.style.width = `${moverPct}%`;
      nodeMover.style.left = `${moverPct}%`;
      nodeMover.innerHTML = isArrived ? MODE_ICONS.check : (MODE_ICONS[data.travel_mode] || MODE_ICONS.arrow);

      document.getElementById('lbl-origin').textContent = data.origin_label;
      document.getElementById('lbl-dest').textContent = data.destination_label;
      document.getElementById('time-origin').textContent = `Left ${startClock}`;
      document.getElementById('time-dest').textContent = isArrived
        ? `Arrived ${fmtTime(data.closed_at || data.expected_arrival_at)}`
        : `ETA ${etaClock}`;
      document.getElementById('checkin-start').textContent = `Started ${startClock}`;
      document.getElementById('checkin-due').textContent = `Due ${etaClock}`;

      endpoints.classList.toggle('hidden', isCheckin);
      checkinLabels.classList.toggle('hidden', !isCheckin);

      document.getElementById('stat1-k').textContent = isCheckin ? 'Window' : 'Trip';
      document.getElementById('stat1-v').textContent = fmtDuration(startMs, dueMs);
      document.getElementById('stat2-k').textContent = 'Deadline';
      document.getElementById('stat2-v').textContent = alertClock;
      const stat3 = document.getElementById('stat3-v');
      if (isArrived) {
        document.getElementById('stat3-k').textContent = 'Status';
        stat3.textContent = 'Safe';
        stat3.className = 'stat-v safe-txt';
      } else if (data.include_location) {
        document.getElementById('stat3-k').textContent = 'Location';
        stat3.textContent = lastMapMeta && lastMapMeta.isStale ? 'Delayed' : 'Live GPS';
        stat3.className = 'stat-v gps-on';
      } else {
        document.getElementById('stat3-k').textContent = 'Location';
        stat3.textContent = 'Private';
        stat3.className = 'stat-v';
      }

      if (isArrived) {
        document.title = `${data.first_name} arrived safe — halo.`;
        statusChip.className = 'status-chip';
        statusText.textContent = 'Safe';
        safeBurst.classList.remove('hidden');
        heroKicker.textContent = isCheckin ? 'Confirmed safe' : `Arrived at ${data.destination_label}`;
        clockRow.classList.add('hidden');
        heroHeadline.classList.remove('hidden');
        heroHeadline.textContent = `${data.first_name} ${isCheckin ? 'checked in safe.' : 'arrived safe.'}`;
        heroSub.innerHTML = `Confirmed at <strong>${fmtTime(data.closed_at || data.expected_arrival_at)}</strong>.`;
        ticketCard.classList.remove('hidden');
        etaCallout.classList.add('hidden');
        overdueCallout.classList.add('hidden');
        trustCard.classList.remove('hidden');
        trustTitle.textContent = 'Sharing ended automatically';
        trustText.textContent = 'Any live location and trip data closed for privacy once they arrived safe.';
        copyBtn.classList.add('hidden');
        refreshBtn.classList.add('hidden');
        stopTimers();
      } else if (isClosed) {
        document.title = 'halo. — Link closed';
        statusChip.className = 'status-chip';
        statusText.textContent = 'Closed';
        safeBurst.classList.add('hidden');
        heroKicker.textContent = 'Privacy';
        clockRow.classList.add('hidden');
        heroHeadline.classList.remove('hidden');
        heroHeadline.textContent = 'This link has closed.';
        heroSub.textContent = 'For privacy, live updates and location data are no longer available.';
        ticketCard.classList.add('hidden');
        etaCallout.classList.add('hidden');
        overdueCallout.classList.add('hidden');
        plateCard.classList.add('hidden');
        noteCard.classList.add('hidden');
        timelineCard.classList.add('hidden');
        trustCard.classList.remove('hidden');
        trustTitle.textContent = 'No location stored';
        trustText.textContent = 'Halo links stop working immediately when a trip ends, is revoked, or expires.';
        copyBtn.classList.add('hidden');
        refreshBtn.classList.add('hidden');
        stopTimers();
        updateTicks();
        return;
      } else {
        safeBurst.classList.add('hidden');
        ticketCard.classList.remove('hidden');
        copyBtn.classList.remove('hidden');
        refreshBtn.classList.remove('hidden');
        trustCard.classList.remove('hidden');
        if (data.include_location) {
          trustTitle.textContent = 'Expiring live link';
          trustText.textContent = 'All coordinates are cleared automatically the moment they arrive safe or revoke this link.';
        } else {
          trustTitle.textContent = 'Live GPS stays private';
          trustText.textContent = 'Only departure, ETA, and arrival status are shared here. This link closes automatically on arrival.';
        }

        if (data.status === 'overdue' || now >= alertMs) {
          document.title = `Overdue — ${data.first_name} · halo.`;
          statusChip.className = 'status-chip live';
          statusText.textContent = 'Overdue';
          heroKicker.textContent = 'Check-in missed';
          clockRow.classList.add('hidden');
          heroHeadline.classList.remove('hidden');
          heroHeadline.textContent = 'Check-in overdue.';
          heroSub.innerHTML = `Expected at <strong>${etaClock}</strong> · deadline passed <strong>${alertClock}</strong>.`;
          overdueCallout.classList.remove('hidden');
          document.getElementById('overdue-title').textContent = `Try reaching ${data.first_name} directly`;
          document.getElementById('overdue-text').textContent = `Consider calling or messaging them to confirm they’re okay.`;
        } else if (now >= dueMs) {
          document.title = `Due now — ${data.first_name} · halo.`;
          statusChip.className = 'status-chip live';
          statusText.textContent = 'Due now';
          heroKicker.textContent = isCheckin ? 'Grace window' : `Arriving at ${data.destination_label}`;
          clockRow.classList.remove('hidden');
          heroHeadline.classList.add('hidden');
          heroClock.textContent = etaClock;
          document.getElementById('countdown-val').textContent = 'Grace period';
          heroSub.innerHTML = `Waiting for <strong>${esc(data.first_name)}</strong> to confirm safe by <strong>${alertClock}</strong>.`;
          overdueCallout.classList.add('hidden');
        } else {
          document.title = isCheckin
            ? `${data.first_name}’s check-in · halo.`
            : `${data.first_name} to ${data.destination_label} · halo.`;
          statusChip.className = 'status-chip live';
          statusText.textContent = isCheckin ? 'Active' : 'On the way';
          heroKicker.textContent = isCheckin ? 'Check-in due' : `Expected at ${data.destination_label}`;
          clockRow.classList.remove('hidden');
          heroHeadline.classList.add('hidden');
          heroClock.textContent = etaClock;
          document.getElementById('countdown-val').textContent = fmtCountdown(dueMs - now);
          heroSub.innerHTML = lastMapMeta && lastMapMeta.distLabel
            ? `About <strong>${esc(lastMapMeta.distLabel)}</strong> from ${esc(data.destination_label)}.`
            : isCheckin
              ? `<strong>${esc(data.first_name)}</strong> will confirm safe by ${etaClock}.`
              : `From <strong>${esc(data.origin_label)}</strong> to <strong>${esc(data.destination_label)}</strong>.`;
          overdueCallout.classList.add('hidden');
        }

        if (latestEtaEvent && latestEtaEvent.new_eta) {
          etaCallout.classList.remove('hidden');
          document.getElementById('eta-callout-title').textContent = `Time updated to ${fmtTime(latestEtaEvent.new_eta)}`;
          document.getElementById('eta-callout-text').textContent = `${data.first_name} adjusted this at ${fmtTime(latestEtaEvent.at)}.`;
        } else {
          etaCallout.classList.add('hidden');
        }
      }

      if (data.vehicle_plate) {
        plateCard.classList.remove('hidden');
        document.getElementById('plate-val').textContent = data.vehicle_plate;
      } else {
        plateCard.classList.add('hidden');
      }

      if (data.note) {
        noteCard.classList.remove('hidden');
        document.getElementById('note-kicker').textContent = isCheckin ? 'Check-in note' : `Note from ${data.first_name}`;
        document.getElementById('note-text').textContent = data.note;
      } else {
        noteCard.classList.add('hidden');
      }

      // Build rich chronological story: real events + upcoming milestones while active!
      const items = events.map(ev => {
        const dotCls = ev.kind === 'arrived'
          ? 'arrived'
          : ev.kind === 'overdue'
            ? 'overdue'
            : ev.kind === 'eta_updated'
              ? 'eta'
              : '';
        const subText = ev.kind === 'eta_updated' && ev.new_eta ? `New time: ${fmtTime(ev.new_eta)}` : '';
        return { label: ev.label, sub: subText, time: fmtTime(ev.at), dotCls, stateCls: '' };
      });

      if (!isClosed && !isArrived) {
        const isOver = data.status === 'overdue' || now >= alertMs;
        if (!isOver) {
          items.push({
            label: isCheckin ? 'Check-in expected' : `Expected at ${data.destination_label}`,
            sub: now >= dueMs ? 'Waiting for safe confirmation' : 'Next milestone',
            time: etaClock,
            dotCls: 'next',
            stateCls: 'is-next is-upcoming',
          });
        }
        if (!isOver) {
          items.push({
            label: 'Check-in deadline',
            sub: 'Circle alerted if missed',
            time: alertClock,
            dotCls: 'upcoming',
            stateCls: 'is-upcoming',
          });
        }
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

      updateTicks();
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
