from django.conf import settings
from django.db import IntegrityError, transaction
from django.http import Http404
from rest_framework.authtoken.models import Token
from rest_framework.permissions import AllowAny
from rest_framework import generics, serializers, status
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView
from drf_spectacular.utils import extend_schema

from .models import DeviceInstallation, User


class MeSerializer(serializers.ModelSerializer):
    phone_number = serializers.RegexField(r"^\+[1-9][0-9]{7,14}$", allow_blank=True, required=False)
    email = serializers.EmailField(required=False)

    class Meta:
        model = User
        fields = ["id", "email", "first_name", "last_name", "phone_number"]
        read_only_fields = ["id"]

    def validate_email(self, value):
        cleaned = value.strip().lower()
        user = self.instance
        if user and user.cognito_subject and cleaned != (user.email or "").lower():
            raise ValidationError("Email is managed by your sign-in account.")
        if user and User.objects.exclude(pk=user.pk).filter(email__iexact=cleaned).exists():
            raise ValidationError("This email address is already in use.")
        return cleaned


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


class DemoPhoneSignInInput(serializers.Serializer):
    phone_number = serializers.RegexField(r"^\+[1-9][0-9]{7,14}$")
    code = serializers.CharField(max_length=12)


class DemoPhoneSignInOutput(serializers.Serializer):
    token = serializers.CharField()
    is_new = serializers.BooleanField()


class DemoPhoneSignInView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    @extend_schema(request=DemoPhoneSignInInput, responses=DemoPhoneSignInOutput)
    @transaction.atomic
    def post(self, request):
        if not settings.DEMO_AUTH:
            raise Http404()
        payload = DemoPhoneSignInInput(data=request.data)
        payload.is_valid(raise_exception=True)
        if payload.validated_data["code"] != "123456":
            raise ValidationError("Enter 123456 for the local demo.")
        phone = payload.validated_data["phone_number"]
        digits = phone.lstrip("+")
        user, created = User.objects.get_or_create(
            username=f"demo-phone-{digits}",
            defaults={
                "email": f"{digits}@demo.halo.local",
                "phone_number": phone,
                "password": "!",
            },
        )
        if not created and user.phone_number != phone:
            user.phone_number = phone
            user.save(update_fields=["phone_number"])
        token, _ = Token.objects.get_or_create(user=user)
        has_circles = user.owned_circles.exists() or user.membership_set.filter(active=True).exists()
        is_new = created or (not user.first_name and not has_circles)
        return Response(DemoPhoneSignInOutput({"token": token.key, "is_new": is_new}).data)


class DemoPhoneResetView(APIView):
    @extend_schema(request=None, responses={204: None})
    @transaction.atomic
    def post(self, request):
        if not settings.DEMO_AUTH:
            raise Http404()
        if request.user.username == "demo-phone-918080808080":
            request.user.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
