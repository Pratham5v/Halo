from datetime import datetime, timedelta
from math import isfinite
from uuid import uuid4

from django.utils import timezone
from django.utils.dateparse import parse_datetime

from django.conf import settings
from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import Exists, OuterRef, Prefetch
from django.shortcuts import get_object_or_404
from drf_spectacular.utils import OpenApiParameter, extend_schema, extend_schema_field
from rest_framework import generics, serializers
from rest_framework.response import Response
from rest_framework.views import APIView

from circles.models import Membership
from followups.models import FollowUp
from notifications.models import InboxItem

from . import services
from .models import Journey, JourneyEvent, JourneyRecipient, SavedTrip

ACTION_KEY = OpenApiParameter("Idempotency-Key", str, OpenApiParameter.HEADER, required=True)
RECENT_JOURNEY_LIMIT = 3
FINISHED_STATUSES = (Journey.Status.ARRIVED, Journey.Status.CANCELLED)


class TripSummarySerializer(serializers.ModelSerializer):
    estimated_minutes = serializers.IntegerField(min_value=1, max_value=1440)

    class Meta:
        model = SavedTrip
        fields = ["id", "name", "origin_label", "destination_label", "estimated_minutes"]


class PlaceSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=120)
    address = serializers.CharField(max_length=300, allow_blank=True)
    latitude = serializers.FloatField(min_value=-90, max_value=90)
    longitude = serializers.FloatField(min_value=-180, max_value=180)

    def validate(self, attrs):
        if not all(isfinite(attrs[key]) for key in ("latitude", "longitude")):
            raise serializers.ValidationError("Choose a valid map location.")
        return attrs


class SavedTripSerializer(TripSummarySerializer):
    origin_place = PlaceSerializer(allow_null=True, required=False)
    destination_place = PlaceSerializer(allow_null=True, required=False)
    default_grace_minutes = serializers.IntegerField(min_value=1, max_value=60, required=False)
    default_circle_id = serializers.UUIDField(allow_null=True, required=False)

    class Meta(TripSummarySerializer.Meta):
        fields = TripSummarySerializer.Meta.fields + [
            "origin_place", "destination_place", "origin_current", "default_mode",
            "default_grace_minutes", "default_circle_id", "is_pinned", "quick_access",
        ]

    def validate_default_circle_id(self, value):
        if value is not None and not Membership.objects.filter(
            circle_id=value, user=self.context["request"].user, active=True
        ).exists():
            raise serializers.ValidationError("Choose a circle you belong to.")
        return value

    def validate(self, attrs):
        if attrs.get("origin_current", getattr(self.instance, "origin_current", False)):
            attrs["origin_label"] = "Current location"
            attrs["origin_place"] = None
        return attrs


class SavedTripScope:
    serializer_class = SavedTripSerializer

    def get_queryset(self):
        return SavedTrip.objects.filter(owner=self.request.user).order_by("-is_pinned", "name", "id")

    def unpin_other_trips(self, serializer):
        if serializer.validated_data.get("is_pinned"):
            others = self.get_queryset().filter(is_pinned=True)
            if serializer.instance is not None:
                others = others.exclude(pk=serializer.instance.pk)
            others.update(is_pinned=False)


class SavedTripView(SavedTripScope, generics.ListCreateAPIView):

    @transaction.atomic
    def perform_create(self, serializer):
        get_user_model().objects.select_for_update().get(pk=self.request.user.pk)
        self.unpin_other_trips(serializer)
        serializer.save(owner=self.request.user)


class SavedTripDetailView(SavedTripScope, generics.RetrieveUpdateDestroyAPIView):
    http_method_names = ["get", "patch", "delete", "head", "options"]

    @transaction.atomic
    def update(self, request, *args, **kwargs):
        get_user_model().objects.select_for_update().get(pk=request.user.pk)
        return super().update(request, *args, **kwargs)

    def perform_update(self, serializer):
        self.unpin_other_trips(serializer)
        serializer.save()

    @transaction.atomic
    def destroy(self, request, *args, **kwargs):
        get_user_model().objects.select_for_update().get(pk=request.user.pk)
        return super().destroy(request, *args, **kwargs)


