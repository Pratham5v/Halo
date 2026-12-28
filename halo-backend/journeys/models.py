import uuid

from django.conf import settings
from django.db import models


class TravelMode(models.TextChoices):
    WALK = "walk", "Walk"
    TRANSIT = "transit", "Transit"
    CAB = "cab", "Cab"
    DRIVE = "drive", "Drive"


class SavedTrip(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="saved_trips")
    name = models.CharField(max_length=80)
    origin_label = models.CharField(max_length=120)
    destination_label = models.CharField(max_length=120)
    estimated_minutes = models.PositiveSmallIntegerField()
    origin_place = models.JSONField(null=True, blank=True)
    destination_place = models.JSONField(null=True, blank=True)
    origin_current = models.BooleanField(default=False)
    default_mode = models.CharField(max_length=7, choices=TravelMode.choices, default=TravelMode.CAB)
    default_grace_minutes = models.PositiveSmallIntegerField(default=10)
    default_circle = models.ForeignKey("circles.Circle", null=True, blank=True, on_delete=models.SET_NULL)
    quick_access = models.BooleanField(default=True)
    is_pinned = models.BooleanField(default=False)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["owner"], condition=models.Q(is_pinned=True), name="one_pinned_saved_trip"),
        ]


class Journey(models.Model):
    class Status(models.TextChoices):
        ACTIVE = "active"
        OVERDUE = "overdue"
        ARRIVED = "arrived"
        CANCELLED = "cancelled"

    TravelMode = TravelMode

    class SharingMode(models.TextChoices):
        UPDATES_ONLY = "updates_only", "Trip updates only"
        DEMO_ROUTE = "demo_route", "Trip updates and demo route"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    sender = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="sent_journeys")
    circle = models.ForeignKey("circles.Circle", on_delete=models.PROTECT)
    saved_trip = models.ForeignKey(SavedTrip, null=True, on_delete=models.SET_NULL)
    live_session = models.UUIDField(null=True, editable=False)
    live_recipients = models.JSONField(default=list, blank=True)
    live_point = models.JSONField(null=True, blank=True)
    had_live_sharing = models.BooleanField(default=False)
    trip_snapshot = models.JSONField(default=dict, blank=True)
    is_checkin = models.BooleanField(default=False)
    note = models.CharField(max_length=200, blank=True, default="")
    travel_mode = models.CharField(max_length=7, choices=TravelMode.choices, blank=True, default="")
    vehicle_plate = models.CharField(max_length=20, blank=True, default="")
    sharing_mode = models.CharField(max_length=12, choices=SharingMode.choices, default=SharingMode.UPDATES_ONLY)
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.ACTIVE)
    expected_arrival_at = models.DateTimeField()
    alert_at = models.DateTimeField()
    started_at = models.DateTimeField()
    closed_at = models.DateTimeField(null=True)
    updated_at = models.DateTimeField(auto_now=True)
    recipients = models.ManyToManyField(settings.AUTH_USER_MODEL, through="JourneyRecipient", related_name="received_journeys")

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["sender"],
                condition=models.Q(status__in=["active", "overdue"]),
                name="one_open_journey_per_sender",
            ),
            models.CheckConstraint(condition=models.Q(alert_at__gt=models.F("expected_arrival_at")), name="alert_after_eta"),
        ]
        indexes = [
            models.Index(fields=["alert_at"], condition=models.Q(status="active"), name="active_journeys_by_deadline")
        ]


class WorkShift(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    manager = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    label = models.CharField(max_length=100)
    day = models.DateField()
    completed_at = models.DateTimeField(null=True)


class ShiftMember(models.Model):
    class Duty(models.TextChoices):
        TRAVEL = "travel"
        REMOTE = "remote"
        LEAVE = "leave"
        OPT_OUT = "opt_out"

    shift = models.ForeignKey(WorkShift, related_name="members", on_delete=models.CASCADE)
    employee = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    duty = models.CharField(max_length=10, choices=Duty.choices)
    journey = models.OneToOneField(Journey, null=True, on_delete=models.PROTECT)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["shift", "employee"], name="one_member_per_shift")]


