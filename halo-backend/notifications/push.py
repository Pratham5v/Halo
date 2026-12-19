import json
from datetime import timedelta
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from django.conf import settings
from django.db import transaction
from django.db.models import Case, Value, When
from django.utils import timezone

from accounts.models import DeviceInstallation
from journeys.models import Journey, JourneyEvent
from journeys.services import visible_journeys
from sos.models import SOSAlert, SOSIncident
from sos.services import visible_alerts

from .models import NotificationOutbox

EXPO_URL = "https://exp.host/--/api/v2/push"
MAX_ATTEMPTS = 5
STALE_WHEN_CLOSED = {JourneyEvent.Kind.OVERDUE, JourneyEvent.Kind.FOLLOW_UP_REQUESTED}
NOTIFICATION_TEXT = {
    JourneyEvent.Kind.DEPARTED: ("Journey started", "Someone in your circle has started a journey."),
    JourneyEvent.Kind.ETA_UPDATED: ("Arrival time updated", "A journey’s expected arrival time has changed."),
    JourneyEvent.Kind.ARRIVED: ("Arrival confirmed", "Someone in your circle has checked in safe."),
    JourneyEvent.Kind.OVERDUE: ("Check-in overdue", "Someone in your circle hasn’t checked in. Open Halo to see the update."),
    JourneyEvent.Kind.CANCELLED: ("Journey cancelled", "A journey in your circle has ended."),
    JourneyEvent.Kind.CONTACT_ATTEMPT: ("Contact attempt", "There’s an update about a circle member’s check-in."),
    JourneyEvent.Kind.FOLLOW_UP_REQUESTED: ("Follow-up requested", "Someone in your circle has asked you to check in."),
    JourneyEvent.Kind.FOLLOW_UP_ACCEPTED: ("Follow-up accepted", "A circle member is following up on a check-in."),
}
SOS_NOTIFICATION_TEXT = {
    SOSAlert.Kind.RAISED: ("SOS alert", "An emergency contact sent an SOS. Open Halo for details."),
    SOSAlert.Kind.RESOLVED: ("SOS resolved", "An emergency contact marked themselves safe."),
}
JOURNEY_SOUND_CHANNELS = {
    JourneyEvent.Kind.ARRIVED: "halo-safe-v1",
    JourneyEvent.Kind.OVERDUE: "halo-check-in-v1",
    JourneyEvent.Kind.FOLLOW_UP_REQUESTED: "halo-check-in-v1",
}
SOS_SOUND_CHANNELS = {
    SOSAlert.Kind.RAISED: "halo-sos-v1",
    SOSAlert.Kind.RESOLVED: "halo-safe-v1",
}


def expo_request(path, data):
    headers = {"Content-Type": "application/json", "Accept": "application/json"}
    if settings.PUSH_ACCESS_TOKEN:
        headers["Authorization"] = f"Bearer {settings.PUSH_ACCESS_TOKEN}"
    request = Request(f"{EXPO_URL}/{path}", data=json.dumps(data).encode(), headers=headers)
    with urlopen(request, timeout=8) as response:
        return json.load(response)["data"]


@transaction.atomic
def claim_job():
    job = (
        NotificationOutbox.objects.select_for_update(skip_locked=True)
        .filter(status__in=[NotificationOutbox.Status.PENDING, NotificationOutbox.Status.TICKETED], available_at__lte=timezone.now())
        .alias(delivery_order=Case(
            When(status=NotificationOutbox.Status.PENDING, sos_alert__isnull=False, then=Value(0)),
            default=Value(1),
        ))
        .order_by("delivery_order", "available_at", "id").first()
    )
    if job:
        job.available_at = timezone.now() + timedelta(seconds=30)
        job.save(update_fields=["available_at"])
    return job


def retry(job, error):
    job.attempts += 1
    job.error = error
    if job.attempts >= MAX_ATTEMPTS:
        job.status = NotificationOutbox.Status.FAILED
    job.available_at = timezone.now() + timedelta(seconds=30 * 2 ** (job.attempts - 1))
    job.save(update_fields=["attempts", "error", "status", "available_at"])


def apply_provider_error(job, result, token):
    code = result.get("details", {}).get("error", "ExpoRejected")
    if code == "DeviceNotRegistered":
        DeviceInstallation.objects.filter(pk=job.device_id, push_token=token).update(push_token="")
    if code == "MessageRateExceeded":
        retry(job, code)
        return
    job.status = NotificationOutbox.Status.FAILED
    job.error = code[:100]
    job.save(update_fields=["status", "error"])


