from django.db.models import F, Q, Window
from django.db.models.functions import RowNumber
from django.shortcuts import get_object_or_404
from django.utils import timezone
from drf_spectacular.utils import extend_schema
from rest_framework import serializers
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response
from rest_framework.views import APIView

from sos.services import visible_alerts
from .models import Journey, JourneyEvent, WorkMessage, WorkShift
from .services import idempotent, visible_journeys


def accessible(user):
    return WorkShift.objects.filter(Q(manager=user) | Q(members__employee=user)).distinct()


def feed(user, shift):
    manager = shift.manager_id == user.pk
    members = shift.members.select_related("employee")
    if not manager:
        members = members.filter(employee=user)
    contacts = []
    for member in members:
        person = member.employee if manager else shift.manager
        contacts.append(dict(id=str(member.pk), name=person.get_full_name() or "Team member"))

    trips = visible_journeys(user).filter(shiftmember__in=members, sender_id=F("shiftmember__employee_id"))
    alerts, activity = [], []
    for trip in trips.select_related("sender"):
        if trip.status == Journey.Status.OVERDUE or (
            trip.status == Journey.Status.ACTIVE and trip.alert_at <= timezone.now()
        ):
            alerts.append(dict(kind="overdue", at=trip.alert_at, name=trip.sender.get_full_name(),
                               journey=str(trip.pk), due=trip.expected_arrival_at))
    for item in visible_alerts(user).filter(incident__journey__in=trips).select_related("incident__sender"):
        event = dict(kind=item.kind, at=item.created_at, name=item.incident.sender.get_full_name(),
                     incident=str(item.incident_id))
        activity.append(event)
        if item.kind == "sos_raised" and item.incident.status == "active":
            alerts.append(event)
    for event in JourneyEvent.objects.filter(journey__in=trips).select_related("journey__sender").order_by("-recorded_at")[:100]:
        activity.append(dict(kind=event.kind, name=event.journey.sender.get_full_name(),
                             at=event.recorded_at, journey=str(event.journey_id)))
    if manager and shift.completed_at and trips.count() == members.filter(duty="travel").count():
        activity.append(dict(kind="report", name=shift.label, at=shift.completed_at, report=str(shift.pk)))

    messages = shift.messages.filter(Q(member__in=members) | Q(member=None)).annotate(
        rank=Window(RowNumber(), partition_by=["member_id"], order_by="-id")
    ).filter(rank__lte=50).order_by("id")
    return dict(id=str(shift.pk), label=shift.label, day=shift.day, manager=manager, contacts=contacts,
                alerts=alerts, activity=activity, messages=[
                    dict(thread=str(m.member_id) if m.member_id else "team", mine=m.sender_id == user.pk,
                         body=m.body, at=m.sent_at) for m in messages
                ])


class MessageInput(serializers.Serializer):
    body = serializers.CharField(max_length=1000)
    thread = serializers.RegexField(r"^(team|[1-9][0-9]{0,17})$")


class WorkInbox(APIView):
    @extend_schema(exclude=True)
    def get(self, request):
        shifts = accessible(request.user).select_related("manager")
        ongoing = shifts.filter(completed_at=None).order_by("-day")
        past = shifts.exclude(completed_at=None).order_by("-completed_at")[:20]
        return Response([feed(request.user, shift) for shift in [*ongoing, *past]])


class SendMessage(APIView):
    @extend_schema(request=MessageInput, responses={201: None})
    @idempotent
    def post(self, request, shift_id):
        data = MessageInput(data=request.data)
        data.is_valid(raise_exception=True)
        shift = get_object_or_404(accessible(request.user), pk=shift_id)
        thread = data.validated_data["thread"]
        member = None if thread == "team" else get_object_or_404(shift.members, pk=int(thread))
        if request.user.pk != shift.manager_id and (not member or member.employee_id != request.user.pk):
            raise PermissionDenied()
        WorkMessage.objects.create(shift=shift, member=member, sender=request.user, body=data.validated_data["body"])
        return Response({}, status=201)
