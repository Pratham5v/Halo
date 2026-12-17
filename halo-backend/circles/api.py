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
from rest_framework.views import APIView

from followups.models import FollowUp
from journeys.models import JourneyRecipient

from .models import Circle, Invite, Membership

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

    class Meta:
        model = Membership
        fields = ["user_id", "name", "share_phone"]


class CircleSerializer(serializers.ModelSerializer):
    members = serializers.SerializerMethodField()

    class Meta:
        model = Circle
        fields = ["id", "name", "owner_id", "members"]
        read_only_fields = ["owner_id", "members"]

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
    class Meta:
        model = Invite
        fields = ["id", "email", "short_code", "created_at", "expires_at"]


class InviteView(APIView):
    @extend_schema(responses={200: PendingCircleInviteSerializer(many=True)})
    def get(self, request, circle_id):
        circle = get_object_or_404(Circle, id=circle_id, owner=request.user)
        invites = active_invites().filter(circle=circle).order_by("-created_at")
        return Response(PendingCircleInviteSerializer(invites, many=True).data)

    @extend_schema(request=InviteInput, responses={201: InviteOutput})
    @transaction.atomic
    def post(self, request, circle_id):
        circle = get_object_or_404(Circle, id=circle_id, owner=request.user)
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
        invite = get_object_or_404(active_invites(), pk=invite_id, circle=circle)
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


class InvitePreviewView(APIView):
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
        invite.accepted_at = timezone.now()
        invite.save(update_fields=["accepted_at"])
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


class MemberRemovalView(APIView):
    @extend_schema(request=None, responses={204: None})
    @transaction.atomic
    def delete(self, request, circle_id, user_id):
        circle = get_object_or_404(Circle.objects.select_for_update(), id=circle_id, owner=request.user)
        if user_id == request.user.id:
            raise ValidationError("The circle owner cannot be removed.")
        Membership.objects.filter(circle=circle, user_id=user_id).update(active=False, share_phone=False)
        JourneyRecipient.objects.filter(journey__circle=circle, user_id=user_id).update(revoked=True)
        FollowUp.objects.filter(journey__circle=circle, assignee_id=user_id).exclude(
            status=FollowUp.Status.RESOLVED
        ).update(status=FollowUp.Status.RESOLVED)
        return Response(status=status.HTTP_204_NO_CONTENT)
