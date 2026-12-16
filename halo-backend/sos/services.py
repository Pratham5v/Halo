from datetime import timedelta

from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import Exists, F, OuterRef, Q
from django.shortcuts import get_object_or_404
from django.utils import timezone

from rest_framework.exceptions import ValidationError

from accounts.models import DeviceInstallation
from circles.models import Circle, Membership
from journeys.models import Journey, ShiftMember
from journeys.services import Conflict, OPEN_STATUSES
from notifications.models import NotificationOutbox

from .models import EmergencyContact, SOSAlert, SOSIncident


def shared_memberships(sender_id):
    return Membership.objects.filter(
        active=True, user__is_active=True, circle__memberships__active=True, circle__memberships__user_id=sender_id,
    )


def visible_alerts(user):
    return SOSAlert.objects.filter(recipient=user, recipient__is_active=True).filter(
        Q(incident__work_member__shift__manager=user, incident__work_member__employee_id=F("incident__sender_id"))
        | Q(incident__circle__memberships__user=user, incident__circle__memberships__active=True)
        | (Q(contact__halo_user=user) & Q(Exists(shared_memberships(OuterRef("incident__sender_id")).filter(user=user))))
    )


def visible_incidents(user):
    return SOSIncident.objects.filter(Q(sender=user) | Q(pk__in=visible_alerts(user).values("incident_id")))


def record_alerts(alerts):
    created = SOSAlert.objects.bulk_create(alerts)
    by_recipient = {alert.recipient_id: alert for alert in created}
    devices = DeviceInstallation.objects.filter(user_id__in=by_recipient).exclude(push_token="")
    NotificationOutbox.objects.bulk_create([
        NotificationOutbox(sos_alert=by_recipient[device.user_id], device=device) for device in devices
    ])


@transaction.atomic
def start_incident(sender, *, journey_id=None, circle_id=None, notify_contacts=False, work_shift_id=None):
    if circle_id and notify_contacts:
        raise ValidationError("Choose one alert audience.")
    get_user_model().objects.select_for_update().get(pk=sender.pk)
    if SOSIncident.objects.filter(sender=sender, status=SOSIncident.Status.ACTIVE).exists():
        raise Conflict("You already have an active SOS incident.")

    journey = None
    if journey_id:
        journey = get_object_or_404(
            Journey.objects.select_for_update(), pk=journey_id, sender=sender, status__in=OPEN_STATUSES,
        )

    circle = None
    recipients = []
    if circle_id:
        circle = get_object_or_404(Circle.objects.select_for_update(), pk=circle_id)
        get_object_or_404(Membership, circle=circle, user=sender, active=True)
        recipients = list(Membership.objects.filter(circle=circle, active=True, user__is_active=True)
                          .exclude(user=sender).values_list("user_id", flat=True))

    member = None
    if work_shift_id:
        member = get_object_or_404(ShiftMember.objects.select_related("shift"), employee=sender,
                                   shift_id=work_shift_id, shift__manager__is_active=True)
        if member.shift.manager_id == sender.pk or (journey and member.journey_id != journey.pk):
            raise ValidationError("Use the assigned work journey.")
        if member.shift.manager_id not in recipients:
            recipients.append(member.shift.manager_id)
    incident = SOSIncident.objects.create(sender=sender, circle=circle, journey=journey, work_member=member)
    alerts = [SOSAlert(incident=incident, recipient_id=user_id, kind=SOSAlert.Kind.RAISED) for user_id in recipients]
    if notify_contacts:
        eligible = shared_memberships(sender.pk).exclude(user=sender).values("user_id")
        contacts = EmergencyContact.objects.filter(owner=sender, halo_user_id__in=eligible)
        alerts.extend(
            SOSAlert(incident=incident, recipient_id=contact.halo_user_id, contact=contact, kind=SOSAlert.Kind.RAISED)
            for contact in contacts if contact.halo_user_id not in recipients
        )
    record_alerts(alerts)
    return incident


@transaction.atomic
def attach_location(sender, incident_id, location):
    incident = get_object_or_404(SOSIncident.objects.select_for_update(), pk=incident_id, sender=sender)
    if incident.status != SOSIncident.Status.ACTIVE:
        raise Conflict("This SOS incident is closed.")
    snapshot = {**location, "captured_at": location["captured_at"].isoformat()}
    if incident.location:
        if incident.location != snapshot:
            raise Conflict("This SOS incident already has a location.")
        return incident
    captured_at = location["captured_at"]
    now = timezone.now()
    if (
        captured_at < max(incident.started_at, now) - timedelta(minutes=2)
        or captured_at > now + timedelta(seconds=30)
    ):
        raise ValidationError({"captured_at": "The location reading is out of date or the device clock is incorrect."})
    incident.location = snapshot
    incident.save(update_fields=["location"])
    return incident


@transaction.atomic
def resolve_incident(sender, incident_id):
    incident = get_object_or_404(SOSIncident.objects.select_for_update(), pk=incident_id, sender=sender)
    if incident.status == SOSIncident.Status.RESOLVED:
        return incident

    incident.status = SOSIncident.Status.RESOLVED
    incident.resolved_at = timezone.now()
    incident.location = None
    incident.save(update_fields=["status", "resolved_at", "location"])
    members = Membership.objects.filter(circle_id=incident.circle_id, active=True, user__is_active=True)
    eligible = shared_memberships(sender.pk).values("user_id")
    recipients = incident.alerts.filter(kind=SOSAlert.Kind.RAISED).filter(
        Q(recipient_id=F("incident__work_member__shift__manager_id"))
        | Q(recipient_id__in=members.values("user_id"))
        | Q(recipient_id__in=eligible, contact__halo_user_id=F("recipient_id"))
    ).values_list("recipient_id", "contact_id")
    record_alerts([
        SOSAlert(incident=incident, recipient_id=user_id, contact_id=contact_id, kind=SOSAlert.Kind.RESOLVED)
        for user_id, contact_id in recipients
    ])
    if incident.work_member_id:
        from journeys.reports import complete
        complete(incident.work_member.shift_id)
    return incident
