from django.db.models import Window
from django.db.models.functions import RowNumber
from django.contrib.auth import get_user_model
import hashlib
import secrets
from datetime import timedelta

from django.db import transaction
from django.db.models import Count, Prefetch, Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from drf_spectacular.utils import extend_schema, extend_schema_field
from rest_framework import generics, serializers, status
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response
from rest_framework.throttling import UserRateThrottle
from rest_framework.views import APIView

from accounts.models import DeviceInstallation
from followups.models import FollowUp
from notifications.models import NotificationOutbox
from journeys.models import JourneyRecipient
from journeys.services import idempotent

from .models import Circle, CircleMessage, CircleThreadState, Invite, Membership
from .stt import enqueue_voice_note_transcription, is_stt_enabled

CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


def generate_short_code():
    for _ in range(10):
        code = "".join(secrets.choice(CODE_ALPHABET) for _ in range(8))
        if not Invite.objects.filter(short_code=code).exists():
            return code
    raise RuntimeError("Could not generate a unique invitation code.")


def active_invites():
    return Invite.objects.filter(
        accepted_at__isnull=True,
        declined_at__isnull=True,
        revoked_at__isnull=True,
        expires_at__gt=timezone.now(),
    )


def resolve_invite(raw_token, user, lock=False):
    raw = raw_token.strip()
    token_hash = hashlib.sha256(raw.encode()).hexdigest()
    normalized = raw.replace("-", "").replace(" ", "").upper()
    query = Q(token_hash=token_hash)
    if normalized:
        query |= Q(short_code=normalized)
    qs = active_invites().select_related("circle", "circle__owner")
    if lock:
        qs = qs.select_for_update()
    invite = get_object_or_404(qs, query)
    if invite.email and invite.email.lower() != (user.email or "").lower():
        raise PermissionDenied("This invitation was sent to a different email address.")
    return invite


class MemberSerializer(serializers.ModelSerializer):
    user_id = serializers.IntegerField(read_only=True)
    name = serializers.CharField(source="user.first_name", read_only=True)
    avatar = serializers.CharField(source="user.avatar", read_only=True)

    class Meta:
        model = Membership
        fields = ["user_id", "name", "avatar", "share_phone"]


class CircleSerializer(serializers.ModelSerializer):
    members = serializers.SerializerMethodField()

    class Meta:
        model = Circle
        fields = ["id", "name", "kind", "owner_id", "members"]
        read_only_fields = ["kind", "owner_id", "members"]

    @extend_schema_field(MemberSerializer(many=True))
    def get_members(self, circle) -> list:
        members = getattr(circle, "active_members", None)
        if members is None:
            members = circle.memberships.filter(active=True).select_related("user").order_by("id")
        return MemberSerializer(members, many=True).data


class CircleView(generics.ListCreateAPIView):
    serializer_class = CircleSerializer

    def get_queryset(self):
        return (
            Circle.objects.filter(memberships__user=self.request.user, memberships__active=True)
            .prefetch_related(
                Prefetch(
                    "memberships",
                    queryset=Membership.objects.filter(active=True).select_related("user").order_by("id"),
                    to_attr="active_members",
                )
            )
            .order_by("name")
        )

    @transaction.atomic
    def perform_create(self, serializer):
        circle = serializer.save(owner=self.request.user)
        Membership.objects.create(circle=circle, user=self.request.user)


class InviteInput(serializers.Serializer):
    email = serializers.EmailField(required=False, allow_blank=True, default="")


class InviteOutput(serializers.Serializer):
    id = serializers.IntegerField()
    token = serializers.CharField()
    short_code = serializers.CharField()
    email = serializers.EmailField(allow_blank=True)
    expires_at = serializers.DateTimeField()


class PendingCircleInviteSerializer(serializers.ModelSerializer):
    status = serializers.SerializerMethodField()

    class Meta:
        model = Invite
        fields = ["id", "email", "short_code", "created_at", "expires_at", "accepted_at", "status"]

    def get_status(self, invite) -> str:
        if invite.accepted_at:
            return "accepted"
        if invite.declined_at:
            return "declined"
        if invite.expires_at <= timezone.now():
            return "expired"
        return "pending"


