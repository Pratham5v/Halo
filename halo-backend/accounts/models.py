from django.contrib.auth.models import AbstractUser
from django.db import models
from django.db.models.functions import Lower


class User(AbstractUser):
    email = models.EmailField()
    cognito_subject = models.CharField(max_length=128, unique=True, null=True, blank=True)
    phone_number = models.CharField(max_length=16, blank=True)
    avatar = models.CharField(max_length=24, blank=True)

    class Meta:
        constraints = [models.UniqueConstraint(Lower("email"), name="accounts_unique_email_ci")]


class DeviceInstallation(models.Model):
    id = models.UUIDField(primary_key=True)
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="devices")
    push_token = models.CharField(max_length=255, blank=True)
    notification_sound_version = models.PositiveSmallIntegerField(default=0)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["push_token"], condition=~models.Q(push_token=""), name="accounts_unique_push_token"
            )
        ]


class WaitlistEntry(models.Model):
    class Platform(models.TextChoices):
        IOS = "ios", "iOS"
        ANDROID = "android", "Android"
        OTHER = "other", "Other"

    email = models.EmailField()
    platform = models.CharField(max_length=16, choices=Platform.choices, default=Platform.IOS)
    source = models.CharField(max_length=32, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(Lower("email"), name="accounts_unique_waitlist_email_ci")]
