from datetime import date
from uuid import UUID
from zoneinfo import ZoneInfo

from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from journeys.models import Journey, ShiftMember, WorkShift
from journeys.reports import complete
from journeys.services import visible_journeys


class Command(BaseCommand):
    help = ("Register an explicit work roster: --manager USER_ID --label NAME --day YYYY-MM-DD "
            "--travel ID ... [--leave ID ...] [--remote ID ...] [--opt-out ID ...]. "
            "Then assign each shared work journey: --shift SHIFT_UUID --attach JOURNEY_UUID ...")

    def add_arguments(self, parser):
        parser.add_argument("--manager", type=int)
        parser.add_argument("--label")
        parser.add_argument("--day", type=date.fromisoformat)
        for duty in ShiftMember.Duty.values:
            parser.add_argument("--" + duty.replace("_", "-"), type=int, nargs="+", default=[])
        parser.add_argument("--shift", type=UUID)
        parser.add_argument("--attach", type=UUID, nargs="+", default=[])

    @transaction.atomic
    def handle(self, **opts):
        roster = [(uid, duty) for duty in ShiftMember.Duty.values for uid in opts[duty]]
        if opts["shift"]:
            if roster or not opts["attach"]:
                raise CommandError("Supply only --shift and --attach for an existing shift.")
            shift = WorkShift.objects.select_for_update().filter(pk=opts["shift"], completed_at=None).first()
            if not shift:
                raise CommandError("No open shift with this ID.")
        else:
            if not all(opts[k] for k in ("manager", "label", "day", "travel")):
                raise CommandError(self.help)
            if len(set(uid for uid, _ in roster)) != len(roster):
                raise CommandError("Assign each employee to exactly one group.")
            shift = WorkShift(manager_id=opts["manager"], label=opts["label"], day=opts["day"])
            shift.full_clean(exclude=["completed_at"])
            shift.save()
            for uid, duty in roster:
                member = ShiftMember(shift=shift, employee_id=uid, duty=duty)
                member.full_clean(exclude=["journey"])
                member.save()

        for pk in sorted(opts["attach"]):
            trip = visible_journeys(shift.manager).select_for_update().filter(pk=pk, is_checkin=False).first()
            if (not trip or trip.sender_id == shift.manager_id or trip.status == Journey.Status.CANCELLED
                    or trip.started_at.astimezone(ZoneInfo("Asia/Kolkata")).date() != shift.day):
                raise CommandError("Choose a work journey shared with this manager on the shift date (IST).")
            member = shift.members.filter(employee_id=trip.sender_id, duty="travel").first()
            if not member or (member.journey_id and member.journey.status != Journey.Status.CANCELLED):
                raise CommandError("Expected an unassigned traveller or replacement for a cancelled journey.")
            member.journey = trip
            member.full_clean()
            member.save()
        complete(shift.pk)
        self.stdout.write(str(shift.pk))