class InviteView(APIView):
    @extend_schema(responses={200: PendingCircleInviteSerializer(many=True)})
    def get(self, request, circle_id):
        circle = get_object_or_404(Circle, id=circle_id, owner=request.user)
        invites = (
            Invite.objects.filter(circle=circle, revoked_at__isnull=True)
            .filter(Q(accepted_at__isnull=False) | Q(declined_at__isnull=False) | Q(expires_at__gt=timezone.now()))
            .order_by("-created_at")[:20]
        )
        return Response(PendingCircleInviteSerializer(invites, many=True).data)

    @extend_schema(request=InviteInput, responses={201: InviteOutput})
    @transaction.atomic
    def post(self, request, circle_id):
        circle = get_object_or_404(Circle, id=circle_id, owner=request.user)
        if circle.kind == Circle.Kind.DIRECT:
            raise ValidationError("Direct connections can’t invite more members. Create a Circle instead.")
        payload = InviteInput(data=request.data)
        payload.is_valid(raise_exception=True)
        email = payload.validated_data["email"].strip().lower()
        if email:
            if Membership.objects.filter(circle=circle, active=True, user__email__iexact=email).exists():
                raise ValidationError("This person is already a member of the circle.")
            active_invites().filter(circle=circle, email__iexact=email).update(revoked_at=timezone.now())
        token = secrets.token_urlsafe(32)
        short_code = generate_short_code()
        invite = Invite.objects.create(
            circle=circle,
            email=email,
            short_code=short_code,
            token_hash=hashlib.sha256(token.encode()).hexdigest(),
            expires_at=timezone.now() + timedelta(days=2),
        )
        return Response(
            InviteOutput({
                "id": invite.id,
                "token": token,
                "short_code": short_code,
                "email": email,
                "expires_at": invite.expires_at,
            }).data,
            status=201,
        )


class InviteDetailView(APIView):
    @extend_schema(request=None, responses={204: None})
    def delete(self, request, circle_id, invite_id):
        circle = get_object_or_404(Circle, id=circle_id, owner=request.user)
        invite = get_object_or_404(Invite, pk=invite_id, circle=circle, revoked_at__isnull=True)
        invite.revoked_at = timezone.now()
        invite.save(update_fields=["revoked_at"])
        return Response(status=status.HTTP_204_NO_CONTENT)


class InvitePreviewSerializer(serializers.Serializer):
    id = serializers.IntegerField()
    circle_id = serializers.UUIDField()
    circle_name = serializers.CharField()
    inviter_name = serializers.CharField()
    member_count = serializers.IntegerField()
    expires_at = serializers.DateTimeField()


def serialize_invite_preview(invite, member_count=None):
    owner = invite.circle.owner
    inviter = owner.get_full_name().strip() or owner.first_name or "Someone"
    if member_count is None:
        member_count = invite.circle.memberships.filter(active=True).count()
    return {
        "id": invite.id,
        "circle_id": invite.circle_id,
        "circle_name": invite.circle.name,
        "inviter_name": inviter,
        "member_count": member_count,
        "expires_at": invite.expires_at,
    }


class PendingInviteListView(APIView):
    @extend_schema(responses={200: InvitePreviewSerializer(many=True)})
    def get(self, request):
        email = (request.user.email or "").strip()
        if not email:
            return Response([])
        invites = (
            active_invites()
            .filter(email__iexact=email)
            .exclude(email="")
            .select_related("circle", "circle__owner")
            .annotate(member_count=Count("circle__memberships", filter=Q(circle__memberships__active=True)))
            .order_by("-created_at")
        )
        data = [serialize_invite_preview(item, item.member_count) for item in invites]
        return Response(InvitePreviewSerializer(data, many=True).data)


class PreviewInput(serializers.Serializer):
    token = serializers.CharField(max_length=128)


class InviteActionThrottle(UserRateThrottle):
    scope = "invite-action"
    rate = "10/min"


