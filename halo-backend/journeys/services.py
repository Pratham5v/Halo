import hashlib
import json
from datetime import timedelta
from functools import wraps

from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework.exceptions import APIException, ValidationError
from rest_framework.response import Response
from rest_framework.utils.encoders import JSONEncoder

from accounts.models import DeviceInstallation
from circles.models import Circle, Membership
from followups.models import FollowUp
from notifications.models import InboxItem, NotificationOutbox
from sos.models import EmergencyContact

from .models import IdempotentAction, Journey, JourneyEvent, JourneyRecipient, SavedTrip

DEFAULT_GRACE_MINUTES = 10
OPEN_STATUSES = (Journey.Status.ACTIVE, Journey.Status.OVERDUE)


class Conflict(APIException):
    status_code = 409
    default_code = "conflict"


def visible_journeys(user):
    received = JourneyRecipient.objects.filter(
        user=user, revoked=False, user__is_active=True
    ).values("journey_id")
    return Journey.objects.filter(Q(sender=user) | Q(id__in=received))


def recipient_ids(journey):
    return JourneyRecipient.objects.filter(
        journey=journey, revoked=False, user__is_active=True
    ).values_list("user_id", flat=True)


def record_event(journey, kind, actor=None, data=None, audience=None):
    event = JourneyEvent.objects.create(journey=journey, kind=kind, actor=actor, data=data or {})
    if audience is None:
        audience = recipient_ids(journey)
    inbox = InboxItem.objects.bulk_create([InboxItem(user_id=user_id, event=event) for user_id in set(audience)])
    devices = DeviceInstallation.objects.filter(user_id__in=[item.user_id for item in inbox]).exclude(push_token="")
    inbox_by_user = {item.user_id: item for item in inbox}
    NotificationOutbox.objects.bulk_create(
        [NotificationOutbox(inbox_item=inbox_by_user[device.user_id], device=device) for device in devices]
    )
    return event


def idempotent(view):
    @wraps(view)
    def wrapped(self, request, *args, **kwargs):
        key = request.headers.get("Idempotency-Key", "").strip()
        if not key or len(key) > 128:
            raise ValidationError({"idempotency_key": "Provide an Idempotency-Key header (1–128 characters)."})
        body = json.dumps(request.data, sort_keys=True, cls=JSONEncoder)
        fingerprint = hashlib.sha256(f"{request.path}\n{body}".encode()).hexdigest()
        with transaction.atomic():
            get_user_model().objects.select_for_update().get(pk=request.user.pk)
            previous = IdempotentAction.objects.filter(actor=request.user, key=key).first()
            if previous:
                if previous.fingerprint != fingerprint:
                    raise Conflict("This key was already used for a different request.")
                return Response(previous.response, status=previous.status_code)
            response = view(self, request, *args, **kwargs)
            IdempotentAction.objects.create(
                actor=request.user, key=key, fingerprint=fingerprint,
                status_code=response.status_code, response=json.loads(json.dumps(response.data, cls=JSONEncoder))
            )
            return response
    return wrapped


def validate_eta(eta, now):
    if not now < eta <= now + timedelta(days=1):
        raise ValidationError({"expected_arrival_at": "Choose a time in the next 24 hours."})


