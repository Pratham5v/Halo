from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

from .models import Circle, Membership

User = get_user_model()


class CircleInviteTests(TestCase):
    def setUp(self):
        self.owner = User.objects.create_user(username="owner", email="owner@example.test", first_name="Maya", password="!")
        self.friend = User.objects.create_user(username="friend", email="friend@example.test", first_name="Riya", password="!")
        self.other = User.objects.create_user(username="other", email="other@example.test", first_name="Dev", password="!")
        self.circle = Circle.objects.create(owner=self.owner, name="Flatmates")
        Membership.objects.create(circle=self.circle, user=self.owner)
        self.client = APIClient()

    def test_email_invite_pending_preview_accept_and_decline(self):
        self.client.force_authenticate(self.owner)
        res = self.client.post(f"/api/v1/circles/{self.circle.id}/invites/", {"email": "friend@example.test"}, format="json")
        self.assertEqual(res.status_code, 201)
        invite_id = res.data["id"]
        short_code = res.data["short_code"]
        self.assertEqual(len(short_code), 8)

        # Owner sees pending invite
        listed = self.client.get(f"/api/v1/circles/{self.circle.id}/invites/")
        self.assertEqual(listed.status_code, 200)
        self.assertEqual(len(listed.data), 1)

        # Wrong user cannot preview
        self.client.force_authenticate(self.other)
        denied = self.client.post("/api/v1/invites/preview/", {"token": short_code}, format="json")
        self.assertEqual(denied.status_code, 403)

        # Invited user sees it in pending list and can preview with dashed short code
        self.client.force_authenticate(self.friend)
        pending = self.client.get("/api/v1/invites/pending/")
        self.assertEqual(pending.status_code, 200)
        self.assertEqual(len(pending.data), 1)
        self.assertEqual(pending.data[0]["circle_name"], "Flatmates")

        dashed = f"{short_code[:4].lower()}-{short_code[4:].lower()}"
        preview = self.client.post("/api/v1/invites/preview/", {"token": dashed}, format="json")
        self.assertEqual(preview.status_code, 200)
        self.assertEqual(preview.data["inviter_name"], "Maya")

        # Accept by invite_id
        accepted = self.client.post("/api/v1/invites/accept/", {"invite_id": invite_id}, format="json")
        self.assertEqual(accepted.status_code, 200)
        self.assertTrue(Membership.objects.filter(circle=self.circle, user=self.friend, active=True).exists())

    def test_open_link_invite_and_revoke(self):
        self.client.force_authenticate(self.owner)
        res = self.client.post(f"/api/v1/circles/{self.circle.id}/invites/", {}, format="json")
        self.assertEqual(res.status_code, 201)
        token = res.data["token"]
        invite_id = res.data["id"]

        # Anyone can preview open link invite
        self.client.force_authenticate(self.other)
        preview = self.client.post("/api/v1/invites/preview/", {"token": token}, format="json")
        self.assertEqual(preview.status_code, 200)

        # Owner revokes it
        self.client.force_authenticate(self.owner)
        revoked = self.client.delete(f"/api/v1/circles/{self.circle.id}/invites/{invite_id}/")
        self.assertEqual(revoked.status_code, 204)

        # No longer valid
        self.client.force_authenticate(self.other)
        gone = self.client.post("/api/v1/invites/preview/", {"token": token}, format="json")
        self.assertEqual(gone.status_code, 404)

    def test_decline_pending_invite(self):
        self.client.force_authenticate(self.owner)
        res = self.client.post(f"/api/v1/circles/{self.circle.id}/invites/", {"email": "friend@example.test"}, format="json")
        invite_id = res.data["id"]

        self.client.force_authenticate(self.friend)
        declined = self.client.post(f"/api/v1/invites/{invite_id}/decline/")
        self.assertEqual(declined.status_code, 204)
        pending = self.client.get("/api/v1/invites/pending/")
        self.assertEqual(pending.data, [])