class InvitePreviewView(APIView):
    throttle_classes = [InviteActionThrottle]

    @extend_schema(request=PreviewInput, responses={200: InvitePreviewSerializer})
    def post(self, request):
        payload = PreviewInput(data=request.data)
        payload.is_valid(raise_exception=True)
        invite = resolve_invite(payload.validated_data["token"], request.user)
        return Response(InvitePreviewSerializer(serialize_invite_preview(invite)).data)


class AcceptInput(serializers.Serializer):
    token = serializers.CharField(max_length=128, required=False, allow_blank=True)
    invite_id = serializers.IntegerField(required=False)

    def validate(self, attrs):
        if not (attrs.get("token") or "").strip() and attrs.get("invite_id") is None:
            raise ValidationError("Provide an invitation code or invite ID.")
        return attrs


class InviteAcceptView(APIView):
    throttle_classes = [InviteActionThrottle]

    @extend_schema(request=AcceptInput, responses=CircleSerializer)
    @transaction.atomic
    def post(self, request):
        payload = AcceptInput(data=request.data)
        payload.is_valid(raise_exception=True)
        invite_id = payload.validated_data.get("invite_id")
        if invite_id is not None:
            email = (request.user.email or "").strip()
            if not email:
                raise PermissionDenied("Add an email address to accept this invitation.")
            invite = get_object_or_404(
                active_invites().select_for_update().select_related("circle"),
                pk=invite_id,
                email__iexact=email,
            )
        else:
            invite = resolve_invite(payload.validated_data["token"], request.user, lock=True)
        Membership.objects.update_or_create(circle=invite.circle, user=request.user, defaults={"active": True})
        # Email-targeted invites are single-use; open share codes/links stay reusable until revoked or expired.
        if invite.email:
            invite.accepted_at = timezone.now()
            invite.save(update_fields=["accepted_at"])
        from config.analytics import capture
        capture(
            "invite_accepted",
            request.user.id,
            {"invite_kind": "email" if invite.email else "open_link"},
            after_commit=True,
        )
        return Response(CircleSerializer(invite.circle).data)


class InviteDeclineView(APIView):
    @extend_schema(request=None, responses={204: None})
    def post(self, request, invite_id):
        email = (request.user.email or "").strip()
        if not email:
            raise PermissionDenied("No email address on this account.")
        invite = get_object_or_404(active_invites(), pk=invite_id, email__iexact=email)
        invite.declined_at = timezone.now()
        invite.save(update_fields=["declined_at"])
        return Response(status=status.HTTP_204_NO_CONTENT)


class SharePhoneInput(serializers.Serializer):
    share_phone = serializers.BooleanField()


class MembershipView(APIView):
    @extend_schema(request=SharePhoneInput, responses=MemberSerializer)
    def patch(self, request, circle_id):
        member = get_object_or_404(Membership, circle_id=circle_id, user=request.user, active=True)
        payload = SharePhoneInput(data=request.data)
        payload.is_valid(raise_exception=True)
        share_phone = payload.validated_data["share_phone"]
        if share_phone and not request.user.phone_number:
            raise ValidationError("Add your phone number before enabling sharing.")
        member.share_phone = share_phone
        member.save(update_fields=["share_phone"])
        return Response(MemberSerializer(member).data)

    @extend_schema(request=None, responses={204: None})
    @transaction.atomic
    def delete(self, request, circle_id):
        circle = get_object_or_404(Circle.objects.select_for_update(), id=circle_id)
        if circle.kind == Circle.Kind.DIRECT:
            get_object_or_404(Membership, circle=circle, user=request.user, active=True)
            Membership.objects.filter(circle=circle).update(active=False, share_phone=False)
            JourneyRecipient.objects.filter(journey__circle=circle).update(revoked=True)
            return Response(status=status.HTTP_204_NO_CONTENT)
        if circle.owner_id == request.user.id:
            raise ValidationError("As the owner, delete the circle instead of leaving.")
        member = get_object_or_404(Membership, circle=circle, user=request.user, active=True)
        member.active = False
        member.share_phone = False
        member.save(update_fields=["active", "share_phone"])
        JourneyRecipient.objects.filter(journey__circle=circle, user=request.user).update(revoked=True)
        return Response(status=status.HTTP_204_NO_CONTENT)