class EtaInput(serializers.Serializer):
    expected_arrival_at = serializers.DateTimeField()


class PlannedRouteSerializer(serializers.Serializer):
    origin_label = serializers.CharField(max_length=120)
    destination_label = serializers.CharField(max_length=120)
    origin_place = PlaceSerializer(required=False, allow_null=True)
    destination_place = PlaceSerializer(required=False, allow_null=True)


class StartInput(EtaInput):
    work_shift_id = serializers.UUIDField(required=False)
    circle_id = serializers.UUIDField()
    recipient_ids = serializers.ListField(
        child=serializers.IntegerField(min_value=1), required=False, allow_empty=True
    )
    extra_recipient_ids = serializers.ListField(
        child=serializers.IntegerField(min_value=1), required=False, allow_empty=True
    )
    saved_trip_id = serializers.UUIDField(required=False)
    origin_label = serializers.CharField(max_length=120, required=False)
    route = PlannedRouteSerializer(required=False)
    is_checkin = serializers.BooleanField(default=False)
    note = serializers.CharField(max_length=200, allow_blank=True, required=False, default="")
    grace_minutes = serializers.IntegerField(min_value=1, max_value=60, default=services.DEFAULT_GRACE_MINUTES)
    travel_mode = serializers.ChoiceField(choices=Journey.TravelMode.choices, required=False)
    vehicle_plate = serializers.RegexField(r"^[A-Za-z0-9 -]*$", max_length=20, allow_blank=True, default="")
    sharing_mode = serializers.ChoiceField(choices=Journey.SharingMode.choices, default=Journey.SharingMode.UPDATES_ONLY)

    def validate(self, attrs):
        if sum((attrs["is_checkin"], "saved_trip_id" in attrs, "route" in attrs)) != 1:
            raise serializers.ValidationError("Choose a route, a saved trip, or a quick check-in.")
        if not attrs["is_checkin"] and attrs["note"]:
            raise serializers.ValidationError("Notes are available for quick check-ins.")
        mode = attrs.get("travel_mode")
        if attrs["vehicle_plate"] and mode not in (Journey.TravelMode.TRANSIT, Journey.TravelMode.CAB):
            raise serializers.ValidationError({"vehicle_plate": "A plate can be added for transit or cab."})
        if attrs["sharing_mode"] == Journey.SharingMode.DEMO_ROUTE and (
            not settings.DEMO_AUTH or not mode or "route" in attrs
        ):
            raise serializers.ValidationError({"sharing_mode": "The demo route is available for planned demo journeys."})
        if attrs["is_checkin"] and mode:
            raise serializers.ValidationError({"travel_mode": "Travel mode is available for a saved trip."})
        return attrs


class JourneyStateSerializer(serializers.ModelSerializer):
    class Meta:
        model = Journey
        fields = ["id", "status", "expected_arrival_at", "alert_at", "started_at", "closed_at", "updated_at", "is_checkin", "note"]


def circle_display_name(circle, viewer_id: int | None) -> str:
    if getattr(circle, "kind", None) == "direct":
        peer = circle.memberships.filter(active=True).exclude(user_id=viewer_id).select_related("user").first()
        if peer and peer.user.first_name:
            return peer.user.first_name
    return circle.name


