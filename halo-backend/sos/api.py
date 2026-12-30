from math import isfinite

from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import Count, Q
from django.shortcuts import get_object_or_404
from django.utils.decorators import method_decorator
from django.views.decorators.cache import never_cache
from rest_framework import generics, serializers, status
from rest_framework.response import Response

from drf_spectacular.utils import extend_schema, extend_schema_field

from circles.models import Membership
from journeys.services import idempotent

from .models import EmergencyContact, RecipientResponse, SOSAlert, SOSIncident
from .services import attach_location, record_recipient_response, resolve_incident, shared_memberships, start_incident, visible_alerts, visible_incidents


class EmergencyContactSerializer(serializers.ModelSerializer):
    halo_user_id = serializers.IntegerField(required=False, allow_null=True, min_value=1)
    phone_number = serializers.CharField(required=False, allow_blank=True, max_length=16)

    class Meta:
        model = EmergencyContact
        fields = ["id", "name", "phone_number", "relationship", "halo_user_id"]

    def validate_phone_number(self, value):
        value = (value or "").strip()
        if not value:
            return ""
        import re
        if not re.match(r"^\+[1-9][0-9]{1,14}$", value):
            raise serializers.ValidationError("Enter a phone number with its country code, for example +919876543210.")
        return value

    def validate(self, attrs):
        number = attrs.get("phone_number", getattr(self.instance, "phone_number", "")) or ""
        halo_user_id = attrs.get("halo_user_id", getattr(self.instance, "halo_user_id", None))
        if not number and halo_user_id is None:
            raise serializers.ValidationError({"phone_number": "Enter a phone number or link a Circle member."})
        return attrs

    @transaction.atomic
    def save(self, **kwargs):
        owner = self.context["request"].user
        get_user_model().objects.select_for_update().get(pk=owner.pk)
        if self.instance is not None:
            self.instance = get_object_or_404(
                EmergencyContact.objects.select_for_update(), pk=self.instance.pk, owner=owner,
            )
        number = self.validated_data.get("phone_number")
        if number:
            duplicates = EmergencyContact.objects.filter(owner=owner, phone_number=number)
            if self.instance is not None:
                duplicates = duplicates.exclude(pk=self.instance.pk)
            if duplicates.exists():
                raise serializers.ValidationError({"phone_number": "This emergency contact number is already saved."})
        halo_user_id = self.validated_data.get("halo_user_id")
        if halo_user_id is not None:
            if halo_user_id == owner.pk or not shared_memberships(owner.pk).filter(user_id=halo_user_id).exists():
                raise serializers.ValidationError({"halo_user_id": "Choose a person from a shared Circle."})
            linked = EmergencyContact.objects.filter(owner=owner, halo_user_id=halo_user_id)
            if self.instance is not None:
                linked = linked.exclude(pk=self.instance.pk)
            if linked.exists():
                raise serializers.ValidationError({"halo_user_id": "This Halo member is already linked to an emergency contact."})
        return super().save(owner=owner, **kwargs)


class EmergencyContactListView(generics.ListCreateAPIView):
    serializer_class = EmergencyContactSerializer

    def get_queryset(self):
        return EmergencyContact.objects.filter(owner=self.request.user).order_by("name", "id")


class EmergencyContactDetailView(generics.RetrieveUpdateDestroyAPIView):
    serializer_class = EmergencyContactSerializer

    def get_queryset(self):
        return EmergencyContact.objects.filter(owner=self.request.user)


class SOSIncidentInput(serializers.Serializer):
    work_shift_id = serializers.UUIDField(required=False)
    journey_id = serializers.UUIDField(required=False)
    circle_id = serializers.UUIDField(required=False)
    notify_contacts = serializers.BooleanField(required=False, default=False)


class SOSLocationSerializer(serializers.Serializer):
    latitude = serializers.FloatField(min_value=-90, max_value=90)
    longitude = serializers.FloatField(min_value=-180, max_value=180)
    accuracy = serializers.FloatField(min_value=0, required=False, allow_null=True)
    captured_at = serializers.DateTimeField()

    def validate(self, attrs):
        if any(not isfinite(value) for value in (attrs["latitude"], attrs["longitude"], attrs.get("accuracy") or 0)):
            raise serializers.ValidationError("Provide a valid location reading.")
        return attrs


class SOSResponseInput(serializers.Serializer):
    status = serializers.ChoiceField(choices=RecipientResponse.Status.choices)


class SOSResponseSerializer(serializers.ModelSerializer):
    user_id = serializers.IntegerField(source="recipient_id", read_only=True)
    name = serializers.CharField(source="recipient.first_name", read_only=True)
    avatar = serializers.CharField(source="recipient.avatar", read_only=True)

    class Meta:
        model = RecipientResponse
        fields = ["user_id", "name", "avatar", "status", "updated_at"]
        read_only_fields = fields