class CircleRenameInput(serializers.Serializer):
    name = serializers.CharField(max_length=80, trim_whitespace=True)


class CircleDetailView(APIView):
    @extend_schema(request=CircleRenameInput, responses=CircleSerializer)
    @transaction.atomic
    def patch(self, request, circle_id):
        payload = CircleRenameInput(data=request.data)
        payload.is_valid(raise_exception=True)
        circle = get_object_or_404(Circle.objects.select_for_update(), id=circle_id, owner=request.user)
        if circle.kind == Circle.Kind.DIRECT:
            raise ValidationError("Direct connections can’t be renamed.")
        circle.name = payload.validated_data["name"]
        circle.save(update_fields=["name"])
        return Response(CircleSerializer(circle).data)

    @extend_schema(request=None, responses={204: None})
    @transaction.atomic
    def delete(self, request, circle_id):
        circle = get_object_or_404(Circle.objects.select_for_update(), id=circle_id, owner=request.user)
        if circle.kind == Circle.Kind.DIRECT:
            Membership.objects.filter(circle=circle).update(active=False, share_phone=False)
            JourneyRecipient.objects.filter(journey__circle=circle).update(revoked=True)
            return Response(status=status.HTTP_204_NO_CONTENT)
        circle.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class MemberRemovalView(APIView):
    @extend_schema(request=None, responses={204: None})
    @transaction.atomic
    def delete(self, request, circle_id, user_id):
        circle = get_object_or_404(Circle.objects.select_for_update(), id=circle_id, owner=request.user)
        if circle.kind == Circle.Kind.DIRECT:
            raise ValidationError("Use disconnect to remove a 1-to-1 connection.")
        if user_id == request.user.id:
            raise ValidationError("The circle owner cannot be removed.")
        Membership.objects.filter(circle=circle, user_id=user_id).update(active=False, share_phone=False)
        JourneyRecipient.objects.filter(journey__circle=circle, user_id=user_id).update(revoked=True)
        FollowUp.objects.filter(journey__circle=circle, assignee_id=user_id).exclude(
            status=FollowUp.Status.RESOLVED
        ).update(status=FollowUp.Status.RESOLVED)
        return Response(status=status.HTTP_204_NO_CONTENT)


def parse_thread(raw_thread, user):
    if raw_thread.startswith("circle:"):
        circle_id = raw_thread[7:]
        circle = get_object_or_404(Circle, id=circle_id, memberships__user=user, memberships__active=True)
        return circle, None
    if raw_thread.startswith("dm:"):
        raw_id = raw_thread[3:]
        if not raw_id.isdigit():
            raise ValidationError("Invalid conversation.")
        peer_id = int(raw_id)
        if peer_id == user.id:
            raise ValidationError("Cannot message yourself.")
        shared = Membership.objects.filter(
            user=user, active=True, circle__memberships__user_id=peer_id, circle__memberships__active=True
        ).exists()
        if not shared:
            raise PermissionDenied("You do not share an active circle with this person.")
        peer = get_object_or_404(get_user_model(), pk=peer_id, is_active=True)
        return None, peer
    raise ValidationError("Invalid conversation thread.")


ALLOWED_IMAGE_PREFIXES = (
    "data:image/jpeg;base64,",
    "data:image/png;base64,",
    "data:image/webp;base64,",
)


class CircleMessagePostcardSerializer(serializers.Serializer):
    moment = serializers.CharField(max_length=80, required=False, allow_blank=True, default="")
    area = serializers.CharField(max_length=120, required=False, allow_blank=True, default="")
    local_time = serializers.CharField(max_length=40, required=False, allow_blank=True, default="")
    note = serializers.CharField(max_length=400, required=False, allow_blank=True, default="")
    photo_data_url = serializers.CharField(max_length=2000000, required=False, allow_blank=True, default="")

    def validate_photo_data_url(self, value):
        if value and not value.startswith(ALLOWED_IMAGE_PREFIXES):
            raise serializers.ValidationError("Only JPEG, PNG or WebP image data URLs are allowed.")
        return value