class JourneySummarySerializer(JourneyStateSerializer):
    location_active = serializers.SerializerMethodField()

    def get_location_active(self, journey) -> bool:
        return bool(journey.sender_id == self.context["request"].user.pk and journey.live_session
                    and journey.live_recipients
                    and journey.status == Journey.Status.ACTIVE and journey.alert_at > timezone.now())

    sender_id = serializers.IntegerField()
    sender_name = serializers.CharField(source="sender.first_name")
    circle_id = serializers.UUIDField()
    circle_name = serializers.SerializerMethodField()

    def get_circle_name(self, journey) -> str:
        viewer_id = self.context["request"].user.pk
        return circle_display_name(journey.circle, viewer_id)
    route = serializers.SerializerMethodField()
    saved_trip_id = serializers.SerializerMethodField()
    sharing_mode = serializers.SerializerMethodField()
    circle_update_posted = serializers.SerializerMethodField()

    class Meta(JourneyStateSerializer.Meta):
        fields = JourneyStateSerializer.Meta.fields + [
            "sender_id", "sender_name", "circle_id", "circle_name", "route", "saved_trip_id",
            "sharing_mode", "circle_update_posted", "location_active",
        ]

    @extend_schema_field(TripSummarySerializer(allow_null=True))
    def get_route(self, journey):
        if self.context["request"].user.pk != journey.sender_id:
            return None
        route = journey.trip_snapshot or journey.saved_trip
        return TripSummarySerializer(route).data if route else None

    @extend_schema_field(serializers.UUIDField(allow_null=True))
    def get_saved_trip_id(self, journey):
        return journey.saved_trip_id if self.context["request"].user.pk == journey.sender_id else None

    @extend_schema_field(serializers.ChoiceField(choices=Journey.SharingMode.choices, allow_null=True))
    def get_sharing_mode(self, journey):
        return journey.sharing_mode if self.context["request"].user.pk == journey.sender_id else None

    def get_circle_update_posted(self, journey) -> bool | None:
        if self.context["request"].user.pk != journey.sender_id:
            return None
        if journey.status == Journey.Status.OVERDUE:
            return getattr(journey, "overdue_posted", None)
        if journey.status == Journey.Status.ACTIVE:
            return getattr(journey, "departure_posted", None)
        return None


class EventSerializer(serializers.ModelSerializer):
    actor_id = serializers.IntegerField(allow_null=True)

    class Meta:
        model = JourneyEvent
        fields = ["id", "kind", "actor_id", "recorded_at", "data"]


class FollowUpSerializer(serializers.ModelSerializer):
    assignee_id = serializers.IntegerField()
    assignee_name = serializers.CharField(source="assignee.first_name")

    class Meta:
        model = FollowUp
        fields = ["id", "assignee_id", "assignee_name", "status", "requested_at", "accepted_at"]


class RecipientSerializer(serializers.Serializer):
    id = serializers.IntegerField()
    name = serializers.CharField()


class RouteLabelsSerializer(serializers.Serializer):
    origin_label = serializers.CharField()
    destination_label = serializers.CharField()


class LivePoint(serializers.Serializer):
    latitude = serializers.FloatField(min_value=-90, max_value=90)
    longitude = serializers.FloatField(min_value=-180, max_value=180)
    captured_at = serializers.DateTimeField()

    def validate(self, attrs):
        now = timezone.now()
        if not all(isfinite(attrs[k]) for k in ("latitude", "longitude")):
            raise serializers.ValidationError("Invalid coordinates.")
        if not now - timedelta(minutes=2) <= attrs["captured_at"] <= now + timedelta(seconds=30):
            raise serializers.ValidationError("Use a recent position.")
        return attrs


class LiveSelection(serializers.Serializer):
    recipient_ids = serializers.ListField(child=serializers.IntegerField(min_value=1), allow_empty=True)
    link_only = serializers.BooleanField(required=False, default=False)


class LiveUpdate(LivePoint):
    session = serializers.UUIDField()


class LiveSession(serializers.Serializer):
    session = serializers.UUIDField()


def _has_active_location_link(journey, now) -> bool:
    return journey.share_links.filter(
        revoked_at__isnull=True,
        expires_at__gt=now,
        include_location=True,
    ).exists()


