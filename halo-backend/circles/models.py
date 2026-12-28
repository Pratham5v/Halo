import uuid

from django.conf import settings
from django.db import models
from django.utils import timezone


class Circle(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="owned_circles")
    name = models.CharField(max_length=80)


class Membership(models.Model):
    circle = models.ForeignKey(Circle, on_delete=models.CASCADE, related_name="memberships")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    active = models.BooleanField(default=True)
    share_phone = models.BooleanField(default=False)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["circle", "user"], name="unique_circle_member")]


class Invite(models.Model):
    circle = models.ForeignKey(Circle, on_delete=models.CASCADE, related_name="invites")
    email = models.EmailField(blank=True, default="")
    short_code = models.CharField(max_length=12, unique=True, null=True, blank=True)
    token_hash = models.CharField(max_length=64, unique=True)
    created_at = models.DateTimeField(default=timezone.now)
    expires_at = models.DateTimeField()
    accepted_at = models.DateTimeField(null=True, blank=True)
    declined_at = models.DateTimeField(null=True, blank=True)
    revoked_at = models.DateTimeField(null=True, blank=True)


class CircleMessage(models.Model):
    circle = models.ForeignKey(Circle, null=True, blank=True, on_delete=models.CASCADE, related_name="messages")
    recipient = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.CASCADE, related_name="received_circle_messages"
    )
    sender = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="sent_circle_messages"
    )
    body = models.CharField(max_length=1000)
    is_ping = models.BooleanField(default=False)
    postcard = models.JSONField(null=True, blank=True)
    media = models.JSONField(null=True, blank=True)
    transcript = models.TextField(blank=True, default="")
    transcript_status = models.CharField(max_length=16, blank=True, default="")
    reactions = models.JSONField(default=dict, blank=True)
    reply_to = models.ForeignKey(
        "self", null=True, blank=True, on_delete=models.SET_NULL, related_name="replies"
    )
    sent_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=(
                    models.Q(circle__isnull=False, recipient__isnull=True)
                    | models.Q(circle__isnull=True, recipient__isnull=False)
                ),
                name="circle_message_has_one_target",
            ),
        ]
        indexes = [
            models.Index(fields=["circle", "-id"], name="circle_msg_latest"),
            models.Index(fields=["sender", "recipient", "-id"], name="circle_dm_latest"),
        ]


class CircleThreadState(models.Model):
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="thread_states"
    )
    thread = models.CharField(max_length=64)
    delivered_id = models.BigIntegerField(default=0)
    read_id = models.BigIntegerField(default=0)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["user", "thread"], name="unique_user_thread_state"),
        ]
        indexes = [
            models.Index(fields=["thread"], name="thread_state_thread_idx"),
        ]