class CircleMessageMediaSerializer(serializers.Serializer):
    kind = serializers.ChoiceField(choices=["photo", "voice"])
    data_url = serializers.CharField(max_length=2000000)
    duration_ms = serializers.IntegerField(min_value=0, max_value=65000, required=False, default=0)

    def validate(self, attrs):
        url = attrs["data_url"]
        prefixes = ALLOWED_IMAGE_PREFIXES if attrs["kind"] == "photo" else ("data:audio/mp4;base64,", "data:audio/m4a;base64,", "data:audio/webm;base64,", "data:audio/ogg;base64,")
        if not url.startswith(prefixes):
            raise serializers.ValidationError("Unsupported attachment format.")
        return attrs


class CircleMessageReplyPreviewSerializer(serializers.Serializer):
    id = serializers.IntegerField()
    sender_name = serializers.CharField()
    body = serializers.CharField()
    media_kind = serializers.CharField(required=False, allow_null=True)


class CircleMessageSerializer(serializers.Serializer):
    id = serializers.IntegerField()
    thread = serializers.CharField(required=False)
    body = serializers.CharField()
    sender_id = serializers.IntegerField()
    sender_name = serializers.CharField()
    is_ping = serializers.BooleanField()
    postcard = CircleMessagePostcardSerializer(required=False, allow_null=True)
    media = CircleMessageMediaSerializer(required=False, allow_null=True)
    transcript = serializers.CharField(required=False, allow_blank=True, default="")
    transcript_status = serializers.CharField(required=False, allow_blank=True, default="")
    can_transcribe = serializers.BooleanField(required=False, default=False)
    media_omitted = serializers.BooleanField(required=False, default=False)
    postcard_omitted = serializers.BooleanField(required=False, default=False)
    reactions = serializers.DictField(child=serializers.CharField(max_length=24), required=False, default=dict)
    reply_to = CircleMessageReplyPreviewSerializer(required=False, allow_null=True)
    receipt = serializers.ChoiceField(choices=("sent", "delivered", "read"), required=False, allow_null=True)
    mine = serializers.BooleanField()
    sent_at = serializers.DateTimeField()


REACTION_CHOICES = (
    "heart",
    "safe_travels",
    "call_soon",
    "❤️",
    "👍",
    "😂",
    "😮",
    "🙏",
    "😢",
)


class MessageReactInput(serializers.Serializer):
    reaction = serializers.ChoiceField(choices=REACTION_CHOICES, allow_blank=True)


class MessageSendInput(serializers.Serializer):
    thread = serializers.CharField(max_length=64)
    body = serializers.CharField(max_length=1000, required=False, allow_blank=True, default="")
    is_ping = serializers.BooleanField(required=False, default=False)
    media = CircleMessageMediaSerializer(required=False, allow_null=True)
    reply_to_id = serializers.IntegerField(required=False, allow_null=True)


def _bump_thread_state(user_id, thread, latest_id, mark_read=False):
    if not latest_id or not thread:
        return
    obj, _ = CircleThreadState.objects.get_or_create(
        user_id=user_id,
        thread=thread,
        defaults={
            "delivered_id": latest_id,
            "read_id": latest_id if mark_read else 0,
        },
    )
    fields = []
    if latest_id > obj.delivered_id:
        obj.delivered_id = latest_id
        fields.append("delivered_id")
    if mark_read and latest_id > obj.read_id:
        obj.read_id = latest_id
        fields.append("read_id")
    if fields:
        obj.save(update_fields=[*fields, "updated_at"])


def _peer_thread_key(circle, peer_id, user_id):
    if circle is not None:
        return f"circle:{circle.id}"
    return f"dm:{user_id}"


def _compute_receipt(msg_id, states, total_recipients):
    if total_recipients <= 0:
        return "sent"
    if not states:
        return "sent"
    read_count = sum(1 for st in states if st.read_id >= msg_id)
    if read_count >= total_recipients:
        return "read"
    delivered_count = sum(1 for st in states if st.delivered_id >= msg_id)
    if delivered_count > 0:
        return "delivered"
    return "sent"


