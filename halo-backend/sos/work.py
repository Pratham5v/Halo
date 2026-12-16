from datetime import timedelta
from math import asin, cos, radians, sin, sqrt

from django.utils import timezone
from django.utils.dateparse import parse_datetime
from django.db.models import F, Q
from django.utils.decorators import method_decorator
from django.views.decorators.cache import never_cache
from django.shortcuts import get_object_or_404
from drf_spectacular.utils import extend_schema
from rest_framework import serializers
from rest_framework.response import Response
from rest_framework.views import APIView

from journeys.services import idempotent, visible_journeys
from .api import SOSIncidentSerializer
from .models import SOSIncident
from .services import visible_alerts


class ResponseInput(serializers.Serializer):
    kind = serializers.ChoiceField(choices=("ack", "note"))
    body = serializers.CharField(max_length=500, required=False)


def managed_incident(user, pk, lock=False):
    trips = visible_journeys(user).filter(shiftmember__shift__manager=user,
                                         shiftmember__employee_id=F("sender_id"))
    alerts = visible_alerts(user).filter(kind="sos_raised")
    assigned = SOSIncident.objects.filter(
        Q(journey__in=trips, sender_id=F("journey__sender_id"), work_member=None)
        | Q(work_member__shift__manager=user, work_member__employee_id=F("sender_id"))
    )
    incidents = SOSIncident.objects.filter(pk__in=alerts.values("incident_id")).filter(pk__in=assigned.values("pk"))
    if lock:
        return get_object_or_404(incidents.select_for_update(), pk=pk)
    return get_object_or_404(incidents.select_related("sender", "journey__shiftmember"), pk=pk)


def nearby_teammates(user, incident):
    origin = incident.location
    if not origin or incident.status != "active":
        return []
    now = timezone.now()
    trips = visible_journeys(user).filter(
        shiftmember__shift_id=(incident.work_member or incident.journey.shiftmember).shift_id, shiftmember__duty="travel",
        shiftmember__employee_id=F("sender_id"), sender__is_active=True, status="active",
        live_session__isnull=False, live_point__isnull=False, alert_at__gt=now,
        live_recipients__contains=[user.pk],
    ).exclude(sender_id__in=[incident.sender_id, user.pk]).select_related("sender", "shiftmember")
    matches = []
    lat = radians(origin["latitude"])
    for trip in trips:
        point = trip.live_point
        captured = parse_datetime(point["captured_at"])
        if not captured or not now - timedelta(minutes=5) <= captured <= now + timedelta(seconds=30):
            continue
        other = radians(point["latitude"])
        delta = radians(origin["longitude"] - point["longitude"])
        a = sin((lat-other)/2)**2 + cos(lat)*cos(other)*sin(delta/2)**2
        metres = 12742000 * asin(sqrt(min(1, a)))
        if metres <= 5000:
            matches.append(dict(name=trip.sender.get_full_name() or "Team member",
                                thread=str(trip.shiftmember.pk), metres=round(metres),
                                captured_at=captured))
    return sorted(matches, key=lambda match: match["metres"])


@method_decorator(never_cache, name="dispatch")
class WorkIncidentView(APIView):
    @extend_schema(exclude=True)
    def get(self, request, pk):
        incident = managed_incident(request.user, pk)
        member = incident.work_member or incident.journey.shiftmember
        updates = incident.manager_updates.filter(manager=request.user).order_by("-pk")
        return Response(dict(
            incident=SOSIncidentSerializer(incident, context={"request": request}).data,
            name=incident.sender.get_full_name() or "Team member",
            shift=str(member.shift_id), thread=str(member.pk), journey=str(incident.journey_id) if incident.journey_id else None,
            nearby=nearby_teammates(request.user, incident) if request.query_params.get("nearby") == "1" else [],
            updates=list(updates.values("kind", "body", "created_at")),
        ))

    @extend_schema(request=ResponseInput, responses={201: None})
    @idempotent
    def post(self, request, pk):
        data = ResponseInput(data=request.data)
        data.is_valid(raise_exception=True)
        incident = managed_incident(request.user, pk, lock=True)
        if incident.status != "active":
            raise serializers.ValidationError("This incident has ended.")
        updates = incident.manager_updates
        if data.validated_data["kind"] == "ack":
            updates.get_or_create(manager=request.user, kind="ack")
        else:
            body = data.validated_data.get("body")
            if not body or not updates.filter(manager=request.user, kind="ack").exists():
                raise serializers.ValidationError("Acknowledge the incident and enter an update.")
            updates.create(manager=request.user, kind="note", body=body)
        return Response({}, status=201)
