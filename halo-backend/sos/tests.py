from datetime import timedelta

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from circles.models import Circle, Membership

from .models import EmergencyContact, SOSAlert, SOSIncident

User = get_user_model()


class SOSIncidentResponseAndLocationTests(TestCase):
    def setUp(self):
        self.sender = User.objects.create_user(username="maya", email="maya@example.test", first_name="Maya", password="!")
        self.r1 = User.objects.create_user(username="riya", email="riya@example.test", first_name="Riya", password="!")
        self.r2 = User.objects.create_user(username="dev", email="dev@example.test", first_name="Dev", password="!")
        self.outsider = User.objects.create_user(username="stranger", email="stranger@example.test", first_name="Sam", password="!")

        self.circle = Circle.objects.create(owner=self.sender, name="Flatmates")
        Membership.objects.create(circle=self.circle, user=self.sender)
        Membership.objects.create(circle=self.circle, user=self.r1)
        Membership.objects.create(circle=self.circle, user=self.r2)

        self.c1 = EmergencyContact.objects.create(
            owner=self.sender, name="Riya", phone_number="+919800000001", halo_user=self.r1,
        )
        self.c2 = EmergencyContact.objects.create(
            owner=self.sender, name="Dev", phone_number="+919800000002", halo_user=self.r2,
        )
        self.incident = SOSIncident.objects.create(sender=self.sender, circle=self.circle)
        SOSAlert.objects.create(incident=self.incident, recipient=self.r1, contact=self.c1, kind=SOSAlert.Kind.RAISED)
        SOSAlert.objects.create(incident=self.incident, recipient=self.r2, contact=self.c2, kind=SOSAlert.Kind.RAISED)
        self.client = APIClient()

    def test_respond_privacy_monotonic_guard_and_authorization(self):
        # Outsider gets 404 (never leaks incident existence via 409)
        self.client.force_authenticate(self.outsider)
        denied = self.client.post(f"/api/v1/sos-incidents/{self.incident.id}/respond/", {"status": "seen"}, format="json")
        self.assertEqual(denied.status_code, 404)

        # Recipient 1 marks calling; subsequent automatic 'seen' must not downgrade it
        self.client.force_authenticate(self.r1)
        calling = self.client.post(f"/api/v1/sos-incidents/{self.incident.id}/respond/", {"status": "calling"}, format="json")
        self.assertEqual(calling.status_code, 200)
        self.assertEqual(calling.data["responses"][0]["status"], "calling")

        downgrade = self.client.post(f"/api/v1/sos-incidents/{self.incident.id}/respond/", {"status": "seen"}, format="json")
        self.assertEqual(downgrade.status_code, 200)
        self.assertEqual(downgrade.data["responses"][0]["status"], "calling")

        # Recipient 2 marks on_my_way and only sees their own response
        self.client.force_authenticate(self.r2)
        omw = self.client.post(f"/api/v1/sos-incidents/{self.incident.id}/respond/", {"status": "on_my_way"}, format="json")
        self.assertEqual(omw.status_code, 200)
        self.assertEqual(len(omw.data["responses"]), 1)
        self.assertEqual(omw.data["responses"][0]["user_id"], self.r2.id)

        # Sender sees both recipient responses
        self.client.force_authenticate(self.sender)
        detail = self.client.get(f"/api/v1/sos-incidents/{self.incident.id}/")
        self.assertEqual(detail.status_code, 200)
        self.assertEqual({item["user_id"] for item in detail.data["responses"]}, {self.r1.id, self.r2.id})

        # Resolving blocks further responses with 409 Conflict
        self.incident.status = SOSIncident.Status.RESOLVED
        self.incident.resolved_at = timezone.now()
        self.incident.save(update_fields=["status", "resolved_at"])
        self.client.force_authenticate(self.r1)
        closed = self.client.post(f"/api/v1/sos-incidents/{self.incident.id}/respond/", {"status": "on_my_way"}, format="json")
        self.assertEqual(closed.status_code, 409)

    def test_attach_location_allows_newer_and_ignores_older(self):
        self.client.force_authenticate(self.sender)
        now = timezone.now()
        older = {
            "latitude": 28.4595,
            "longitude": 77.0266,
            "accuracy": 25.0,
            "captured_at": (now - timedelta(seconds=60)).isoformat(),
        }
        newer = {
            "latitude": 28.4602,
            "longitude": 77.0274,
            "accuracy": 12.0,
            "captured_at": now.isoformat(),
        }
        res_newer = self.client.put(f"/api/v1/sos-incidents/{self.incident.id}/location/", newer, format="json")
        self.assertEqual(res_newer.status_code, 200)
        self.assertAlmostEqual(res_newer.data["location"]["latitude"], 28.4602)

        res_older = self.client.put(f"/api/v1/sos-incidents/{self.incident.id}/location/", older, format="json")
        self.assertEqual(res_older.status_code, 200)
        self.assertAlmostEqual(res_older.data["location"]["latitude"], 28.4602)