def _serialize_reply_preview(reply, omit_media=False):
    if reply is None:
        return None
    media_kind = None
    if not omit_media:
        if isinstance(reply.media, dict):
            media_kind = reply.media.get("kind")
        elif reply.postcard:
            media_kind = "postcard"
    return {
        "id": reply.id,
        "sender_name": reply.sender.first_name or "Circle member",
        "body": reply.body,
        "media_kind": media_kind,
    }


def serialize_circle_message(
    msg,
    user_id,
    thread=None,
    include_attachments=True,
    omit_blob=False,
    receipt=None,
):
    is_mine = msg.sender_id == user_id
    data = {
        "id": msg.id,
        "body": msg.body,
        "sender_id": msg.sender_id,
        "sender_name": msg.sender.first_name or "Circle member",
        "is_ping": msg.is_ping,
        "postcard": None if (not include_attachments or omit_blob) else msg.postcard,
        "media": None if (not include_attachments or omit_blob) else msg.media,
        "transcript": (msg.transcript or "") if include_attachments else "",
        "transcript_status": (msg.transcript_status or "") if include_attachments else "",
        "can_transcribe": bool(is_stt_enabled()) if include_attachments else False,
        "media_omitted": bool(include_attachments and omit_blob),
        "postcard_omitted": bool(include_attachments and omit_blob),
        "reactions": (msg.reactions or {}) if include_attachments else {},
        "reply_to": _serialize_reply_preview(msg.reply_to, omit_media=omit_blob) if include_attachments else None,
        "receipt": (receipt or "sent") if is_mine else None,
        "mine": is_mine,
        "sent_at": msg.sent_at,
    }
    if thread is not None:
        data["thread"] = thread
    return data


class MessageReactView(APIView):
    @extend_schema(request=MessageReactInput, responses={200: CircleMessageSerializer})
    @transaction.atomic
    def post(self, request, message_id):
        payload = MessageReactInput(data=request.data)
        payload.is_valid(raise_exception=True)
        reaction = payload.validated_data["reaction"]
        msg = get_object_or_404(
            CircleMessage.objects.select_for_update().select_related("sender", "reply_to", "reply_to__sender"),
            pk=message_id,
        )
        if msg.circle_id is not None:
            allowed = Membership.objects.filter(
                circle_id=msg.circle_id, user=request.user, active=True
            ).exists()
            thread = f"circle:{msg.circle_id}"
        else:
            allowed = request.user.id in (msg.sender_id, msg.recipient_id)
            peer_id = msg.recipient_id if msg.sender_id == request.user.id else msg.sender_id
            thread = f"dm:{peer_id}"
        if not allowed:
            raise PermissionDenied("You do not have access to this message.")
        reactions = dict(msg.reactions or {})
        key = str(request.user.id)
        if not reaction or reactions.get(key) == reaction:
            reactions.pop(key, None)
        else:
            reactions[key] = reaction
        msg.reactions = reactions
        msg.save(update_fields=["reactions"])
        return Response(CircleMessageSerializer(serialize_circle_message(msg, request.user.id, thread=thread)).data)


