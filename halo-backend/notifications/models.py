from django.conf import settings
from django.db import models
from django.utils import timezone


class InboxItem(models.Model):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="inbox")
    event = models.ForeignKey("journeys.JourneyEvent", on_delete=models.CASCADE)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["user", "event"], name="unique_inbox_delivery")]


class NotificationOutbox(models.Model):
    class Status(models.TextChoices):
        PENDING = "pending"
        TICKETED = "ticketed"
        ACCEPTED = "accepted"
        FAILED = "failed"
        SKIPPED = "skipped"

    shift = models.ForeignKey("journeys.WorkShift", on_delete=models.CASCADE, null=True)
    circle_message = models.ForeignKey("circles.CircleMessage", on_delete=models.CASCADE, null=True)
    inbox_item = models.ForeignKey(InboxItem, on_delete=models.CASCADE, null=True)
    sos_alert = models.ForeignKey("sos.SOSAlert", on_delete=models.CASCADE, null=True)
    device = models.ForeignKey("accounts.DeviceInstallation", on_delete=models.CASCADE)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.PENDING)
    available_at = models.DateTimeField(default=timezone.now)
    attempts = models.PositiveSmallIntegerField(default=0)
    ticket_id = models.CharField(max_length=255, blank=True)
    error = models.CharField(max_length=100, blank=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["inbox_item", "device"], name="unique_push_delivery"),
            models.UniqueConstraint(fields=["sos_alert", "device"], name="unique_sos_push_delivery"),
            models.UniqueConstraint(fields=["shift", "device"], name="unique_shift_report_delivery"),
            models.UniqueConstraint(fields=["circle_message", "device"], name="unique_circle_message_delivery"),
            models.CheckConstraint(
                condition=(
                    models.Q(inbox_item__isnull=False, sos_alert__isnull=True, shift__isnull=True, circle_message__isnull=True)
                    | models.Q(inbox_item__isnull=True, sos_alert__isnull=False, shift__isnull=True, circle_message__isnull=True)
                    | models.Q(inbox_item__isnull=True, sos_alert__isnull=True, shift__isnull=False, circle_message__isnull=True)
                    | models.Q(inbox_item__isnull=True, sos_alert__isnull=True, shift__isnull=True, circle_message__isnull=False)
                ),
                name="push_job_has_one_source",
            ),
        ]
        indexes = [models.Index(fields=["status", "available_at"], name="push_jobs_ready")]