def start_journey(
    sender, circle_id, saved_trip_id, eta, is_checkin=False, note="", *,
    grace_minutes=DEFAULT_GRACE_MINUTES, travel_mode="", vehicle_plate="", sharing_mode=Journey.SharingMode.UPDATES_ONLY,
    origin_label=None, route=None, recipient_ids=None, extra_recipient_ids=None,
):
    now = timezone.now()
    validate_eta(eta, now)
    circle = get_object_or_404(Circle.objects.select_for_update(), id=circle_id)
    get_object_or_404(Membership, circle=circle, user=sender, active=True)
    trip = get_object_or_404(SavedTrip, id=saved_trip_id, owner=sender) if saved_trip_id else None
    trip_snapshot = {}
    if trip:
        if trip.origin_current and not origin_label:
            raise ValidationError({"origin_label": "Confirm a starting point for this trip."})
        uses_real_places = bool(trip.origin_place or trip.destination_place or trip.origin_current)
        if sharing_mode == Journey.SharingMode.DEMO_ROUTE and uses_real_places:
            raise ValidationError({"sharing_mode": "Use trip updates for journeys with real places."})
        trip_snapshot = {
            "id": str(trip.id), "name": trip.name,
            "origin_label": origin_label if trip.origin_current else trip.origin_label,
            "destination_label": trip.destination_label, "estimated_minutes": trip.estimated_minutes,
            "uses_real_places": uses_real_places,
            "origin_place": trip.origin_place,
            "destination_place": trip.destination_place,
        }
    if Journey.objects.filter(sender=sender, status__in=OPEN_STATUSES).exists():
        raise Conflict("You already have an open journey.")
    members = list(
        Membership.objects.filter(circle=circle, active=True, user__is_active=True).exclude(user=sender).values_list("user_id", flat=True)
    )
    if not members:
        raise ValidationError({"circle_id": "Invite someone to this circle before starting a journey."})
    if recipient_ids:
        allowed = set(members)
        selected = [uid for uid in dict.fromkeys(recipient_ids) if uid in allowed]
        if not selected:
            raise ValidationError({"recipient_ids": "Choose at least one active member of this circle."})
        members = selected
    if extra_recipient_ids:
        sender_circle_ids = Membership.objects.filter(user=sender, active=True).values("circle_id")
        other_circle_users = set(
            Membership.objects.filter(circle_id__in=sender_circle_ids, active=True, user__is_active=True)
            .exclude(user=sender)
            .values_list("user_id", flat=True)
        )
        linked_contact_users = set(
            EmergencyContact.objects.filter(owner=sender, halo_user__isnull=False, halo_user__is_active=True)
            .exclude(halo_user=sender)
            .values_list("halo_user_id", flat=True)
        )
        allowed_extras = other_circle_users | linked_contact_users
        extras = [uid for uid in dict.fromkeys(extra_recipient_ids) if uid in allowed_extras and uid not in members]
        members = members + extras
    journey = Journey(
        sender=sender, circle=circle, saved_trip=trip, expected_arrival_at=eta,
        alert_at=eta + timedelta(minutes=grace_minutes), started_at=now, is_checkin=is_checkin, note=note,
        travel_mode=travel_mode, vehicle_plate=vehicle_plate.upper(), sharing_mode=sharing_mode,
        trip_snapshot=trip_snapshot,
    )
    if route:
        journey.trip_snapshot = {
            **route,
            "id": str(journey.id),
            "name": f"{route['origin_label']} to {route['destination_label']}"[:80],
            "estimated_minutes": max(1, min(1440, round((eta - now).total_seconds() / 60))),
            "uses_real_places": True,
        }
    journey.save()
    JourneyRecipient.objects.bulk_create([JourneyRecipient(journey=journey, user_id=user_id) for user_id in members])
    record_event(journey, JourneyEvent.Kind.DEPARTED, sender, {"expected_arrival_at": eta.isoformat()}, audience=members)
    return journey


AUTO_QUICK_TRIP_LIMIT = 2


