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
  <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover" />
  <meta name="robots" content="noindex,nofollow" />
  <meta name="theme-color" content="#FFF9F7" />
  <title>halo. — Link closed</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;700&family=Playfair+Display:wght@700;800&display=swap" rel="stylesheet" />
  <style>
    :root{--paper:#FFF9F7;--ink:#301333;--muted:#705D73;--line:#E7DCE8;--violet:#4720EA}
    *{box-sizing:border-box}
    html,body{margin:0;padding:0;background:var(--paper);color:var(--ink);font-family:'DM Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;-webkit-font-smoothing:antialiased}
    body{min-height:100svh;display:flex;flex-direction:column;justify-content:space-between;padding:28px 24px 36px;max-width:540px;margin:0 auto}
    .brand{font-family:'Playfair Display',Georgia,serif;font-weight:800;font-size:32px;letter-spacing:-0.045em;line-height:1;color:var(--ink)}
    .brand span{color:var(--violet)}
    main{padding:48px 0}
    .mark{width:40px;height:40px;border-radius:12px;border:1px solid var(--line);display:inline-flex;align-items:center;justify-content:center;color:var(--muted);margin-bottom:24px}
    h1{font-family:'Playfair Display',Georgia,serif;font-weight:700;font-size:clamp(34px,7vw,46px);line-height:1.06;letter-spacing:-0.035em;margin:0 0 14px;text-wrap:balance}
    p{color:var(--muted);font-size:15.5px;line-height:1.55;margin:0;max-width:40ch}
    footer{border-top:1px solid var(--line);padding-top:16px;font-size:12.5px;color:var(--muted)}
  </style>
</head>
<body>
  <header class="brand">halo<span>.</span></header>
  <main>
    <div class="mark" aria-hidden="true">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3m-4 4v3"/></svg>
    </div>
    <h1>This link has closed.</h1>
    <p>For privacy, Halo tracking links stop working automatically once a trip ends, is revoked, or expires.</p>
  </main>
  <footer>No location data is stored on this page.</footer>
</body>
</html>"""
        return _apply_privacy_headers(HttpResponse(body, status=404))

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
  <meta property="og:title" content="halo. · {first_name}'s trip to {dest}" />
  <meta property="og:description" content="{og_desc}" />
  <meta property="og:type" content="website" />
  <title>halo. — {first_name}'s trip to {dest}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;700&family=Playfair+Display:wght@700;800&display=swap" rel="stylesheet" />
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" crossorigin="" />
  <style>
    :root {{
      --paper: #FFF9F7;
      --surface: #FFFCFA;
      --ink: #301333;
      --muted: #705D73;
      --line: #E7DCE8;
      --line-soft: #EFE8F0;
      --violet: #4720EA;
      --lilac: #EEE6FA;
      --lilac-text: #532C73;
      --safe: #167262;
      --safe-soft: #E5F4EE;
      --amber: #8C4E0B;
      --amber-soft: #FBF1E1;
      --red: #972B33;
      --rose: #F9E7E8;
    }}
    * {{ box-sizing: border-box; }}
    html, body {{
      margin: 0;
      padding: 0;
      background: var(--paper);
      color: var(--ink);
      font-family: 'DM Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      -webkit-font-smoothing: antialiased;
      text-rendering: optimizeLegibility;
    }}
    body {{
      min-height: 100svh;
      padding: 20px 20px 36px;
    }}
    .shell {{
      width: 100%;
      max-width: 980px;
      margin: 0 auto;
    }}

    /* Top bar — calm, editorial, zero clutter */
    .topbar {{
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      padding-bottom: 18px;
      border-bottom: 1px solid var(--line);
    }}
    .brand-group {{
      display: flex;
      align-items: baseline;
      gap: 12px;
      min-width: 0;
    }}
    .brand {{
      font-family: 'Playfair Display', Georgia, serif;
      font-weight: 800;
      font-size: 32px;
      letter-spacing: -0.048em;
      line-height: 1;
      color: var(--ink);
      text-decoration: none;
    }}
    .brand .dot {{ color: var(--violet); }}
    .brand-divider {{
      width: 1px;
      height: 16px;
      background: var(--line);
      align-self: center;
    }}
    .brand-tag {{
      font-size: 13px;
      font-weight: 500;
      color: var(--muted);
      white-space: nowrap;
    }}
    .topbar-right {{
      display: flex;
      align-items: center;
      gap: 10px;
    }}
    .refresh-btn {{
      appearance: none;
      border: 1px solid var(--line);
      background: transparent;
      color: var(--ink);
      border-radius: 999px;
      padding: 7px 13px;
      font-family: inherit;
      font-size: 12.5px;
      font-weight: 500;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      transition: background-color 0.15s ease, border-color 0.15s ease;
    }}
    .refresh-btn:hover {{ background: var(--surface); border-color: #D5C6DA; }}
    .refresh-btn:active {{ opacity: 0.7; }}
    .refresh-btn svg.spin {{ animation: spin 0.75s linear infinite; }}
    @keyframes spin {{ to {{ transform: rotate(360deg); }} }}

    /* Main layout: single column on mobile, asymmetric editorial split on desktop */
    .grid {{
      display: grid;
      grid-template-columns: 1fr;
      gap: 28px;
      padding-top: 28px;
      align-items: start;
    }}
    @media (min-width: 840px) {{
      body {{ padding: 28px 32px 48px; }}
      .grid {{
        grid-template-columns: minmax(0, 1.08fr) minmax(340px, 0.92fr);
        gap: 44px;
        padding-top: 38px;
      }}
      .map-col {{ position: sticky; top: 28px; }}
    }}

    /* Left column — Halo Daybook editorial voice */
    .status-line {{
      display: inline-flex;
      align-items: center;
      gap: 8px;
      font-size: 12.5px;
      font-weight: 700;
      letter-spacing: 0.02em;
      color: var(--violet);
      margin-bottom: 14px;
    }}
    .status-line.safe {{ color: var(--safe); }}
    .status-line.grace {{ color: var(--amber); }}
    .status-line.overdue {{ color: var(--red); }}
    .status-line.expired {{ color: var(--muted); }}
    .sdot {{
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: currentColor;
      position: relative;
      flex-shrink: 0;
    }}
    .status-line.live .sdot::after {{
      content: '';
      position: absolute;
      inset: -4px;
      border-radius: 50%;
      background: currentColor;
      opacity: 0.28;
      animation: pulse 2.2s ease-out infinite;
    }}
    @keyframes pulse {{
      0% {{ transform: scale(0.7); opacity: 0.4; }}
      100% {{ transform: scale(2.15); opacity: 0; }}
    }}
    .status-sep {{
      color: var(--line);
      font-weight: 400;
    }}
    .route-eyebrow {{
      font-weight: 500;
      color: var(--muted);
      letter-spacing: 0;
    }}

    .hero-title {{
      font-family: 'Playfair Display', Georgia, serif;
      font-weight: 700;
      font-size: clamp(36px, 6.2vw, 52px);
      line-height: 1.05;
      letter-spacing: -0.038em;
      margin: 0 0 12px;
      color: var(--ink);
      font-variant-numeric: tabular-nums;
      text-wrap: balance;
    }}
    .hero-sub {{
      font-size: 15.5px;
      line-height: 1.5;
      color: var(--muted);
      margin: 0;
      max-width: 44ch;
    }}
    .hero-sub strong {{
      color: var(--ink);
      font-weight: 700;
    }}

    .safe-mark {{
      width: 44px;
      height: 44px;
      border-radius: 50%;
      background: var(--safe);
      color: #FFFFFF;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      margin-bottom: 18px;
    }}

    /* Route progress — crisp hairline rail, zero neon gradients */
    .journey-rail {{
      margin: 30px 0 26px;
    }}
    .rail-bar {{
      position: relative;
      height: 3px;
      background: var(--line);
      border-radius: 999px;
    }}
    .rail-fill {{
      position: absolute;
      top: 0;
      left: 0;
      height: 100%;
      width: 0%;
      background: var(--violet);
      border-radius: 999px;
      transition: width 0.6s cubic-bezier(0.22, 1, 0.36, 1);
    }}
    .rail-fill.safe {{ background: var(--safe); }}
    .rail-fill.grace {{ background: var(--amber); }}
    .rail-fill.overdue {{ background: var(--red); }}
    .rail-knob {{
      position: absolute;
      top: 50%;
      left: 0%;
      width: 12px;
      height: 12px;
      border-radius: 50%;
      background: var(--paper);
      border: 2.5px solid var(--violet);
      transform: translate(-50%, -50%);
      transition: left 0.6s cubic-bezier(0.22, 1, 0.36, 1);
    }}
    .rail-knob.safe {{ border-color: var(--safe); background: var(--safe); }}
    .rail-knob.grace {{ border-color: var(--amber); }}
    .rail-knob.overdue {{ border-color: var(--red); }}
    .rail-endpoints {{
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 16px;
      margin-top: 12px;
      font-size: 13px;
    }}
    .rail-endpoints span {{
      color: var(--ink);
      font-weight: 500;
      max-width: 48%;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }}
    .rail-endpoints small {{
      display: block;
      font-size: 11px;
      font-weight: 500;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--muted);
      margin-bottom: 2px;
    }}
    .rail-endpoints .end-right {{ text-align: right; }}

    /* Ledger row — flat hairline typography, NO nested boxes */
    .ledger {{
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      border-top: 1px solid var(--line);
      border-bottom: 1px solid var(--line);
      padding: 16px 0;
      gap: 12px;
    }}
    .ledger-cell {{
      min-width: 0;
    }}
    .ledger-cell + .ledger-cell {{
      border-left: 1px solid var(--line-soft);
      padding-left: 14px;
    }}
    .ledger-label {{
      font-size: 11.5px;
      font-weight: 500;
      color: var(--muted);
      margin-bottom: 4px;
    }}
    .ledger-val {{
      font-size: 16px;
      font-weight: 700;
      color: var(--ink);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }}

    /* Optional metadata lines (plate & note) — integrated cleanly, no box soup */
    .meta-line {{
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 14px 0;
      border-bottom: 1px solid var(--line-soft);
      font-size: 13.5px;
    }}
    .meta-label {{
      color: var(--muted);
      display: inline-flex;
      align-items: center;
      gap: 7px;
      font-weight: 500;
    }}
    .plate {{
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 13px;
      font-weight: 700;
      letter-spacing: 0.06em;
      color: var(--ink);
      background: var(--surface);
      border: 1px solid var(--line);
      border-radius: 6px;
      padding: 3px 9px;
    }}
    .note-quote {{
      margin: 20px 0 0;
      padding: 2px 0 2px 14px;
      border-left: 2px solid var(--line);
      font-size: 14.5px;
      line-height: 1.5;
      color: var(--ink);
    }}

    /* Timeline — clean editorial list */
    .timeline-block {{
      margin-top: 28px;
    }}
    .block-kicker {{
      font-size: 11.5px;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--muted);
      margin: 0 0 14px;
    }}
    .timeline {{
      display: flex;
      flex-direction: column;
    }}
    .ev {{
      display: grid;
      grid-template-columns: 16px minmax(0, 1fr) auto;
      gap: 12px;
      align-items: start;
      padding-bottom: 16px;
      position: relative;
    }}
    .ev:last-child {{ padding-bottom: 0; }}
    .ev-rail {{
      display: flex;
      flex-direction: column;
      align-items: center;
      height: 100%;
      padding-top: 6px;
    }}
    .ev-dot {{
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: var(--violet);
      flex-shrink: 0;
    }}
    .ev-dot.arrived {{ background: var(--safe); }}
    .ev-dot.overdue {{ background: var(--red); }}
    .ev-dot.neutral {{ background: var(--muted); }}
    .ev-stem {{
      position: absolute;
      left: 7.5px;
      top: 16px;
      bottom: -2px;
      width: 1px;
      background: var(--line);
    }}
    .ev:last-child .ev-stem {{ display: none; }}
    .ev-label {{
      font-size: 14px;
      font-weight: 500;
      color: var(--ink);
      line-height: 1.35;
    }}
    .ev-time {{
      font-size: 12.5px;
      font-weight: 500;
      color: var(--muted);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
      padding-top: 1px;
    }}

    /* Right column — Map OR calm editorial privacy canvas */
    .visual-frame {{
      background: var(--surface);
      border: 1px solid var(--line);
      border-radius: 20px;
      overflow: hidden;
    }}
    #map {{
      width: 100%;
      height: 290px;
      background: #F1EAF5;
    }}
    @media (min-width: 840px) {{
      #map {{ height: 420px; }}
    }}
    .map-bar {{
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 14px 18px;
      border-top: 1px solid var(--line);
      background: var(--surface);
    }}
    .map-bar-meta strong {{
      display: block;
      font-size: 13.5px;
      font-weight: 700;
      color: var(--ink);
    }}
    .map-bar-meta span {{
      font-size: 12px;
      color: var(--muted);
    }}
    .map-open {{
      text-decoration: none;
      color: var(--violet);
      font-size: 13px;
      font-weight: 700;
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 7px 12px;
      border-radius: 999px;
      background: var(--lilac);
      white-space: nowrap;
      transition: opacity 0.15s ease;
    }}
    .map-open:hover {{ opacity: 0.85; }}

    /* Quiet privacy panel (when GPS is not shared or trip ended) */
    .privacy-canvas {{
      padding: 34px 26px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      min-height: 240px;
      background: var(--surface);
      background-image: radial-gradient(circle at 1px 1px, #EAE0EE 1px, transparent 0);
      background-size: 22px 22px;
    }}
    @media (min-width: 840px) {{
      .privacy-canvas {{ min-height: 360px; padding: 38px 30px; }}
    }}
    .privacy-icon {{
      width: 38px;
      height: 38px;
      border-radius: 11px;
      background: var(--paper);
      border: 1px solid var(--line);
      color: var(--muted);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      margin-bottom: 24px;
    }}
    .route-sketch {{
      margin: 10px 0 28px;
      display: flex;
      align-items: center;
      gap: 12px;
    }}
    .sketch-node {{
      width: 10px;
      height: 10px;
      border-radius: 50%;
      background: var(--violet);
      flex-shrink: 0;
    }}
    .sketch-node.end {{
      background: var(--paper);
      border: 2.5px solid var(--safe);
    }}
    .sketch-line {{
      flex: 1;
      border-top: 1.5px dashed #CEBFDB;
    }}
    .privacy-copy strong {{
      display: block;
      font-family: 'Playfair Display', Georgia, serif;
      font-size: 23px;
      font-weight: 700;
      letter-spacing: -0.025em;
      color: var(--ink);
      margin-bottom: 8px;
    }}
    .privacy-copy span {{
      display: block;
      font-size: 14px;
      line-height: 1.55;
      color: var(--muted);
      max-width: 34ch;
    }}

    /* Footer */
    .footer {{
      margin-top: 38px;
      padding-top: 18px;
      border-top: 1px solid var(--line);
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      gap: 10px 20px;
      font-size: 12.5px;
      color: var(--muted);
    }}
    .hidden {{ display: none !important; }}

    /* Keep Leaflet tiles slightly softened to harmonize with Halo paper */
    .leaflet-tile-pane {{ filter: saturate(0.75) contrast(0.96) brightness(1.01); }}
    .live-pin {{
      width: 18px;
      height: 18px;
      border-radius: 50%;
      background: #4720EA;
      border: 3px solid #FFFFFF;
      box-shadow: 0 2px 10px rgba(71, 32, 234, 0.42);
      position: relative;
    }}
    .live-pin::after {{
      content: '';
      position: absolute;
      inset: -8px;
      border-radius: 50%;
      border: 2px solid rgba(71, 32, 234, 0.35);
      animation: pinPulse 2.2s ease-out infinite;
    }}
    @keyframes pinPulse {{
      0% {{ transform: scale(0.75); opacity: 0.7; }}
      100% {{ transform: scale(1.65); opacity: 0; }}
    }}

    @media (max-width: 400px) {{
      .brand-divider, .brand-tag {{ display: none; }}
      .ledger {{ gap: 8px; }}
      .ledger-cell + .ledger-cell {{ padding-left: 10px; }}
      .ledger-val {{ font-size: 14.5px; }}
    }}
  </style>
</head>
<body>
  <div class="shell">
    <header class="topbar">
      <div class="brand-group">
        <span class="brand">halo<span class="dot">.</span></span>
        <span class="brand-divider" aria-hidden="true"></span>
        <span class="brand-tag">Live trip update</span>
      </div>
      <div class="topbar-right">
        <button id="refresh-btn" class="refresh-btn" type="button" aria-label="Refresh trip status">
          <svg id="refresh-icon" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M21 12a9 9 0 1 1-2.64-6.36M21 4v5h-5"/>
          </svg>
          <span>Refresh</span>
        </button>
      </div>
    </header>

    <main class="grid">
      <section class="info-col">
        <div id="status-line" class="status-line live">
          <span class="sdot" aria-hidden="true"></span>
          <span id="status-text">On the way</span>
          <span class="status-sep" aria-hidden="true">/</span>
          <span id="route-eyebrow" class="route-eyebrow">Trip</span>
        </div>

        <div id="safe-mark" class="safe-mark hidden" aria-hidden="true">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 4 4L19 6"/></svg>
        </div>

        <h1 id="headline" class="hero-title">—</h1>
        <p id="sub" class="hero-sub">Checking the latest status…</p>

        <div id="journey-rail" class="journey-rail">
          <div class="rail-bar">
            <div id="rail-fill" class="rail-fill"></div>
            <div id="rail-knob" class="rail-knob"></div>
          </div>
          <div class="rail-endpoints">
            <span><small>From</small><b id="lbl-origin">Start</b></span>
            <span class="end-right"><small>To</small><b id="lbl-dest">Destination</b></span>
          </div>
        </div>

        <div class="ledger">
          <div class="ledger-cell">
            <div class="ledger-label">Departed</div>
            <div id="started" class="ledger-val">—</div>
          </div>
          <div class="ledger-cell">
            <div class="ledger-label">Expected</div>
            <div id="eta" class="ledger-val">—</div>
          </div>
          <div class="ledger-cell">
            <div id="third-label" class="ledger-label">Mode</div>
            <div id="third-val" class="ledger-val">—</div>
          </div>
        </div>

        <div id="vehicle-row" class="meta-line hidden">
          <span class="meta-label">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 11l2-5h10l2 5M3 16v-3a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v3M5 16v2m14-2v2M7 13.5h.01M17 13.5h.01"/></svg>
            Vehicle
          </span>
          <span id="plate-val" class="plate"></span>
        </div>

        <blockquote id="note-box" class="note-quote hidden"></blockquote>

        <div id="timeline-block" class="timeline-block hidden">
          <h2 class="block-kicker">Activity</h2>
          <div id="timeline" class="timeline"></div>
        </div>
      </section>

      <aside class="map-col">
        <div id="map-frame" class="visual-frame hidden">
          <div id="map"></div>
          <div class="map-bar">
            <div class="map-bar-meta">
              <strong>Live location</strong>
              <span id="map-updated">Updated just now</span>
            </div>
            <a id="map-link" class="map-open" href="#" target="_blank" rel="noopener noreferrer">
              <span>Maps</span>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17 17 7M9 7h8v8"/></svg>
            </a>
          </div>
        </div>

        <div id="privacy-frame" class="visual-frame">
          <div class="privacy-canvas">
            <div>
              <div class="privacy-icon" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3m-4 4v3"/></svg>
              </div>
              <div class="route-sketch" aria-hidden="true">
                <span class="sketch-node"></span>
                <span class="sketch-line"></span>
                <span class="sketch-node end"></span>
              </div>
            </div>
            <div class="privacy-copy">
              <strong id="privacy-title">Updates only.</strong>
              <span id="privacy-sub">Live GPS stays private on this link. You’ll still see departure, ETA, and safe arrival updates automatically.</span>
            </div>
          </div>
        </div>
      </aside>
    </main>

    <footer class="footer">
      <span id="updated-row">No app required · Auto-updates every 15s</span>
      <span id="footer">Link expires automatically when the trip ends.</span>
    </footer>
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
      const mapFrame = document.getElementById('map-frame');
      const privacyFrame = document.getElementById('privacy-frame');
      const loc = data.location;
      if (!loc || typeof loc.latitude !== 'number' || typeof L === 'undefined') {{
        mapFrame.classList.add('hidden');
        privacyFrame.classList.remove('hidden');
        return;
      }}
      mapFrame.classList.remove('hidden');
      privacyFrame.classList.add('hidden');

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
        liveMarker = L.marker([lat, lng], {{
          icon: L.divIcon({{
            className: '',
            html: '<div class="live-pin"></div>',
            iconSize: [18, 18],
            iconAnchor: [9, 9],
          }}),
        }}).addTo(mapInstance);
      }} else {{
        liveMarker.setLatLng([lat, lng]);
      }}

      const pts = [[lat, lng]];
      if (data.origin_coords) {{
        const o = [data.origin_coords.latitude, data.origin_coords.longitude];
        pts.push(o);
        if (!originMarker) {{
          originMarker = L.circleMarker(o, {{ radius: 5.5, color: '#FFFFFF', weight: 2, fillColor: '#705D73', fillOpacity: 1 }}).addTo(mapInstance);
        }}
      }}
      if (data.destination_coords) {{
        const d = [data.destination_coords.latitude, data.destination_coords.longitude];
        pts.push(d);
        if (!destMarker) {{
          destMarker = L.circleMarker(d, {{ radius: 6.5, color: '#FFFFFF', weight: 2.5, fillColor: '#167262', fillOpacity: 1 }}).addTo(mapInstance);
        }}
      }}
      if (pts.length >= 2) {{
        if (!routeLine) {{
          routeLine = L.polyline(pts, {{ color: '#4720EA', weight: 3, opacity: 0.72 }}).addTo(mapInstance);
        }} else {{
          routeLine.setLatLngs(pts);
        }}
      }}
      setTimeout(() => {{
        mapInstance.invalidateSize();
        mapInstance.fitBounds(L.latLngBounds(pts).pad(0.28), {{ maxZoom: 15 }});
      }}, 30);
    }}

    function render(data) {{
      const statusLine = document.getElementById('status-line');
      const statusText = document.getElementById('status-text');
      const routeEyebrow = document.getElementById('route-eyebrow');
      const safeMark = document.getElementById('safe-mark');
      const headline = document.getElementById('headline');
      const sub = document.getElementById('sub');
      const railFill = document.getElementById('rail-fill');
      const railKnob = document.getElementById('rail-knob');
      const started = document.getElementById('started');
      const eta = document.getElementById('eta');
      const thirdLabel = document.getElementById('third-label');
      const thirdVal = document.getElementById('third-val');
      const vehicleRow = document.getElementById('vehicle-row');
      const noteBox = document.getElementById('note-box');
      const timelineBlock = document.getElementById('timeline-block');
      const timeline = document.getElementById('timeline');
      const privacyTitle = document.getElementById('privacy-title');
      const privacySub = document.getElementById('privacy-sub');
      const footer = document.getElementById('footer');

      document.getElementById('lbl-origin').textContent = data.origin_label;
      document.getElementById('lbl-dest').textContent = data.destination_label;
      routeEyebrow.textContent = `${{data.origin_label}} to ${{data.destination_label}}`;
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

      const pct = Math.max(3, Math.min(100, Math.round((data.progress || 0) * 100)));
      railFill.style.width = `${{pct}}%`;
      railKnob.style.left = `${{pct}}%`;

      if (data.status === 'arrived') {{
        statusLine.className = 'status-line safe';
        statusText.textContent = 'Arrived safe';
        safeMark.classList.remove('hidden');
        headline.textContent = `${{data.first_name}} arrived safe.`;
        sub.innerHTML = `Checked in at <strong>${{fmtTime(data.closed_at || data.expected_arrival_at)}}</strong> at ${{esc(data.destination_label)}}.`;
        railFill.className = 'rail-fill safe';
        railFill.style.width = '100%';
        railKnob.className = 'rail-knob safe';
        railKnob.style.left = '100%';
        privacyTitle.textContent = 'Sharing ended.';
        privacySub.textContent = 'Live updates and location closed automatically the moment they arrived safe.';
        footer.textContent = 'This Halo link is now closed.';
        document.getElementById('refresh-btn').classList.add('hidden');
        if (pollTimer) {{ clearInterval(pollTimer); pollTimer = null; }}
      }} else if (data.expired || data.status === 'cancelled' || data.status === 'expired') {{
        statusLine.className = 'status-line expired';
        statusText.textContent = 'Closed';
        safeMark.classList.add('hidden');
        headline.textContent = 'This link has closed.';
        sub.textContent = 'For privacy, live updates and location data are no longer available.';
        privacyTitle.textContent = 'Location cleared.';
        privacySub.textContent = 'Halo tracking links close automatically once a trip ends.';
        footer.textContent = 'No location data is stored on this page.';
        document.getElementById('refresh-btn').classList.add('hidden');
        if (pollTimer) {{ clearInterval(pollTimer); pollTimer = null; }}
      }} else {{
        safeMark.classList.add('hidden');
        const dueMs = Date.parse(data.expected_arrival_at);
        const minsLeft = Math.max(0, Math.ceil((dueMs - Date.now()) / 60000));
        const etaClock = fmtTime(data.expected_arrival_at);

        if (data.status === 'overdue') {{
          statusLine.className = 'status-line overdue live';
          statusText.textContent = 'Overdue';
          headline.innerHTML = `Check-in<br>overdue.`;
          sub.innerHTML = `${{esc(data.first_name)}} hasn’t checked in yet. Expected arrival was <strong>${{etaClock}}</strong>.`;
          railFill.className = 'rail-fill overdue';
          railKnob.className = 'rail-knob overdue';
        }} else if (Date.now() >= dueMs) {{
          statusLine.className = 'status-line grace live';
          statusText.textContent = 'Grace period';
          headline.innerHTML = `Arriving<br>shortly.`;
          sub.innerHTML = `Expected at <strong>${{etaClock}}</strong>. Waiting for ${{esc(data.first_name)}} to check in.`;
          railFill.className = 'rail-fill grace';
          railKnob.className = 'rail-knob grace';
        }} else {{
          statusLine.className = 'status-line live';
          statusText.textContent = 'Live';
          headline.innerHTML = `${{esc(data.destination_label)}}<br>by ${{etaClock}}.`;
          sub.innerHTML = minsLeft > 0
            ? `<strong>${{esc(data.first_name)}}</strong> is on the way · about <strong>${{minsLeft}} min</strong> remaining.`
            : `<strong>${{esc(data.first_name)}}</strong> is arriving now.`;
          railFill.className = 'rail-fill';
          railKnob.className = 'rail-knob';
        }}
      }}

      updateMap(data);

      const events = Array.isArray(data.events) ? data.events : [];
      if (events.length) {{
        timelineBlock.classList.remove('hidden');
        timeline.innerHTML = events.map(ev => {{
          const dotCls = ev.kind === 'arrived'
            ? 'ev-dot arrived'
            : ev.kind === 'overdue'
              ? 'ev-dot overdue'
              : ev.kind === 'cancelled'
                ? 'ev-dot neutral'
                : 'ev-dot';
          return `<div class="ev"><div class="ev-rail"><span class="${{dotCls}}"></span></div><span class="ev-stem" aria-hidden="true"></span><div class="ev-label">${{esc(ev.label)}}</div><div class="ev-time">${{fmtTime(ev.at)}}</div></div>`;
        }}).join('');
      }} else {{
        timelineBlock.classList.add('hidden');
      }}
    }}

    async function poll() {{
      const icon = document.getElementById('refresh-icon');
      icon.classList.add('spin');
      try {{
        const res = await fetch(`/api/v1/share/${{TOKEN}}/`, {{ cache: 'no-store' }});
        if (!res.ok) return;
        currentData = await res.json();
        lastFetchedAt = Date.now();
        render(currentData);
      }} catch (_e) {{
      }} finally {{
        icon.classList.remove('spin');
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