class JourneyLocationView(APIView):
    def owned(self, request, journey_id):
        return get_object_or_404(Journey.objects.select_for_update(), pk=journey_id, sender=request.user)

    @extend_schema(request=LiveSelection, responses=LiveSession)
    @transaction.atomic
    def post(self, request, journey_id):
        payload = LiveSelection(data=request.data)
        payload.is_valid(raise_exception=True)
        journey = self.owned(request, journey_id)
        now = timezone.now()
        if journey.status != Journey.Status.ACTIVE or journey.is_checkin or journey.alert_at <= now:
            raise services.Conflict("Only active journeys can share location.")
        link_only = bool(payload.validated_data.get("link_only", False))
        selected = set(payload.validated_data["recipient_ids"])
        if link_only and not selected:
            if not _has_active_location_link(journey, now):
                raise services.Conflict("Enable live GPS on a share link first.")
            if not journey.live_session:
                journey.live_session = uuid4()
                journey.live_recipients = []
                journey.live_point = None
                journey.save(update_fields=["live_session", "live_recipients", "live_point"])
            return Response({"session": str(journey.live_session)})
        if not selected:
            raise serializers.ValidationError("Choose at least one recipient.")
        if not selected.issubset(set(services.recipient_ids(journey))):
            raise serializers.ValidationError("Choose current journey recipients.")
        journey.live_session = uuid4()
        journey.live_recipients = sorted(selected)
        journey.live_point = None
        journey.had_live_sharing = True
        journey.save(update_fields=["live_session", "live_recipients", "live_point", "had_live_sharing"])
        return Response({"session": str(journey.live_session)})

    @extend_schema(request=LiveUpdate, responses={204: None})
    @transaction.atomic
    def put(self, request, journey_id):
        payload = LiveUpdate(data=request.data)
        payload.is_valid(raise_exception=True)
        journey = self.owned(request, journey_id)
        point = payload.validated_data
        now = timezone.now()
        has_circle_live = bool(set(journey.live_recipients).intersection(services.recipient_ids(journey)))
        has_link_live = _has_active_location_link(journey, now)
        if (journey.status != Journey.Status.ACTIVE or journey.alert_at <= now
                or journey.live_session != point.pop("session")
                or not (has_circle_live or has_link_live)):
            raise services.Conflict("Location sharing ended.")
        previous = parse_datetime(journey.live_point["captured_at"]) if journey.live_point else None
        if not previous or point["captured_at"] > previous:
            journey.live_point = LivePoint(point).data
            journey.save(update_fields=["live_point"])
        return Response(status=204)

    @extend_schema(responses={204: None})
    @transaction.atomic
    def delete(self, request, journey_id):
        services.clear_location(self.owned(request, journey_id))
        return Response(status=204)


