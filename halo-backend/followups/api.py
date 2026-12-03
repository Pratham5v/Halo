from django.shortcuts import get_object_or_404
from django.utils import timezone
from drf_spectacular.utils import extend_schema
from rest_framework import serializers
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from journeys.api import ACTION_KEY, FollowUpSerializer
from journeys.models import Journey, JourneyEvent
from journeys.services import Conflict, idempotent, recipient_ids, record_event, visible_journeys

from .models import ContactAttempt, FollowUp


def overdue_for_recipient(user, journey_id):
    journey = get_object_or_404(visible_journeys(user).exclude(sender=user).select_for_update(), id=journey_id)
    if journey.status != Journey.Status.OVERDUE:
        raise Conflict("Follow-up is available while a journey is overdue.")
    return journey


class ContactAttemptSerializer(serializers.ModelSerializer):
    class Meta:
        model = ContactAttempt
        fields = ["id", "recorded_at"]


class ContactAttemptView(APIView):
    @extend_schema(request=None, responses={201: ContactAttemptSerializer}, parameters=[ACTION_KEY])
    @idempotent
    def post(self, request, journey_id):
        journey = overdue_for_recipient(request.user, journey_id)
        attempt = ContactAttempt.objects.create(journey=journey, reported_by=request.user)
        record_event(journey, JourneyEvent.Kind.CONTACT_ATTEMPT, request.user, audience=[])
        return Response(ContactAttemptSerializer(attempt).data, status=201)


class FollowUpInput(serializers.Serializer):
    assignee_id = serializers.IntegerField(min_value=1)


class FollowUpRequestView(APIView):
    @extend_schema(request=FollowUpInput, responses={201: FollowUpSerializer}, parameters=[ACTION_KEY])
    @idempotent
    def post(self, request, journey_id):
        payload = FollowUpInput(data=request.data)
        payload.is_valid(raise_exception=True)
        journey = overdue_for_recipient(request.user, journey_id)
        assignee_id = payload.validated_data["assignee_id"]
        if assignee_id == request.user.id or assignee_id not in recipient_ids(journey):
            raise ValidationError({"assignee_id": "Choose another recipient on this journey."})
        if not journey.contact_attempts.filter(reported_by=request.user).exists():
            raise Conflict("Record that you could not reach the sender first.")
        if journey.follow_ups.exclude(status=FollowUp.Status.RESOLVED).exists():
            raise Conflict("This journey already has a follow-up.")
        follow_up = FollowUp.objects.create(journey=journey, requested_by=request.user, assignee_id=assignee_id)
        record_event(journey, JourneyEvent.Kind.FOLLOW_UP_REQUESTED, request.user,
                     {"follow_up_id": str(follow_up.id)}, audience=[assignee_id])
        return Response(FollowUpSerializer(follow_up).data, status=201)


class FollowUpAcceptView(APIView):
    @extend_schema(request=None, responses=FollowUpSerializer, parameters=[ACTION_KEY])
    @idempotent
    def post(self, request, follow_up_id):
        follow_up = get_object_or_404(FollowUp, id=follow_up_id, assignee=request.user)
        journey = overdue_for_recipient(request.user, follow_up.journey_id)
        follow_up.refresh_from_db()
        if follow_up.status == FollowUp.Status.ACCEPTED:
            return Response(FollowUpSerializer(follow_up).data)
        if follow_up.status != FollowUp.Status.REQUESTED:
            raise Conflict("This follow-up is already resolved.")
        follow_up.status = FollowUp.Status.ACCEPTED
        follow_up.accepted_at = timezone.now()
        follow_up.save(update_fields=["status", "accepted_at"])
        record_event(journey, JourneyEvent.Kind.FOLLOW_UP_ACCEPTED, request.user,
                     {"follow_up_id": str(follow_up.id)}, audience=set(recipient_ids(journey)) - {request.user.id})
        return Response(FollowUpSerializer(follow_up).data)