def push_payload(job, device):
    if not device.push_token or not device.user.is_active:
        return None
    has_halo_sounds = device.notification_sound_version == 1
    if job.shift_id:
        from journeys.reports import notification
        return notification(job.shift, device.user_id, has_halo_sounds)
    if job.circle_message_id:
        msg = job.circle_message
        sender_name = msg.sender.first_name or "Someone"
        if msg.circle_id:
            thread = f"circle:{msg.circle_id}"
            title = f"{sender_name} pinged {msg.circle.name}" if msg.is_ping else f"{sender_name} · {msg.circle.name}"
        else:
            thread = f"dm:{msg.sender_id}"
            title = f"{sender_name} pinged you" if msg.is_ping else f"Trip update from {sender_name}"
        if msg.is_ping:
            return {
                "title": title,
                "body": msg.body,
                "channelId": "halo-sos-v1" if has_halo_sounds else "sos-alerts",
                "priority": "high",
                "ttl": 120,
                "data": {"kind": "circle_ping", "thread": thread},
            }
        return {
            "title": title,
            "body": msg.body,
            "channelId": "halo-journey-v1" if has_halo_sounds else "journey-updates",
            "data": {"kind": "trip_update", "thread": thread},
        }
    if job.sos_alert_id:
        alert = job.sos_alert
        if alert.recipient_id != device.user_id or not visible_alerts(device.user).filter(pk=alert.pk).exists():
            return None
        raised = alert.kind == SOSAlert.Kind.RAISED
        if raised and job.status == NotificationOutbox.Status.PENDING and alert.incident.status != SOSIncident.Status.ACTIVE:
            return None
        title, body = SOS_NOTIFICATION_TEXT[alert.kind]
        return {
            "title": title, "body": body,
            "channelId": SOS_SOUND_CHANNELS[alert.kind] if has_halo_sounds else "sos-alerts",
            "priority": "high" if raised else "default",
            "ttl": 300,
            "data": {"incident_id": str(alert.incident_id), "kind": alert.kind, "sos_alert_id": alert.id},
        }

    event = job.inbox_item.event
    journey = event.journey
    if (
        job.inbox_item.user_id != device.user_id
        or not visible_journeys(device.user).filter(id=journey.id).exists()
        or (event.kind in STALE_WHEN_CLOSED and journey.status != Journey.Status.OVERDUE)
    ):
        return None
    title, body = NOTIFICATION_TEXT.get(event.kind, ("Halo update", "Open Halo to see an update."))
    return {
        "title": title, "body": body,
        "channelId": JOURNEY_SOUND_CHANNELS.get(event.kind, "halo-journey-v1") if has_halo_sounds else "journey-updates",
        "data": {"journey_id": str(journey.id), "event_id": event.id},
    }


def deliver_one():
    job = claim_job()
    if job is None:
        return False
    device = DeviceInstallation.objects.select_related("user").filter(pk=job.device_id).first()
    if device is None:
        return True
    payload = push_payload(job, device)
    if payload is None:
        job.status = NotificationOutbox.Status.SKIPPED
        job.save(update_fields=["status"])
        return True
    try:
        if job.status == NotificationOutbox.Status.TICKETED:
            receipt = expo_request("getReceipts", {"ids": [job.ticket_id]}).get(job.ticket_id)
            if not receipt:
                retry(job, "ReceiptPending")
            elif receipt["status"] == "ok":
                job.status = NotificationOutbox.Status.ACCEPTED
                job.error = ""
                job.save(update_fields=["status", "error"])
            else:
                apply_provider_error(job, receipt, device.push_token)
        else:
            ticket = expo_request("send", {"to": device.push_token, **payload})
            if ticket["status"] == "ok":
                job.ticket_id = ticket["id"]
                job.status = NotificationOutbox.Status.TICKETED
                job.available_at = timezone.now() + timedelta(minutes=15)
                job.attempts = 0
                job.error = ""
                job.save(update_fields=["ticket_id", "status", "available_at", "attempts", "error"])
            else:
                apply_provider_error(job, ticket, device.push_token)
    except HTTPError as error:
        if error.code == 429 or error.code >= 500:
            retry(job, f"HTTP{error.code}")
        else:
            job.status = NotificationOutbox.Status.FAILED
            job.error = f"HTTP{error.code}"
            job.save(update_fields=["status", "error"])
    except (URLError, TimeoutError, ValueError, KeyError):
        retry(job, "ExpoUnavailable")
    return True
