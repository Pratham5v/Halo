from math import isfinite
from uuid import UUID, uuid4

from django.contrib.auth import get_user_model
from django.db import models, transaction
from django.db.models import Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from drf_spectacular.utils import extend_schema
from rest_framework import serializers
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.models import DeviceInstallation
from circles.api import CircleMessagePostcardSerializer
from circles.models import Circle, CircleMessage, Membership
from notifications.models import NotificationOutbox

from .api import PlaceSerializer
from .models import TravelTrip

User = get_user_model()


class TripStopSerializer(serializers.Serializer):
    id = serializers.CharField(max_length=64, required=False)
    title = serializers.CharField(max_length=120)
    address = serializers.CharField(max_length=300, allow_blank=True, required=False, default="")
    latitude = serializers.FloatField(min_value=-90, max_value=90, required=False, allow_null=True)
    longitude = serializers.FloatField(min_value=-180, max_value=180, required=False, allow_null=True)
    eta_minutes = serializers.IntegerField(min_value=1, max_value=1440, required=False, default=20)
    arrived_at = serializers.CharField(max_length=40, allow_blank=True, allow_null=True, required=False, default=None)

    def validate(self, attrs):
        lat = attrs.get("latitude")
        lng = attrs.get("longitude")
        if (lat is None) != (lng is None):
            raise serializers.ValidationError("Provide both latitude and longitude for a stop.")
        if lat is not None and (not isfinite(lat) or not isfinite(lng)):
            raise serializers.ValidationError("Choose valid stop coordinates.")
        attrs["id"] = (attrs.get("id") or str(uuid4()))[:64]
        return attrs


class TripContactSerializer(serializers.Serializer):
    id = serializers.CharField(max_length=80)
    name = serializers.CharField(max_length=80)
    phone = serializers.CharField(max_length=32, allow_blank=True, required=False, default="")
    halo_user_id = serializers.IntegerField(required=False, allow_null=True)


class SafePlaceSerializer(serializers.Serializer):
    class Kind(models.TextChoices):
        STAY = "stay"
        RELATIVE = "relative"
        WORK = "work"
        OTHER = "other"

    id = serializers.CharField(max_length=64, required=False)
    label = serializers.CharField(max_length=120)
    kind = serializers.ChoiceField(choices=Kind.choices, required=False, default=Kind.STAY)
    address = serializers.CharField(max_length=300, allow_blank=True, required=False, default="")
    local_note = serializers.CharField(max_length=240, allow_blank=True, required=False, default="")
    phone = serializers.CharField(max_length=32, allow_blank=True, required=False, default="")
    latitude = serializers.FloatField(min_value=-90, max_value=90, required=False, allow_null=True)
    longitude = serializers.FloatField(min_value=-180, max_value=180, required=False, allow_null=True)

    def validate(self, attrs):
        lat = attrs.get("latitude")
        lng = attrs.get("longitude")
        if (lat is None) != (lng is None):
            raise serializers.ValidationError("Provide both latitude and longitude for a place.")
        if lat is not None and (not isfinite(lat) or not isfinite(lng)):
            raise serializers.ValidationError("Choose valid place coordinates.")
        attrs["id"] = (attrs.get("id") or str(uuid4()))[:64]
        return attrs


class PocketCheckItemSerializer(serializers.Serializer):
    class Group(models.TextChoices):
        DEPARTURE = "departure"
        STEPPING_OUT = "stepping_out"

    id = serializers.CharField(max_length=64, required=False)
    label = serializers.CharField(max_length=80)
    group = serializers.ChoiceField(choices=Group.choices, required=False, default=Group.DEPARTURE)
    checked = serializers.BooleanField(required=False, default=False)

    def validate(self, attrs):
        attrs["id"] = (attrs.get("id") or str(uuid4()))[:64]
        return attrs


