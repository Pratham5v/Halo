from collections import defaultdict

from django.db.models import Exists, F, OuterRef, Q, Window
from django.db.models.functions import RowNumber
from django.shortcuts import get_object_or_404
from django.utils import timezone
from drf_spectacular.utils import extend_schema
from rest_framework import serializers
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response
from rest_framework.views import APIView

from sos.models import ManagerUpdate, SOSIncident
from sos.services import visible_alerts
from .models import Journey, JourneyEvent, ShiftMember, WorkMessage, WorkShift
from .services import idempotent, visible_journeys


def accessible(user):
    return WorkShift.objects.filter(Q(manager=user) | Q(members__employee=user)).distinct()


def feeds(user, shifts, open_shift=None, thread=None):
    result = {
        s.pk: dict(id=str(s.pk), label=s.label, day=s.day, manager=s.manager_id == user.pk,
                   contacts=[], alerts=[], activity=[], messages=[])
        for s in shifts
    }
    if not result:
        return []
    roster = ShiftMember.objects.filter(shift_id__in=result).filter(Q(shift__manager=user) | Q(employee=user))
    expected = defaultdict(int)
    managers = {s.pk: s.manager for s in shifts}
    for member in roster.select_related("employee", "shift").order_by("pk"):
        row = result[member.shift_id]
        person = member.employee if row["manager"] else managers[member.shift_id]
        row["contacts"].append(dict(id=str(member.pk), name=person.get_full_name() or "Team member"))
        if not row["manager"]:
            row.update(manager_id=person.pk, duty=member.duty, completed=bool(member.shift.completed_at))
        expected[member.shift_id] += member.duty == "travel"

    trips = visible_journeys(user).filter(shiftmember__in=roster, sender_id=F("shiftmember__employee_id"))
    by_trip = {}
    counts = defaultdict(int)
    now = timezone.now()
    for trip in trips.select_related("sender", "shiftmember").defer("trip_snapshot", "live_point"):
        sid = trip.shiftmember.shift_id
        if not result[sid]["manager"]:
            result[sid].update(trip_id=str(trip.pk), trip_status=trip.status)
        name = trip.sender.get_full_name()
        by_trip[trip.pk] = (result[sid], name)
        counts[sid] += 1
        if trip.status == Journey.Status.OVERDUE or (trip.status == Journey.Status.ACTIVE and trip.alert_at <= now):
            result[sid]["alerts"].append(dict(kind="overdue", at=trip.alert_at, name=name,
                                             journey=str(trip.pk), due=trip.expected_arrival_at))
        elif trip.status == Journey.Status.ACTIVE and result[sid]["manager"]:
            result[sid].setdefault("commutes", []).append(
                dict(name=name, journey=str(trip.pk), due=trip.expected_arrival_at)
            )

    acknowledgements = ManagerUpdate.objects.filter(manager=user, incident_id=OuterRef("incident_id"), kind="ack")
    alerts = visible_alerts(user).filter(
        Q(incident__journey_id__in=by_trip) | Q(incident__work_member__in=roster)
    ).annotate(responding=Exists(acknowledgements))
    for item in alerts.select_related("incident__work_member", "incident__sender"):
        if item.incident.work_member_id:
            if item.incident.work_member.shift_id not in result:
                continue
            row = result[item.incident.work_member.shift_id]
            name = item.incident.sender.get_full_name()
        else:
            row, name = by_trip[item.incident.journey_id]
        event = dict(kind=item.kind, at=item.created_at, name=name, incident=str(item.incident_id))
        row["activity"].append(event)
        if item.kind == "sos_raised" and item.incident.status == "active":
            event["responding"] = item.responding
            row["alerts"].append(event)
    own_incidents = SOSIncident.objects.filter(sender=user, work_member__in=roster).select_related(
        "work_member"
    ).annotate(acknowledged=Exists(ManagerUpdate.objects.filter(
        incident_id=OuterRef("pk"), manager_id=OuterRef("work_member__shift__manager_id"), kind="ack"
    )))
    for incident in own_incidents:
        row = result[incident.work_member.shift_id]
        event = dict(name="You", kind="sos_raised", at=incident.started_at, incident=str(incident.pk),
                     responding=incident.acknowledged)
        row["activity"].append(event)
        if incident.status == "active":
            row["alerts"].append(event)
        else:
            row["activity"].append(dict(name="You", kind="sos_resolved", at=incident.resolved_at,
                                        incident=str(incident.pk)))
    events = JourneyEvent.objects.filter(journey_id__in=by_trip).annotate(
        rank=Window(RowNumber(), partition_by=["journey__shiftmember__shift_id"], order_by="-id")
    ).filter(rank__lte=100).order_by("-id").defer("data")
    for event in events:
        row, name = by_trip[event.journey_id]
        row["activity"].append(dict(kind=event.kind, name=name, at=event.recorded_at, journey=str(event.journey_id)))
    for shift in shifts:
        row = result[shift.pk]
        if row["manager"] and shift.completed_at and counts[shift.pk] == expected[shift.pk]:
            row["activity"].append(dict(kind="report", name=shift.label, at=shift.completed_at, report=str(shift.pk)))

    messages = WorkMessage.objects.filter(shift_id__in=result).filter(Q(member__in=roster) | Q(member=None)).annotate(
        rank=Window(RowNumber(), partition_by=["shift_id", "member_id"], order_by="-id")
    )
    # Older app builds expect the full history for every thread.
    if open_shift is None:
        messages = messages.filter(rank__lte=50)
    else:
        full = Q(pk__in=[])
        if open_shift in {str(key) for key in result} and thread:
            if thread == "team" or (thread.isascii() and thread.isdigit() and len(thread) <= 18):
                full = Q(shift_id=open_shift, member_id=None if thread == "team" else int(thread), rank__lte=50)
        messages = messages.filter(Q(rank=1) | full)
    for msg in messages.order_by("id"):
        result[msg.shift_id]["messages"].append(dict(thread=str(msg.member_id) if msg.member_id else "team",
                                                    mine=msg.sender_id == user.pk, body=msg.body, at=msg.sent_at))
    return list(result.values())


