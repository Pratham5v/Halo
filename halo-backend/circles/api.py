import hashlib
import secrets
from datetime import timedelta

from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from drf_spectacular.utils import extend_schema, extend_schema_field
from rest_framework import generics, serializers, status
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from followups.models import FollowUp
from journeys.models import JourneyRecipient

from .models import Circle, Invite, Membership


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
        return MemberSerializer(circle.memberships.filter(active=True).select_related("user").order_by("id"), many=True).data


class CircleView(generics.ListCreateAPIView):
    serializer_class = CircleSerializer

    def get_queryset(self):
        return Circle.objects.filter(memberships__user=self.request.user, memberships__active=True).order_by("name")

    @transaction.atomic
    def perform_create(self, serializer):
        circle = serializer.save(owner=self.request.user)
        Membership.objects.create(circle=circle, user=self.request.user)


class InviteInput(serializers.Serializer):
    email = serializers.EmailField()


class InviteOutput(serializers.Serializer):
    token = serializers.CharField()
    expires_at = serializers.DateTimeField()


class InviteView(APIView):
    @extend_schema(request=InviteInput, responses={201: InviteOutput})
    def post(self, request, circle_id):
        circle = get_object_or_404(Circle, id=circle_id, owner=request.user)
        payload = InviteInput(data=request.data)
        payload.is_valid(raise_exception=True)
        token = secrets.token_urlsafe(32)
        invite = Invite.objects.create(
            circle=circle,
            email=payload.validated_data["email"].lower(),
            token_hash=hashlib.sha256(token.encode()).hexdigest(),
            expires_at=timezone.now() + timedelta(days=2),
        )
        return Response(InviteOutput({"token": token, "expires_at": invite.expires_at}).data, status=201)


class AcceptInput(serializers.Serializer):
    token = serializers.CharField(max_length=128)


class InviteAcceptView(APIView):
    @extend_schema(request=AcceptInput, responses=CircleSerializer)
    @transaction.atomic
    def post(self, request):
        payload = AcceptInput(data=request.data)
        payload.is_valid(raise_exception=True)
        token_hash = hashlib.sha256(payload.validated_data["token"].encode()).hexdigest()
        invite = get_object_or_404(
            Invite.objects.select_for_update(),
            token_hash=token_hash,
            email__iexact=request.user.email,
            accepted_at__isnull=True,
            expires_at__gt=timezone.now(),
        )
        Membership.objects.update_or_create(circle=invite.circle, user=request.user, defaults={"active": True})
        invite.accepted_at = timezone.now()
        invite.save(update_fields=["accepted_at"])
        return Response(CircleSerializer(invite.circle).data)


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