class MessageTranscribeView(APIView):
    """Trigger on-demand transcription for a single voice note (flag-gated)."""

    @extend_schema(responses={200: CircleMessageSerializer, 202: CircleMessageSerializer})
    def post(self, request, message_id):
        if not is_stt_enabled():
            return Response({"detail": "Voice note transcription is disabled."}, status=503)

        msg = get_object_or_404(
            CircleMessage.objects.select_related("sender", "reply_to", "reply_to__sender"),
            pk=message_id,
        )
        if msg.circle_id is not None:
            allowed = Membership.objects.filter(
                circle_id=msg.circle_id, user=request.user, active=True
            ).exists()
            thread = f"circle:{msg.circle_id}"
        else:
            allowed = request.user.id in (msg.sender_id, msg.recipient_id)
            peer_id = msg.recipient_id if msg.sender_id == request.user.id else msg.sender_id
            thread = f"dm:{peer_id}"
        if not allowed:
            raise PermissionDenied("You do not have access to this message.")

        if not isinstance(msg.media, dict) or msg.media.get("kind") != "voice":
            raise ValidationError("Only voice messages can be transcribed.")

        if msg.transcript_status == "completed" and (msg.transcript or "").strip():
            return Response(CircleMessageSerializer(serialize_circle_message(msg, request.user.id, thread=thread)).data)

        if msg.transcript_status != "pending":
            msg.transcript_status = "pending"
            msg.save(update_fields=["transcript_status"])
            enqueue_voice_note_transcription(
                msg.id,
                msg.media.get("data_url", ""),
                msg.media.get("duration_ms"),
            )

        return Response(
            CircleMessageSerializer(serialize_circle_message(msg, request.user.id, thread=thread)).data,
            status=202,
        )


class MessageOverviewView(APIView):
    @extend_schema(responses={200: CircleMessageSerializer(many=True)})
    def get(self, request):
        user = request.user
        circle_ids = list(
            Membership.objects.filter(user=user, active=True).values_list("circle_id", flat=True)
        )
        if not circle_ids:
            return Response([])

        circle_msgs = (
            CircleMessage.objects.filter(circle_id__in=circle_ids)
            .select_related("sender")
            .defer("postcard", "media", "reactions")
            .annotate(rank=Window(RowNumber(), partition_by=["circle_id"], order_by="-id"))
            .filter(rank=1)
        )
        previews = []
        for msg in circle_msgs:
            thread_key = f"circle:{msg.circle_id}"
            _bump_thread_state(user.id, thread_key, msg.id, mark_read=False)
            previews.append(serialize_circle_message(msg, user.id, thread=thread_key, include_attachments=False))

        peer_ids = list(
            Membership.objects.filter(circle_id__in=circle_ids, active=True)
            .exclude(user=user)
            .values_list("user_id", flat=True)
            .distinct()
        )
        if peer_ids:
            dm_msgs = (
                CircleMessage.objects.filter(circle__isnull=True)
                .filter(
                    Q(sender=user, recipient_id__in=peer_ids)
                    | Q(sender_id__in=peer_ids, recipient=user)
                )
                .select_related("sender")
                .defer("postcard", "media", "reactions")
                .order_by("-id")
            )
            seen_peers = set()
            for msg in dm_msgs:
                peer_id = msg.recipient_id if msg.sender_id == user.id else msg.sender_id
                if peer_id in seen_peers:
                    continue
                seen_peers.add(peer_id)
                thread_key = f"dm:{peer_id}"
                _bump_thread_state(user.id, thread_key, msg.id, mark_read=False)
                previews.append(
                    serialize_circle_message(msg, user.id, thread=thread_key, include_attachments=False)
                )

        previews.sort(key=lambda item: item["sent_at"], reverse=True)
        return Response(CircleMessageSerializer(previews, many=True).data)


class MessageSendThrottle(UserRateThrottle):
    scope = "message-send"
    rate = "30/min"


