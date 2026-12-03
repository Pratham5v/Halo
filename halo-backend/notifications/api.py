from rest_framework import generics, serializers

from journeys.services import visible_journeys

from .models import InboxItem


class InboxSerializer(serializers.ModelSerializer):
    event_id = serializers.IntegerField()
    journey_id = serializers.UUIDField(source="event.journey_id")
    kind = serializers.CharField(source="event.kind")

    class Meta:
        model = InboxItem
        fields = ["id", "event_id", "journey_id", "kind", "created_at"]


class InboxView(generics.ListAPIView):
    serializer_class = InboxSerializer

    def get_queryset(self):
        return (
            InboxItem.objects.filter(user=self.request.user, event__journey__in=visible_journeys(self.request.user))
            .select_related("event").order_by("-created_at", "-id")[:50]
        )