class SOSIncidentSerializer(serializers.ModelSerializer):
    sender_id = serializers.IntegerField(read_only=True)
    sender_name = serializers.CharField(source="sender.first_name", read_only=True)
    sender_avatar = serializers.CharField(source="sender.avatar", read_only=True)
    sender_phone = serializers.SerializerMethodField()
    circle_id = serializers.UUIDField(read_only=True, allow_null=True)
    journey_id = serializers.SerializerMethodField()
    recipient_count = serializers.SerializerMethodField()
    location = serializers.SerializerMethodField()
    responses = serializers.SerializerMethodField()

    class Meta:
        model = SOSIncident
        fields = ["id", "sender_id", "sender_name", "sender_avatar", "sender_phone", "journey_id", "circle_id", "status",
                  "started_at", "resolved_at", "recipient_count", "location", "responses"]
        read_only_fields = fields

    def get_journey_id(self, incident) -> str | None:
        if incident.sender_id == self.context["request"].user.pk and incident.journey_id:
            return str(incident.journey_id)
        return None

    def get_sender_phone(self, incident) -> str | None:
        recipient = self.context["request"].user
        if incident.status != SOSIncident.Status.ACTIVE or recipient.pk == incident.sender_id:
            return None
        number = incident.sender.phone_number
        if number:
            permission = Membership.objects.filter(
                user_id=incident.sender_id, active=True, share_phone=True,
                circle__memberships__user=recipient, circle__memberships__active=True,
            )
            if incident.circle_id:
                permission = permission.filter(circle_id=incident.circle_id)
            if permission.exists():
                return number
        return EmergencyContact.objects.filter(
            owner=recipient, halo_user_id=incident.sender_id,
        ).exclude(phone_number="").values_list("phone_number", flat=True).first()

    def get_recipient_count(self, incident) -> int | None:
        if incident.sender_id == self.context["request"].user.pk:
            if hasattr(incident, "raised_count"):
                return incident.raised_count
            return incident.alerts.filter(kind=SOSAlert.Kind.RAISED).count()
        return None

    @extend_schema_field(SOSLocationSerializer(allow_null=True))
    def get_location(self, incident):
        if incident.status == SOSIncident.Status.ACTIVE:
            return incident.location
        return None

    @extend_schema_field(SOSResponseSerializer(many=True))
    def get_responses(self, incident):
        viewer = self.context["request"].user
        items = list(incident.responses.all())
        if viewer.pk != incident.sender_id:
            items = [item for item in items if item.recipient_id == viewer.pk]
        items.sort(key=lambda item: (item.updated_at, item.pk or 0), reverse=True)
        return SOSResponseSerializer(items, many=True).data


@method_decorator(never_cache, name="dispatch")
class SOSIncidentListView(generics.ListAPIView):
    serializer_class = SOSIncidentSerializer

    def get_queryset(self):
        return SOSIncident.objects.filter(sender=self.request.user).select_related("sender").prefetch_related(
            "responses__recipient",
        ).annotate(
            raised_count=Count("alerts", filter=Q(alerts__kind=SOSAlert.Kind.RAISED)),
        ).order_by("-started_at", "-id")[:50]

    @extend_schema(request=SOSIncidentInput, responses={201: SOSIncidentSerializer})
    @idempotent
    def post(self, request):
        data = SOSIncidentInput(data=request.data)
        data.is_valid(raise_exception=True)
        incident = start_incident(request.user, **data.validated_data)
        return Response(self.get_serializer(incident).data, status=status.HTTP_201_CREATED)


@method_decorator(never_cache, name="dispatch")
class SOSIncidentDetailView(generics.RetrieveAPIView):
    serializer_class = SOSIncidentSerializer

    def get_queryset(self):
        return visible_incidents(self.request.user).select_related("sender").prefetch_related("responses__recipient")


class SOSIncidentResolveView(generics.GenericAPIView):
    serializer_class = SOSIncidentSerializer

    @extend_schema(request=None, responses=SOSIncidentSerializer)
    @idempotent
    def post(self, request, pk):
        return Response(self.get_serializer(resolve_incident(request.user, pk)).data)


@method_decorator(never_cache, name="dispatch")
class SOSIncidentLocationView(generics.GenericAPIView):
    serializer_class = SOSIncidentSerializer

    @extend_schema(request=SOSLocationSerializer, responses=SOSIncidentSerializer)
    def put(self, request, pk):
        data = SOSLocationSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        return Response(self.get_serializer(attach_location(request.user, pk, data.validated_data)).data)


@method_decorator(never_cache, name="dispatch")
class SOSIncidentRespondView(generics.GenericAPIView):
    serializer_class = SOSIncidentSerializer

    @extend_schema(request=SOSResponseInput, responses=SOSIncidentSerializer)
    def post(self, request, pk):
        data = SOSResponseInput(data=request.data)
        data.is_valid(raise_exception=True)
        incident = record_recipient_response(request.user, pk, data.validated_data["status"])
        return Response(self.get_serializer(incident).data)


class SOSAlertSerializer(serializers.ModelSerializer):
    incident_id = serializers.UUIDField(read_only=True)
    sender_id = serializers.IntegerField(source="incident.sender_id", read_only=True)
    sender_name = serializers.CharField(source="incident.sender.first_name", read_only=True)
    sender_avatar = serializers.CharField(source="incident.sender.avatar", read_only=True)
    circle_id = serializers.UUIDField(source="incident.circle_id", read_only=True, allow_null=True)
    circle_name = serializers.CharField(source="incident.circle.name", read_only=True, allow_null=True)
    incident_status = serializers.CharField(source="incident.status", read_only=True)
    resolved_at = serializers.DateTimeField(source="incident.resolved_at", read_only=True, allow_null=True)

    class Meta:
        model = SOSAlert
        fields = [
            "id", "incident_id", "sender_id", "sender_name", "sender_avatar", "circle_id", "circle_name",
            "kind", "created_at", "incident_status", "resolved_at",
        ]


class SOSAlertListView(generics.ListAPIView):
    serializer_class = SOSAlertSerializer

    def get_queryset(self):
        return visible_alerts(self.request.user).select_related("incident__sender", "incident__circle").order_by("-created_at", "-id")[:50]
