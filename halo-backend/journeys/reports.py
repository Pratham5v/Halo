from zoneinfo import ZoneInfo

from django.db import transaction
from django.db.models import Exists, OuterRef, Prefetch
from django.shortcuts import get_object_or_404
from django.utils import timezone
from drf_spectacular.utils import extend_schema
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.models import DeviceInstallation
from notifications.models import NotificationOutbox
from .models import Journey, JourneyEvent, ShiftMember, WorkShift
from .services import visible_journeys


def report_members(manager):
    return ShiftMember.objects.select_related("employee", "journey").annotate(
        visible=Exists(visible_journeys(manager).filter(pk=OuterRef("journey_id"))),
        overdue=Exists(JourneyEvent.objects.filter(journey_id=OuterRef("journey_id"), kind="overdue")),
    )


def report(shift):
    records, excluded = [], []
    members = getattr(shift, "report_members", None)
    if members is None:
        members = report_members(shift.manager).filter(shift=shift)
    for member in members:
        name = member.employee.get_full_name() or "Team member"
        if member.duty in ("remote", "leave", "opt_out"):
            excluded.append(dict(name=name, reason=member.duty))
            continue
        trip = member.journey
        if (member.duty != "travel" or not trip or trip.sender_id != member.employee_id or not member.visible
                or trip.is_checkin or trip.status != Journey.Status.ARRIVED or not trip.closed_at):
            return None
        records.append(dict(name=name, left=trip.started_at.isoformat(), due=trip.expected_arrival_at.isoformat(),
                            arrived=trip.closed_at.isoformat(), incident=member.overdue))
    if not records:
        return None
    records.sort(key=lambda item: item["arrived"])
    return dict(id=str(shift.pk), label=shift.label, day=shift.day.isoformat(), records=records, excluded=excluded)


@transaction.atomic
def complete(shift_id):
    shift = WorkShift.objects.select_for_update().get(pk=shift_id)
    from sos.models import SOSIncident
    if shift.completed_at or SOSIncident.objects.filter(work_member__shift=shift, status="active").exists() or not report(shift):
        return
    shift.completed_at = timezone.now()
    shift.save(update_fields=["completed_at"])
    devices = DeviceInstallation.objects.filter(user_id=shift.manager_id).exclude(push_token="")
    NotificationOutbox.objects.bulk_create([NotificationOutbox(shift=shift, device=d) for d in devices])


def on_arrival(journey):
    shift_id = ShiftMember.objects.filter(journey=journey).values_list("shift_id", flat=True).first()
    if shift_id:
        complete(shift_id)


def notification(shift, user_id, sounds):
    if not shift.completed_at or shift.manager_id != user_id:
        return None
    data = report(shift)
    if not data:
        return None
    last = shift.members.filter(duty="travel").order_by("-journey__closed_at").first().journey.closed_at
    clock = last.astimezone(ZoneInfo("Asia/Kolkata")).strftime("%-I:%M %p")
    return {"title": "Everyone’s home safe.",
            "body": f"{shift.label} · All {len(data['records'])} arrived safely. Last arrival at {clock}.",
            "channelId": "halo-safe-v1" if sounds else "journey-updates",
            "data": {"shift_id": str(shift.pk), "kind": "shift_complete"}}


class ReportView(APIView):
    @extend_schema(exclude=True)
    def get(self, request, shift_id=None):
        shifts = WorkShift.objects.filter(manager=request.user, completed_at__isnull=False).order_by("-completed_at")
        shifts = shifts.prefetch_related(Prefetch("members", report_members(request.user), to_attr="report_members"))
        if shift_id:
            result = report(get_object_or_404(shifts, pk=shift_id))
            return Response(result, status=200 if result else 404)
        return Response([data for shift in shifts[:20] if (data := report(shift))])