class TravelTripSerializer(serializers.ModelSerializer):
    origin_place = PlaceSerializer(allow_null=True, required=False)
    destination_place = PlaceSerializer(allow_null=True, required=False)
    stay_place = PlaceSerializer(allow_null=True, required=False)
    safe_places = SafePlaceSerializer(many=True, required=False, max_length=20)
    pocket_checklist = PocketCheckItemSerializer(many=True, required=False, max_length=40)
    stops = TripStopSerializer(many=True, required=False, max_length=25)
    audience_circle_ids = serializers.ListField(
        child=serializers.UUIDField(), required=False, max_length=20
    )
    audience_contacts = TripContactSerializer(many=True, required=False, max_length=30)
    title = serializers.CharField(max_length=120, required=False)
    active_stop_index = serializers.IntegerField(min_value=0, max_value=50, required=False)
    country_code = serializers.CharField(max_length=8, required=False, allow_blank=True)
    home_timezone = serializers.CharField(max_length=64, required=False, allow_blank=True)
    destination_timezone = serializers.CharField(max_length=64, required=False, allow_blank=True)

    class Meta:
        model = TravelTrip
        fields = [
            "id",
            "title",
            "scope",
            "transport_mode",
            "phase",
            "country_code",
            "home_timezone",
            "destination_timezone",
            "origin_label",
            "origin_place",
            "destination_label",
            "destination_place",
            "leaving_at",
            "returning_at",
            "arrived_at",
            "stay_name",
            "stay_place",
            "safe_places",
            "pocket_checklist",
            "stops",
            "active_stop_index",
            "audience_circle_ids",
            "audience_contacts",
            "offline_saved",
            "status",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["id", "status", "created_at", "updated_at"]

    def validate_audience_circle_ids(self, values):
        user = self.context["request"].user
        str_ids = [str(v) for v in dict.fromkeys(values)]
        if str_ids:
            owned = set(
                str(cid)
                for cid in Membership.objects.filter(
                    user=user, active=True, circle_id__in=str_ids
                ).values_list("circle_id", flat=True)
            )
            missing = [cid for cid in str_ids if cid not in owned]
            if missing:
                raise serializers.ValidationError("Choose circles you actively belong to.")
        return str_ids

    def validate(self, attrs):
        leaving = attrs.get("leaving_at", getattr(self.instance, "leaving_at", None))
        returning = attrs.get("returning_at", getattr(self.instance, "returning_at", None))
        if leaving and returning and returning <= leaving:
            raise ValidationError({"returning_at": "Return time must be after departure time."})
        origin = attrs.get("origin_label", getattr(self.instance, "origin_label", ""))
        dest = attrs.get("destination_label", getattr(self.instance, "destination_label", ""))
        if not attrs.get("title") and (not self.instance or "origin_label" in attrs or "destination_label" in attrs):
            attrs["title"] = f"{origin} to {dest}"[:120]
        if attrs.get("country_code"):
            attrs["country_code"] = attrs["country_code"].strip().upper()[:8]
        phase = attrs.get("phase", getattr(self.instance, "phase", TravelTrip.Phase.TRANSIT))
        if phase == TravelTrip.Phase.ARRIVED and not attrs.get(
            "arrived_at", getattr(self.instance, "arrived_at", None)
        ):
            attrs["arrived_at"] = timezone.now()
        return attrs


def expire_due_trips(user):
    TravelTrip.objects.filter(
        owner=user,
        status=TravelTrip.Status.ACTIVE,
        returning_at__lte=timezone.now(),
    ).update(
        status=TravelTrip.Status.EXPIRED,
        audience_circle_ids=[],
        audience_contacts=[],
        safe_places=[],
    )


class TravelTripListCreateView(APIView):
    @extend_schema(responses={200: TravelTripSerializer(many=True)})
    def get(self, request):
        expire_due_trips(request.user)
        trips = TravelTrip.objects.filter(
            owner=request.user,
            status__in=[TravelTrip.Status.ACTIVE, TravelTrip.Status.COMPLETED],
        ).order_by("-created_at")[:10]
        return Response(TravelTripSerializer(trips, many=True).data)

    @extend_schema(request=TravelTripSerializer, responses={201: TravelTripSerializer})
    @transaction.atomic
    def post(self, request):
        expire_due_trips(request.user)
        serializer = TravelTripSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        # Complete prior active trips so there is one clear active trip at a time.
        TravelTrip.objects.filter(owner=request.user, status=TravelTrip.Status.ACTIVE).update(
            status=TravelTrip.Status.COMPLETED
        )
        trip = serializer.save(owner=request.user, status=TravelTrip.Status.ACTIVE)
        return Response(TravelTripSerializer(trip).data, status=201)


class TravelTripDetailView(APIView):
    @extend_schema(responses={200: TravelTripSerializer})
    def get(self, request, trip_id):
        expire_due_trips(request.user)
        trip = get_object_or_404(TravelTrip, pk=trip_id, owner=request.user)
        return Response(TravelTripSerializer(trip).data)

    @extend_schema(request=TravelTripSerializer, responses={200: TravelTripSerializer})
    @transaction.atomic
    def patch(self, request, trip_id):
        expire_due_trips(request.user)
        trip = get_object_or_404(TravelTrip.objects.select_for_update(), pk=trip_id, owner=request.user)
        serializer = TravelTripSerializer(
            trip, data=request.data, partial=True, context={"request": request}
        )
        serializer.is_valid(raise_exception=True)
        if trip.status == TravelTrip.Status.EXPIRED:
            raise ValidationError("This trip has already ended.")
        trip = serializer.save()
        return Response(TravelTripSerializer(trip).data)

    @extend_schema(request=None, responses={204: None})
    @transaction.atomic
    def delete(self, request, trip_id):
        trip = get_object_or_404(TravelTrip, pk=trip_id, owner=request.user)
        trip.status = TravelTrip.Status.EXPIRED
        trip.audience_circle_ids = []
        trip.audience_contacts = []
        trip.safe_places = []
        trip.save(update_fields=["status", "audience_circle_ids", "audience_contacts", "safe_places", "updated_at"])
        return Response(status=204)


class TripUpdateInput(serializers.Serializer):
    class Kind(models.TextChoices):
        DEPARTED = "departed"
        ARRIVED_STOP = "arrived_stop"
        ARRIVED_CITY = "arrived_city"
        ETA_UPDATE = "eta_update"
        IM_OK = "im_ok"
        POSTCARD = "postcard"
        COMPLETED = "completed"

    kind = serializers.ChoiceField(choices=Kind.choices)
    stop_index = serializers.IntegerField(min_value=0, max_value=50, required=False)
    message = serializers.CharField(max_length=400, required=False, allow_blank=True, default="")
    postcard = CircleMessagePostcardSerializer(required=False, allow_null=True)


class TripUpdateResultSerializer(serializers.Serializer):
    trip = TravelTripSerializer()
    posted_threads = serializers.ListField(child=serializers.CharField())
    delivered_count = serializers.IntegerField()


def _resolve_dm_users(sender, contacts):
    if not contacts:
        return []
    user_ids = set()
    phones = set()
    for entry in contacts:
        if not isinstance(entry, dict):
            continue
        raw_id = entry.get("halo_user_id")
        if isinstance(raw_id, int) and raw_id != sender.id:
            user_ids.add(raw_id)
        cid = str(entry.get("id") or "")
        if cid.startswith("member:"):
            try:
                parsed = int(cid.split(":", 1)[1])
                if parsed != sender.id:
                    user_ids.add(parsed)
            except ValueError:
                pass
        phone = str(entry.get("phone") or "").strip()
        if phone:
            phones.add(phone)

    if not user_ids and not phones:
        return []

    # Authorization boundary: only DM users who share an active Circle with sender
    # or are explicitly saved in sender's emergency contacts.
    sender_circle_ids = Membership.objects.filter(user=sender, active=True).values("circle_id")
    circle_peer_ids = set(
        Membership.objects.filter(circle_id__in=sender_circle_ids, active=True)
        .exclude(user=sender)
        .values_list("user_id", flat=True)
    )
    emergency_user_ids = set(
        sender.emergency_contacts.exclude(halo_user_id__isnull=True).values_list("halo_user_id", flat=True)
    )
    emergency_phones = {
        p.strip()
        for p in sender.emergency_contacts.exclude(phone_number="").values_list("phone_number", flat=True)
        if p and p.strip()
    }

    allowed_ids = (user_ids & (circle_peer_ids | emergency_user_ids))
    allowed_phones = (phones & emergency_phones)
    if not allowed_ids and not allowed_phones:
        return []

    query = Q()
    if allowed_ids:
        query |= Q(pk__in=allowed_ids)
    if allowed_phones:
        query |= Q(phone_number__in=allowed_phones)
    return list(User.objects.filter(query, is_active=True).exclude(pk=sender.pk).distinct())


class TravelTripUpdateView(APIView):
    @extend_schema(request=TripUpdateInput, responses={200: TripUpdateResultSerializer})
    @transaction.atomic
    def post(self, request, trip_id):
        expire_due_trips(request.user)
        trip = get_object_or_404(TravelTrip.objects.select_for_update(), pk=trip_id, owner=request.user)
        if trip.status == TravelTrip.Status.EXPIRED:
            raise ValidationError("This trip has ended.")

        payload = TripUpdateInput(data=request.data)
        payload.is_valid(raise_exception=True)
        kind = payload.validated_data["kind"]
        postcard = payload.validated_data.get("postcard")
        stops = list(trip.stops or [])
        idx = payload.validated_data.get("stop_index", trip.active_stop_index)

        now_iso = timezone.now().isoformat()
        stop_title = stops[idx]["title"] if 0 <= idx < len(stops) else trip.destination_label

        if kind == TripUpdateInput.Kind.ARRIVED_STOP and 0 <= idx < len(stops):
            if stops[idx].get("arrived_at"):
                return Response(
                    {
                        "trip": TravelTripSerializer(trip).data,
                        "posted_threads": [],
                        "delivered_count": 0,
                    }
                )
            stops[idx] = {**stops[idx], "arrived_at": now_iso}
            trip.stops = stops
            if idx + 1 < len(stops):
                trip.active_stop_index = idx + 1
            else:
                # Reached destination: transition seamlessly from transit into the city/abroad phase.
                trip.phase = TravelTrip.Phase.ARRIVED
                if not trip.arrived_at:
                    trip.arrived_at = timezone.now()
        elif kind == TripUpdateInput.Kind.ARRIVED_CITY:
            trip.phase = TravelTrip.Phase.ARRIVED
            if not trip.arrived_at:
                trip.arrived_at = timezone.now()
        elif kind == TripUpdateInput.Kind.COMPLETED:
            trip.status = TravelTrip.Status.COMPLETED

        body = (payload.validated_data.get("message") or "").strip()
        if not body:
            if kind == TripUpdateInput.Kind.DEPARTED:
                body = f"Trip started: {trip.origin_label} to {trip.destination_label}."
            elif kind == TripUpdateInput.Kind.ARRIVED_STOP:
                body = f"Arrived safe at {stop_title} ({trip.title})."
            elif kind == TripUpdateInput.Kind.ARRIVED_CITY:
                body = f"Arrived safely in {trip.destination_label}."
            elif kind == TripUpdateInput.Kind.ETA_UPDATE:
                body = f"Travel ETA update for {trip.title}."
            elif kind == TripUpdateInput.Kind.POSTCARD:
                body = f"Postcard from {trip.destination_label}."
            elif kind == TripUpdateInput.Kind.IM_OK:
                body = f"I'm OK in {trip.destination_label}."
            else:
                body = f"Trip completed: arrived safe for {trip.title}."

        trip.save()

        posted_threads = []
        notified_users = set()

        circle_uuids = []
        for raw_cid in trip.audience_circle_ids or []:
            try:
                circle_uuids.append(UUID(str(raw_cid)))
            except ValueError:
                pass

        active_circles = list(
            Circle.objects.filter(
                id__in=circle_uuids,
                memberships__user=request.user,
                memberships__active=True,
            ).distinct()
        )

        # Batch-load memberships across all selected circles in one query.
        members_by_circle = {}
        if active_circles:
            for circle_id, member_uid in (
                Membership.objects.filter(
                    circle_id__in=[c.id for c in active_circles],
                    active=True,
                    user__is_active=True,
                )
                .exclude(user=request.user)
                .values_list("circle_id", "user_id")
            ):
                members_by_circle.setdefault(circle_id, []).append(member_uid)

        messages_to_notify = []
        for circle in active_circles:
            msg = CircleMessage.objects.create(
                circle=circle,
                sender=request.user,
                body=body[:500],
                is_ping=False,
                postcard=postcard,
            )
            posted_threads.append(f"circle:{circle.id}")
            fresh_ids = [uid for uid in members_by_circle.get(circle.id, []) if uid not in notified_users]
            notified_users.update(fresh_ids)
            if fresh_ids:
                messages_to_notify.append((msg, fresh_ids))

        dm_users = _resolve_dm_users(request.user, trip.audience_contacts)
        for peer in dm_users:
            msg = CircleMessage.objects.create(
                recipient=peer,
                sender=request.user,
                body=body[:500],
                is_ping=False,
                postcard=postcard,
            )
            posted_threads.append(f"dm:{peer.id}")
            if peer.id not in notified_users:
                notified_users.add(peer.id)
                messages_to_notify.append((msg, [peer.id]))

        # Batch-load push devices for all notified users in one query.
        if notified_users and messages_to_notify:
            devices_by_user = {}
            for device in DeviceInstallation.objects.filter(user_id__in=notified_users).exclude(push_token=""):
                devices_by_user.setdefault(device.user_id, []).append(device)
            outbox = [
                NotificationOutbox(circle_message=msg, device=device)
                for msg, target_ids in messages_to_notify
                for uid in target_ids
                for device in devices_by_user.get(uid, [])
            ]
            if outbox:
                NotificationOutbox.objects.bulk_create(outbox)

        return Response(
            {
                "trip": TravelTripSerializer(trip).data,
                "posted_threads": posted_threads,
                "delivered_count": len(notified_users),
            }
        )