def _ensure_saved_trip_from_journey(journey, *, auto_only=False):
    if journey.is_checkin or journey.saved_trip_id:
        return journey.saved_trip
    snapshot = journey.trip_snapshot or {}
    origin_label = (snapshot.get("origin_label") or "").strip()
    destination_label = (snapshot.get("destination_label") or "").strip()
    estimated_minutes = snapshot.get("estimated_minutes")
    if not origin_label or not destination_label or not estimated_minutes:
        return None
    existing = SavedTrip.objects.filter(
        owner_id=journey.sender_id,
        origin_label__iexact=origin_label,
        destination_label__iexact=destination_label,
    ).first()
    if existing:
        journey.saved_trip = existing
        journey.save(update_fields=["saved_trip"])
        return existing
    if auto_only and SavedTrip.objects.filter(owner_id=journey.sender_id, quick_access=True).count() >= AUTO_QUICK_TRIP_LIMIT:
        return None
    circle = journey.circle if Membership.objects.filter(circle=journey.circle, user_id=journey.sender_id, active=True).exists() else None
    name = (snapshot.get("name") or f"{origin_label} to {destination_label}")[:80]
    trip = SavedTrip.objects.create(
        owner_id=journey.sender_id, name=name, origin_label=origin_label,
        destination_label=destination_label, estimated_minutes=max(1, min(1440, int(estimated_minutes))),
        origin_place=snapshot.get("origin_place"), destination_place=snapshot.get("destination_place"),
        default_circle=circle, default_mode=journey.travel_mode or Journey.TravelMode.CAB,
        default_grace_minutes=max(1, round((journey.alert_at - journey.expected_arrival_at).total_seconds() / 60)),
        quick_access=True,
    )
    journey.saved_trip = trip
    journey.save(update_fields=["saved_trip"])
    return trip


@transaction.atomic
def save_recent_journey(owner, journey_id):
    get_user_model().objects.select_for_update().get(pk=owner.pk)
    journey = get_object_or_404(Journey, id=journey_id, sender=owner)
    if journey.status not in (Journey.Status.ARRIVED, Journey.Status.CANCELLED) or journey.is_checkin:
        raise ValidationError("Choose a completed journey with a route to save.")
    if journey.saved_trip_id:
        return journey.saved_trip
    if not journey.trip_snapshot:
        raise ValidationError("This journey has no route to save.")
    trip = _ensure_saved_trip_from_journey(journey, auto_only=False)
    if not trip:
        raise ValidationError("This journey has no route to save.")
    return trip


def update_eta(journey, eta, actor):
    now = timezone.now()
    validate_eta(eta, now)
    if journey.status != Journey.Status.ACTIVE or journey.alert_at <= now:
        raise Conflict("The check-in deadline has passed, or this journey is closed.")
    grace = journey.alert_at - journey.expected_arrival_at
    journey.expected_arrival_at = eta
    journey.alert_at = eta + grace
    journey.save(update_fields=["expected_arrival_at", "alert_at", "updated_at"])
    record_event(journey, JourneyEvent.Kind.ETA_UPDATED, actor, {"expected_arrival_at": eta.isoformat()})


def clear_location(journey):
    journey.live_session = None
    journey.live_point = None
    journey.live_recipients = []
    journey.save(update_fields=["live_session", "live_point", "live_recipients"])


def close_journey(journey, status, actor):
    if journey.status == status:
        return
    if journey.status not in OPEN_STATUSES:
        raise Conflict("This journey is already closed.")
    clear_location(journey)
    journey.status = status
    journey.closed_at = timezone.now()
    journey.save(update_fields=["status", "closed_at", "updated_at"])
    journey.follow_ups.exclude(status=FollowUp.Status.RESOLVED).update(status=FollowUp.Status.RESOLVED)
    record_event(journey, JourneyEvent.Kind(status), actor)
    if status == Journey.Status.ARRIVED:
        # Automatically save a new user's first 2 unique completed trips as Daybook quick chips.
        _ensure_saved_trip_from_journey(journey, auto_only=True)
        from .reports import on_arrival
        on_arrival(journey)


@transaction.atomic
def mark_overdue(limit=100):
    due = list(
        Journey.objects.select_for_update(skip_locked=True)
        .filter(status=Journey.Status.ACTIVE, alert_at__lte=timezone.now()).order_by("alert_at")[:limit]
    )
    for journey in due:
        clear_location(journey)
        journey.status = Journey.Status.OVERDUE
        journey.save(update_fields=["status", "updated_at"])
        record_event(journey, JourneyEvent.Kind.OVERDUE)
        from config.analytics import capture
        capture(
            "journey_overdue",
            journey.sender_id,
            {
                "mode": journey.travel_mode or "unspecified",
                "is_checkin": bool(journey.is_checkin),
                "sharing_mode": journey.sharing_mode,
            },
            after_commit=True,
        )
    return len(due)
