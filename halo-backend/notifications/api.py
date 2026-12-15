from rest_framework import generics, serializers

from journeys.services import visible_journeys

from .models import InboxItem


class InboxSerializer(serializers.ModelSerializer):
    event_id = serializers.IntegerField()
    journey_id = serializers.UUIDField(source="event.journey_id")
    kind = serializers.CharField(source="event.kind")
    sender_id = serializers.IntegerField(source="event.journey.sender_id", read_only=True)
    sender_name = serializers.CharField(source="event.journey.sender.first_name", read_only=True)
    circle_id = serializers.UUIDField(source="event.journey.circle_id", read_only=True)
    circle_name = serializers.CharField(source="event.journey.circle.name", read_only=True)
    journey_status = serializers.CharField(source="event.journey.status", read_only=True)
    actor_name = serializers.CharField(source="event.actor.first_name", read_only=True, allow_null=True)

    class Meta:
        model = InboxItem
        fields = [
            "id", "event_id", "journey_id", "kind", "created_at", "sender_id", "sender_name",
            "circle_id", "circle_name", "journey_status", "actor_name",
        ]


class InboxView(generics.ListAPIView):
    serializer_class = InboxSerializer

    def get_queryset(self):
        return (
            InboxItem.objects.filter(user=self.request.user, event__journey__in=visible_journeys(self.request.user))
            .select_related("event__actor", "event__journey__sender", "event__journey__circle")
            .order_by("-created_at", "-id")[:50]
        )