class JourneyDetailSerializer(JourneyStateSerializer):
    sender_id = serializers.IntegerField()
    sender_name = serializers.CharField(source="sender.first_name")
    circle_id = serializers.UUIDField()
    circle_name = serializers.SerializerMethodField()

    def get_circle_name(self, journey) -> str:
        viewer_id = self.context["request"].user.pk
        return circle_display_name(journey.circle, viewer_id)
    events = EventSerializer(many=True)
    vehicle_plate = serializers.SerializerMethodField()
    route_labels = serializers.SerializerMethodField()
    uses_real_places = serializers.SerializerMethodField()
    call_number = serializers.SerializerMethodField()
    recipients = serializers.SerializerMethodField()
    follow_up = serializers.SerializerMethodField()
    saved_trip = serializers.SerializerMethodField()
    sender_destination = serializers.SerializerMethodField()
    live_point = serializers.SerializerMethodField()
    live_recipients = serializers.SerializerMethodField()
    had_live_sharing = serializers.SerializerMethodField()

    def get_had_live_sharing(self, journey) -> bool:
        return journey.sender_id == self.context["request"].user.pk and journey.had_live_sharing

    def get_live_recipients(self, journey) -> list[int]:
        if not journey.live_session or journey.status != Journey.Status.ACTIVE or journey.alert_at <= timezone.now():
            return []
        user_id = self.context["request"].user.pk
        return [uid for uid in journey.live_recipients if user_id in (uid, journey.sender_id)]

    @extend_schema_field(LivePoint(allow_null=True))
    def get_live_point(self, journey):
        return journey.live_point if self.get_live_recipients(journey) else None


    class Meta(JourneyStateSerializer.Meta):
        fields = JourneyStateSerializer.Meta.fields + [
            "sender_id", "sender_name", "circle_id", "circle_name", "sharing_mode",
            "recipients", "call_number", "events", "follow_up", "saved_trip", "travel_mode", "vehicle_plate", "route_labels", "uses_real_places", "sender_destination",
            "live_point", "live_recipients", "had_live_sharing",
        ]

    def get_call_number(self, journey) -> str | None:
        if self.context["request"].user.id == journey.sender_id:
            return None
        members = getattr(journey.circle, "active_members", None)
        if members is not None:
            consent = any(m.user_id == journey.sender_id and m.share_phone for m in members)
        else:
            consent = Membership.objects.filter(
                circle_id=journey.circle_id, user_id=journey.sender_id, active=True, share_phone=True
            ).exists()
        return (journey.sender.phone_number or None) if consent else None

    @extend_schema_field(RecipientSerializer(many=True))
    def get_recipients(self, journey) -> list:
        members = getattr(journey.circle, "active_members", None)
        recs = getattr(journey, "active_journey_recipients", None)
        if members is not None and recs is not None:
            allowed = {r.user_id for r in recs}
            return [{"id": m.user_id, "name": m.user.first_name} for m in members if m.user_id in allowed]
        return [
            {"id": member.user_id, "name": member.user.first_name}
            for member in Membership.objects.filter(
                circle_id=journey.circle_id, user_id__in=services.recipient_ids(journey)
            ).select_related("user").order_by("id")
        ]

    @extend_schema_field(FollowUpSerializer(allow_null=True))
    def get_follow_up(self, journey):
        prefetched = getattr(journey, "ordered_follow_ups", None)
        if prefetched is not None:
            follow_up = prefetched[0] if prefetched else None
        else:
            follow_up = journey.follow_ups.select_related("assignee").order_by("-requested_at").first()
        return FollowUpSerializer(follow_up).data if follow_up else None

    @extend_schema_field(TripSummarySerializer(allow_null=True))
    def get_saved_trip(self, journey):
        if self.context["request"].user.id == journey.sender_id and (journey.trip_snapshot or journey.saved_trip):
            return TripSummarySerializer(journey.trip_snapshot or journey.saved_trip).data
        return None

    @extend_schema_field(PlaceSerializer(allow_null=True))
    def get_sender_destination(self, journey):
        if self.context["request"].user.id != journey.sender_id:
            return None
        snapshot = journey.trip_snapshot or {}
        return snapshot.get("destination_place")

    def get_vehicle_plate(self, journey) -> str | None:
        if self.context["request"].user.id == journey.sender_id:
            return journey.vehicle_plate or None
        return None

    def get_uses_real_places(self, journey) -> bool:
        return bool(journey.trip_snapshot.get("uses_real_places"))

    @extend_schema_field(RouteLabelsSerializer(allow_null=True))
    def get_route_labels(self, journey):
        if (
            settings.DEMO_AUTH and journey.sharing_mode == Journey.SharingMode.DEMO_ROUTE
            and journey.status == Journey.Status.ACTIVE and (journey.trip_snapshot or journey.saved_trip)
        ):
            return RouteLabelsSerializer(journey.trip_snapshot or journey.saved_trip).data
        return None