class MessageThreadView(APIView):
    def get_throttles(self):
        if self.request.method == "POST":
            return [MessageSendThrottle()]
        return super().get_throttles()

    @extend_schema(responses={200: CircleMessageSerializer(many=True)})
    def get(self, request):
        raw_thread = (request.query_params.get("thread") or "").strip()
        if not raw_thread:
            raise ValidationError("Thread is required.")
        circle, peer = parse_thread(raw_thread, request.user)
        raw_skip = (request.query_params.get("skip_blob_ids") or "").strip()
        skip_ids = set()
        if raw_skip:
            for part in raw_skip.split(","):
                part = part.strip()
                if part.isdigit():
                    skip_ids.add(int(part))

        if circle is not None:
            qs = CircleMessage.objects.filter(circle=circle)
            recipient_ids = list(
                Membership.objects.filter(circle=circle, active=True)
                .exclude(user=request.user)
                .values_list("user_id", flat=True)
            )
            other_thread = _peer_thread_key(circle, None, request.user.id)
        else:
            qs = CircleMessage.objects.filter(circle__isnull=True).filter(
                Q(sender=request.user, recipient=peer) | Q(sender=peer, recipient=request.user)
            )
            recipient_ids = [peer.id]
            other_thread = _peer_thread_key(None, peer.id, request.user.id)

        meta_qs = qs.select_related("sender", "reply_to", "reply_to__sender")
        recent_ids = list(qs.order_by("-id").values_list("id", flat=True)[:50])
        if not recent_ids:
            return Response([])

        latest_id = recent_ids[0]
        _bump_thread_state(request.user.id, raw_thread, latest_id, mark_read=True)

        blob_ids = [mid for mid in recent_ids if mid not in skip_ids]
        messages_by_id = {}
        if blob_ids:
            for m in meta_qs.filter(id__in=blob_ids):
                messages_by_id[m.id] = (m, False)
        skipped_subset = [mid for mid in recent_ids if mid in skip_ids]
        if skipped_subset:
            for m in meta_qs.filter(id__in=skipped_subset).defer("media", "postcard", "reply_to__media", "reply_to__postcard"):
                messages_by_id[m.id] = (m, True)

        messages = [messages_by_id[mid] for mid in reversed(recent_ids) if mid in messages_by_id]

        states = (
            list(CircleThreadState.objects.filter(user_id__in=recipient_ids, thread=other_thread))
            if recipient_ids
            else []
        )
        total_recipients = len(recipient_ids)

        return Response(
            CircleMessageSerializer(
                [
                    serialize_circle_message(
                        m,
                        request.user.id,
                        thread=raw_thread,
                        omit_blob=omitted,
                        receipt=_compute_receipt(m.id, states, total_recipients) if m.sender_id == request.user.id else None,
                    )
                    for m, omitted in messages
                ],
                many=True,
            ).data
        )

    @extend_schema(request=MessageSendInput, responses={201: CircleMessageSerializer})
    @idempotent
    def post(self, request):
        payload = MessageSendInput(data=request.data)
        payload.is_valid(raise_exception=True)
        raw_thread = payload.validated_data["thread"].strip()
        is_ping = payload.validated_data["is_ping"]
        media = payload.validated_data.get("media")
        reply_to_id = payload.validated_data.get("reply_to_id")
        body = payload.validated_data["body"].strip() or (
            "Photo" if media and media["kind"] == "photo" else
            "Voice message" if media else "Pinged to get your attention" if is_ping else ""
        )
        if not body:
            raise ValidationError("Enter a message.")
        circle, peer = parse_thread(raw_thread, request.user)
        reply_to = None
        if reply_to_id:
            if circle is not None:
                reply_to = CircleMessage.objects.select_related("sender").filter(
                    pk=reply_to_id, circle=circle
                ).first()
            else:
                reply_to = CircleMessage.objects.select_related("sender").filter(
                    pk=reply_to_id, circle__isnull=True
                ).filter(
                    Q(sender=request.user, recipient=peer) | Q(sender=peer, recipient=request.user)
                ).first()
        msg = CircleMessage.objects.create(
            circle=circle,
            recipient=peer,
            sender=request.user,
            body=body,
            is_ping=is_ping,
            media=media,
            reply_to=reply_to,
        )
        _bump_thread_state(request.user.id, raw_thread, msg.id, mark_read=True)
        if is_ping:
            if circle is not None:
                recipient_ids = list(
                    Membership.objects.filter(circle=circle, active=True)
                    .exclude(user=request.user)
                    .values_list("user_id", flat=True)
                )
            else:
                recipient_ids = [peer.id]
            if recipient_ids:
                devices = DeviceInstallation.objects.filter(user_id__in=recipient_ids).exclude(push_token="")
                NotificationOutbox.objects.bulk_create([
                    NotificationOutbox(circle_message=msg, device=device) for device in devices
                ])
        return Response(
            CircleMessageSerializer(
                serialize_circle_message(msg, request.user.id, thread=raw_thread, receipt="sent")
            ).data,
            status=201,
        )
