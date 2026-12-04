from django.db import IntegrityError, transaction
from rest_framework import generics, serializers, status
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView
from drf_spectacular.utils import extend_schema

from .models import DeviceInstallation, User


class MeSerializer(serializers.ModelSerializer):
    phone_number = serializers.RegexField(r"^\+[1-9][0-9]{7,14}$", allow_blank=True, required=False)

    class Meta:
        model = User
        fields = ["id", "email", "first_name", "phone_number"]
        read_only_fields = ["id", "email"]


class MeView(generics.RetrieveUpdateAPIView):
    serializer_class = MeSerializer
    http_method_names = ["get", "patch", "head", "options"]

    def get_object(self):
        return self.request.user


class DeviceSerializer(serializers.ModelSerializer):
    push_token = serializers.RegexField(r"^(ExpoPushToken|ExponentPushToken)\[[A-Za-z0-9_-]+\]$", max_length=255)
    notification_sound_version = serializers.IntegerField(min_value=0, max_value=1, default=0)

    class Meta:
        model = DeviceInstallation
        fields = ["id", "push_token", "notification_sound_version"]
        read_only_fields = ["id"]


class DeviceView(APIView):
    @extend_schema(request=DeviceSerializer, responses=DeviceSerializer)
    def put(self, request, installation_id):
        data = DeviceSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        try:
            with transaction.atomic():
                device, _ = DeviceInstallation.objects.update_or_create(
                    id=installation_id, user=request.user, defaults=data.validated_data
                )
        except IntegrityError as error:
            raise ValidationError("This installation or push token is already registered.") from error
        return Response(DeviceSerializer(device).data)

    @extend_schema(request=None, responses={204: None})
    def delete(self, request, installation_id):
        DeviceInstallation.objects.filter(id=installation_id, user=request.user).delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
