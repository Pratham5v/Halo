import uuid

from django.conf import settings
from django.core.validators import RegexValidator
from django.db import models


class EmergencyContact(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="emergency_contacts")
    name = models.CharField(max_length=80)
    phone_number = models.CharField(max_length=16, blank=True, validators=[
        RegexValidator(r"^\+[1-9][0-9]{1,14}\Z", "Enter a phone number with its country code, for example +919876543210."),
    ])
    relationship = models.CharField(max_length=40, blank=True)
    halo_user = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["owner", "phone_number"],
                condition=~models.Q(phone_number=""),
                name="unique_emergency_contact_phone",
            ),
            models.UniqueConstraint(fields=["owner", "halo_user"], name="unique_emergency_contact_halo_user"),
            models.CheckConstraint(
                condition=~models.Q(phone_number="") | models.Q(halo_user__isnull=False),
                name="emergency_contact_has_channel",
            ),
        ]


class SOSIncident(models.Model):
    class Status(models.TextChoices):
        ACTIVE = "active"
        RESOLVED = "resolved"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    sender = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="sos_incidents")
    work_member = models.ForeignKey("journeys.ShiftMember", null=True, blank=True, on_delete=models.SET_NULL)
    journey = models.ForeignKey("journeys.Journey", on_delete=models.SET_NULL, null=True, blank=True)
    circle = models.ForeignKey("circles.Circle", on_delete=models.SET_NULL, null=True, blank=True)
    status = models.CharField(max_length=8, choices=Status.choices, default=Status.ACTIVE)
    started_at = models.DateTimeField(auto_now_add=True)
    resolved_at = models.DateTimeField(null=True, blank=True)
    location = models.JSONField(null=True, blank=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["sender"], condition=models.Q(status="active"), name="one_active_sos_per_sender"),
            models.CheckConstraint(
                condition=(
                    models.Q(status="active", resolved_at__isnull=True)
                    | models.Q(status="resolved", resolved_at__isnull=False)
                ),
                name="sos_status_matches_resolution",
            ),
        ]


class SOSAlert(models.Model):
    class Kind(models.TextChoices):
        RAISED = "sos_raised"
        RESOLVED = "sos_resolved"

    incident = models.ForeignKey(SOSIncident, on_delete=models.CASCADE, related_name="alerts")
    recipient = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="sos_alerts")
    contact = models.ForeignKey(EmergencyContact, null=True, blank=True, on_delete=models.SET_NULL)
    kind = models.CharField(max_length=12, choices=Kind.choices)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["incident", "recipient", "kind"], name="unique_sos_alert_recipient_kind"),
        ]
        indexes = [models.Index(fields=["recipient", "-created_at"], name="sos_alert_recipient_time")]


class ManagerUpdate(models.Model):
    incident = models.ForeignKey(SOSIncident, on_delete=models.CASCADE, related_name="manager_updates")
    manager = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    kind = models.CharField(max_length=12, choices=[("ack", "Acknowledgement"), ("note", "Note")])
    body = models.CharField(max_length=500, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["incident", "manager"], condition=models.Q(kind="ack"),
                                    name="sos_manager_ack_once"),
        ]


class RecipientResponse(models.Model):
    class Status(models.TextChoices):
        SEEN = "seen", "Seen"
        CALLING = "calling", "Calling you"
        ON_MY_WAY = "on_my_way", "On my way"

    incident = models.ForeignKey(SOSIncident, on_delete=models.CASCADE, related_name="responses")
    recipient = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    status = models.CharField(max_length=16, choices=Status.choices)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["incident", "recipient"], name="unique_sos_response_recipient"),
        ]