class JourneyListView(generics.ListAPIView):
    serializer_class = JourneySummarySerializer

    def get_queryset(self):
        journeys = services.visible_journeys(self.request.user)
        if self.request.query_params.get("overview") == "true":
            deliveries = InboxItem.objects.filter(event__journey_id=OuterRef("pk"))
            journeys = journeys.exclude(sender=self.request.user, status__in=FINISHED_STATUSES).annotate(
                departure_posted=Exists(deliveries.filter(event__kind=JourneyEvent.Kind.DEPARTED)),
                overdue_posted=Exists(deliveries.filter(event__kind=JourneyEvent.Kind.OVERDUE)),
            )
        return journeys.select_related("sender", "circle", "saved_trip").order_by("-started_at")[:50]

    @extend_schema(parameters=[OpenApiParameter("overview", bool, description="Omit the sender’s finished journeys.")])
    def get(self, request, *args, **kwargs):
        return super().get(request, *args, **kwargs)

    @extend_schema(request=StartInput, responses={201: JourneyStateSerializer}, parameters=[ACTION_KEY])
    @services.idempotent
    def post(self, request):
        payload = StartInput(data=request.data)
        payload.is_valid(raise_exception=True)
        data = payload.validated_data
        journey = services.start_journey(
            request.user, circle_id=data["circle_id"], saved_trip_id=data.get("saved_trip_id"), eta=data["expected_arrival_at"],
            is_checkin=data["is_checkin"], note=data["note"], grace_minutes=data["grace_minutes"],
            travel_mode=data.get("travel_mode", ""), vehicle_plate=data["vehicle_plate"], sharing_mode=data["sharing_mode"],
            origin_label=data.get("origin_label"), route=data.get("route"),
            recipient_ids=data.get("recipient_ids"),
            extra_recipient_ids=data.get("extra_recipient_ids"),
        )
        if data.get("work_shift_id"):
            from .work_inbox import assign_commute
            assign_commute(request.user, journey, data["work_shift_id"])
        return Response(JourneyStateSerializer(journey).data, status=201)


class SaveRecentJourneyView(APIView):
    @extend_schema(request=None, responses=SavedTripSerializer)
    def post(self, request, journey_id):
        trip = services.save_recent_journey(request.user, journey_id)
        return Response(SavedTripSerializer(trip).data)


class JourneyHistorySerializer(serializers.Serializer):
    journeys = JourneySummarySerializer(many=True)
    has_more = serializers.BooleanField()


class JourneyHistoryView(APIView):
    @extend_schema(
        parameters=[OpenApiParameter("all", bool, description="Fetch the full history. The default returns three recent journeys.")],
        responses=JourneyHistorySerializer,
    )
    def get(self, request):
        journeys = Journey.objects.filter(sender=request.user, status__in=FINISHED_STATUSES).select_related(
            "sender", "circle", "saved_trip",
        ).order_by("-started_at", "-id")
        has_more = False
        if request.query_params.get("all") != "true":
            has_more = journeys[RECENT_JOURNEY_LIMIT:RECENT_JOURNEY_LIMIT + 1].exists()
            journeys = journeys[:RECENT_JOURNEY_LIMIT]
        data = JourneyHistorySerializer({"journeys": journeys, "has_more": has_more}, context={"request": request}).data
        return Response(data)


class JourneyDetailView(generics.RetrieveAPIView):
    serializer_class = JourneyDetailSerializer
    lookup_url_kwarg = "journey_id"

    def get_queryset(self):
        return services.visible_journeys(self.request.user).select_related("sender", "circle", "saved_trip").prefetch_related(
            "events",
            Prefetch("follow_ups", queryset=FollowUp.objects.select_related("assignee").order_by("-requested_at"), to_attr="ordered_follow_ups"),
            Prefetch("circle__memberships", queryset=Membership.objects.filter(active=True, user__is_active=True).select_related("user").order_by("id"), to_attr="active_members"),
            Prefetch("journeyrecipient_set", queryset=JourneyRecipient.objects.filter(revoked=False).only("journey_id", "user_id"), to_attr="active_journey_recipients"),
        )


class EtaView(APIView):
    @extend_schema(request=EtaInput, responses=JourneyStateSerializer, parameters=[ACTION_KEY])
    @services.idempotent
    def post(self, request, journey_id):
        payload = EtaInput(data=request.data)
        payload.is_valid(raise_exception=True)
        journey = get_object_or_404(Journey.objects.select_for_update(), id=journey_id, sender=request.user)
        services.update_eta(journey, payload.validated_data["expected_arrival_at"], request.user)
        return Response(JourneyStateSerializer(journey).data)


class CloseJourneyView(APIView):
    final_status = None

    @extend_schema(request=None, responses=JourneyStateSerializer, parameters=[ACTION_KEY])
    @services.idempotent
    def post(self, request, journey_id):
        journey = get_object_or_404(Journey.objects.select_for_update(), id=journey_id, sender=request.user)
        services.close_journey(journey, self.final_status, request.user)
        return Response(JourneyStateSerializer(journey).data)