class WorkMessage(models.Model):
    shift = models.ForeignKey(WorkShift, on_delete=models.CASCADE, related_name="messages")
    # No member means a manager announcement to the entire roster.
    member = models.ForeignKey(ShiftMember, null=True, on_delete=models.CASCADE)
    sender = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    body = models.CharField(max_length=1000)
    sent_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        indexes = [models.Index(fields=["shift", "member", "-id"], name="work_thread_latest")]


class JourneyRecipient(models.Model):
    journey = models.ForeignKey(Journey, on_delete=models.CASCADE)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    revoked = models.BooleanField(default=False)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["journey", "user"], name="unique_journey_recipient")]


class JourneyEvent(models.Model):
    class Kind(models.TextChoices):
        DEPARTED = "departed"
        ETA_UPDATED = "eta_updated"
        ARRIVED = "arrived"
        OVERDUE = "overdue"
        CANCELLED = "cancelled"
        CONTACT_ATTEMPT = "contact_attempt"
        FOLLOW_UP_REQUESTED = "follow_up_requested"
        FOLLOW_UP_ACCEPTED = "follow_up_accepted"

    journey = models.ForeignKey(Journey, on_delete=models.CASCADE, related_name="events")
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True)
    kind = models.CharField(max_length=25, choices=Kind.choices)
    recorded_at = models.DateTimeField(auto_now_add=True)
    data = models.JSONField(default=dict)


class TravelTrip(models.Model):
    class Status(models.TextChoices):
        ACTIVE = "active"
        COMPLETED = "completed"
        EXPIRED = "expired"

    class Scope(models.TextChoices):
        CITY = "city"
        ABROAD = "abroad"

    class TransportMode(models.TextChoices):
        ROAD = "road"
        TRAIN = "train"
        BUS = "bus"
        FLIGHT = "flight"

    class Phase(models.TextChoices):
        TRANSIT = "transit"
        ARRIVED = "arrived"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="travel_trips")
    title = models.CharField(max_length=120)
    scope = models.CharField(max_length=12, choices=Scope.choices, default=Scope.CITY)
    transport_mode = models.CharField(
        max_length=12, choices=TransportMode.choices, default=TransportMode.ROAD
    )
    phase = models.CharField(max_length=12, choices=Phase.choices, default=Phase.TRANSIT)
    country_code = models.CharField(max_length=8, blank=True, default="IN")
    home_timezone = models.CharField(max_length=64, blank=True, default="Asia/Kolkata")
    destination_timezone = models.CharField(max_length=64, blank=True, default="Asia/Kolkata")
    origin_label = models.CharField(max_length=120)
    origin_place = models.JSONField(null=True, blank=True)
    destination_label = models.CharField(max_length=120)
    destination_place = models.JSONField(null=True, blank=True)
    leaving_at = models.DateTimeField()
    returning_at = models.DateTimeField()
    arrived_at = models.DateTimeField(null=True, blank=True)
    stay_name = models.CharField(max_length=120, blank=True, default="")
    stay_place = models.JSONField(null=True, blank=True)
    safe_places = models.JSONField(default=list, blank=True)
    pocket_checklist = models.JSONField(default=list, blank=True)
    stops = models.JSONField(default=list, blank=True)
    active_stop_index = models.PositiveSmallIntegerField(default=0)
    audience_circle_ids = models.JSONField(default=list, blank=True)
    audience_contacts = models.JSONField(default=list, blank=True)
    offline_saved = models.BooleanField(default=False)
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.ACTIVE)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        indexes = [
            models.Index(fields=["owner", "status", "-created_at"], name="travel_trip_owner_status"),
        ]


class JourneyShareLink(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    journey = models.ForeignKey(Journey, on_delete=models.CASCADE, related_name="share_links")
    token = models.CharField(max_length=64, unique=True, db_index=True)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    include_location = models.BooleanField(default=False)
    expires_at = models.DateTimeField()
    revoked_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        indexes = [
            models.Index(fields=["journey", "revoked_at", "-created_at"], name="share_link_journey_active"),
        ]


class IdempotentAction(models.Model):
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    key = models.CharField(max_length=128)
    fingerprint = models.CharField(max_length=64)
    status_code = models.PositiveSmallIntegerField()
    response = models.JSONField()

    class Meta:
        constraints = [models.UniqueConstraint(fields=["actor", "key"], name="unique_action_key_per_actor")]
