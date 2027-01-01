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


class DirectConnectionAndQRTests(TestCase):
    def setUp(self):
        self.maya = User.objects.create_user(username="maya", email="maya@example.test", first_name="Maya", password="!")
        self.riya = User.objects.create_user(username="riya", email="riya@example.test", first_name="Riya", password="!")
        self.client = APIClient()

    def test_qr_connect_request_accept_disconnect_and_reset(self):
        # Maya fetches her persistent personal QR
        self.client.force_authenticate(self.maya)
        me_res = self.client.get("/api/v1/connect/me/")
        self.assertEqual(me_res.status_code, 200)
        old_token = me_res.data["token"]
        short_code = me_res.data["short_code"]

        # Riya previews via dashed short code and sends request
        self.client.force_authenticate(self.riya)
        dashed = f"{short_code[:4].lower()}-{short_code[4:].lower()}"
        prev = self.client.post("/api/v1/connect/preview/", {"code": dashed}, format="json")
        self.assertEqual(prev.status_code, 200)
        self.assertFalse(prev.data["already_connected"])
        self.assertEqual(prev.data["name"], "Maya")

        req = self.client.post("/api/v1/connect/request/", {"code": old_token}, format="json")
        self.assertEqual(req.status_code, 201)
        request_id = req.data["request_id"]

        # Maya sees it live on connect/me and accepts right there
        self.client.force_authenticate(self.maya)
        me_pending = self.client.get("/api/v1/connect/me/")
        self.assertEqual(len(me_pending.data["pending_requests"]), 1)
        accepted = self.client.post(f"/api/v1/connect/requests/{request_id}/accept/")
        self.assertEqual(accepted.status_code, 200)
        self.assertEqual(accepted.data["kind"], "direct")
        circle_id = accepted.data["id"]

        # Direct circle cannot be renamed or expanded into a group
        self.assertEqual(self.client.patch(f"/api/v1/circles/{circle_id}/", {"name": "Oops"}, format="json").status_code, 400)
        self.assertEqual(self.client.post(f"/api/v1/circles/{circle_id}/invites/", {}, format="json").status_code, 400)

        # Either side disconnecting removes both memberships cleanly
        self.client.force_authenticate(self.riya)
        self.assertEqual(self.client.delete(f"/api/v1/circles/{circle_id}/membership/").status_code, 204)
        self.assertFalse(Membership.objects.filter(circle_id=circle_id, active=True).exists())

        # Maya resetting QR invalidates old token; pausing blocks new previews
        self.client.force_authenticate(self.maya)
        reset = self.client.post("/api/v1/connect/me/reset/")
        self.assertEqual(reset.status_code, 200)
        self.assertNotEqual(reset.data["token"], old_token)

        self.client.force_authenticate(self.riya)
        self.assertEqual(self.client.post("/api/v1/connect/preview/", {"code": old_token}, format="json").status_code, 404)

        self.client.force_authenticate(self.maya)
        self.client.patch("/api/v1/connect/me/", {"paused": True}, format="json")
        self.client.force_authenticate(self.riya)
        self.assertEqual(self.client.post("/api/v1/connect/preview/", {"code": reset.data["token"]}, format="json").status_code, 404)

    def test_shared_circle_and_mutual_connection_context(self):
        dev = User.objects.create_user(username="dev", email="dev@example.test", first_name="Dev", password="!")
        # First verify mutual 1-to-1 connection context via Dev
        from .connect import ensure_direct_circle
        ensure_direct_circle(self.maya, dev)
        ensure_direct_circle(self.riya, dev)

        self.client.force_authenticate(self.maya)
        maya_code = self.client.get("/api/v1/connect/me/").data["short_code"]

        self.client.force_authenticate(self.riya)
        prev = self.client.post("/api/v1/connect/preview/", {"code": maya_code}, format="json")
        self.assertEqual(prev.status_code, 200)
        self.assertEqual(prev.data["context_label"], "Mutual connection with Dev")

        # Shared group circle takes priority over mutual 1-to-1 connection
        flatmates = Circle.objects.create(owner=self.maya, name="Flatmates")
        Membership.objects.create(circle=flatmates, user=self.maya)
        Membership.objects.create(circle=flatmates, user=self.riya)

        prev_group = self.client.post("/api/v1/connect/preview/", {"code": maya_code}, format="json")
        self.assertEqual(prev_group.status_code, 200)
        self.assertEqual(prev_group.data["context_label"], "You’re both in Flatmates")

        # Incoming request banner on connect/me carries the same shared context
        self.client.post("/api/v1/connect/request/", {"code": maya_code}, format="json")
        self.client.force_authenticate(self.maya)
        pending = self.client.get("/api/v1/connect/me/").data["pending_requests"]
        self.assertEqual(pending[0]["context_label"], "You’re both in Flatmates")