class MessageInput(serializers.Serializer):
    body = serializers.CharField(max_length=1000)
    thread = serializers.RegexField(r"^(team|[1-9][0-9]{0,17})$")


class WorkInbox(APIView):
    @extend_schema(exclude=True)
    def get(self, request):
        shifts = accessible(request.user).select_related("manager")
        ongoing = shifts.filter(completed_at=None).order_by("-day", "-pk")
        past = shifts.exclude(completed_at=None).order_by("-completed_at")[:20]
        return Response(feeds(request.user, [*ongoing, *past], request.query_params.get("open"),
                              request.query_params.get("thread")))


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


def assign_commute(user, journey, shift_id):
    # Runs inside the idempotent start transaction. A rejected assignment
    # rolls back the departure, its recipients and its notification outbox.
    from django.conf import settings
    shift = get_object_or_404(WorkShift.objects.select_for_update(), pk=shift_id)
    member = get_object_or_404(ShiftMember, shift=shift, employee=user, duty="travel")
    if journey.is_checkin or set(journey.recipients.values_list("pk", flat=True)) != {shift.manager_id}:
        raise serializers.ValidationError("Choose a private circle with your shift manager.")
    if shift.completed_at or (member.journey_id and member.journey.status != "cancelled"):
        if not (settings.DEMO_AUTH and user.username == "demo-work-maya" and shift.completed_at):
            raise serializers.ValidationError("This shift already has a commute.")
        shift = WorkShift.objects.create(manager_id=shift.manager_id, label=shift.label, day=timezone.localdate())
        member = ShiftMember(shift=shift, employee=user, duty="travel")
    member.journey = journey
    member.save()
