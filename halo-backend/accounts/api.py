import uuid

from django.conf import settings
from django.db import IntegrityError, transaction
from django.http import Http404
from rest_framework.authtoken.models import Token
from rest_framework.permissions import AllowAny
from rest_framework.throttling import AnonRateThrottle
from rest_framework import generics, serializers, status
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView
from drf_spectacular.utils import extend_schema

from .models import DeviceInstallation, User


ALLOWED_AVATARS = frozenset({
    "", "initial",
    "maya", "riya", "dev", "kabir", "neha", "meera",
    "aarav", "ishaan", "ananya", "vikram", "prathmesh",
})


class MeSerializer(serializers.ModelSerializer):
    phone_number = serializers.RegexField(r"^\+[1-9][0-9]{7,14}$", allow_blank=True, required=False)
    email = serializers.EmailField(required=False)
    avatar = serializers.CharField(max_length=24, allow_blank=True, required=False)

    class Meta:
        model = User
        fields = ["id", "email", "first_name", "last_name", "phone_number", "avatar"]
        read_only_fields = ["id"]

    def validate_avatar(self, value):
        cleaned = (value or "").strip().lower()
        if cleaned not in ALLOWED_AVATARS:
            raise ValidationError("Choose a valid Halo avatar.")
        return cleaned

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


class BetaEmailRegisterInput(serializers.Serializer):
    email = serializers.EmailField(max_length=254)
    password = serializers.CharField(min_length=8, max_length=128, write_only=True)
    first_name = serializers.CharField(max_length=60, allow_blank=True, required=False, default="")

    def validate_password(self, value):
        missing = []
        if not any(ch.isupper() for ch in value):
            missing.append("an uppercase letter")
        if not any(ch.islower() for ch in value):
            missing.append("a lowercase letter")
        if not any(ch.isdigit() for ch in value):
            missing.append("a number")
        if missing:
            raise ValidationError(f"Password needs {', '.join(missing)}.")
        return value


class BetaEmailLoginInput(serializers.Serializer):
    email = serializers.EmailField(max_length=254)
    password = serializers.CharField(min_length=1, max_length=128, write_only=True)


class BetaEmailAuthOutput(serializers.Serializer):
    token = serializers.CharField()
    is_new = serializers.BooleanField()
    email = serializers.EmailField()


class BetaRegisterThrottle(AnonRateThrottle):
    scope = "beta-register"
    rate = "3/min"


class BetaLoginThrottle(AnonRateThrottle):
    scope = "beta-login"
    rate = "5/min"


class BetaEmailRegisterView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [BetaRegisterThrottle]

    @extend_schema(request=BetaEmailRegisterInput, responses=BetaEmailAuthOutput)
    @transaction.atomic
    def post(self, request):
        if not settings.BETA_EMAIL_AUTH:
            raise Http404()
        payload = BetaEmailRegisterInput(data=request.data)
        payload.is_valid(raise_exception=True)
        email = payload.validated_data["email"].strip().lower()
        password = payload.validated_data["password"]
        first_name = (payload.validated_data.get("first_name") or "").strip()
        if User.objects.filter(email__iexact=email).exists():
            raise ValidationError("An account with this email already exists. Try signing in instead.")
        user = User(
            username=f"beta-{uuid.uuid4().hex[:16]}",
            email=email,
            first_name=first_name,
        )
        user.set_password(password)
        user.save()
        token, _ = Token.objects.get_or_create(user=user)
        return Response(
            BetaEmailAuthOutput({"token": token.key, "is_new": True, "email": email}).data,
            status=status.HTTP_201_CREATED,
        )


class BetaEmailLoginView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [BetaLoginThrottle]

    @extend_schema(request=BetaEmailLoginInput, responses=BetaEmailAuthOutput)
    def post(self, request):
        if not settings.BETA_EMAIL_AUTH:
            raise Http404()
        payload = BetaEmailLoginInput(data=request.data)
        payload.is_valid(raise_exception=True)
        email = payload.validated_data["email"].strip().lower()
        password = payload.validated_data["password"]
        user = User.objects.filter(email__iexact=email).order_by("id").first()
        if not user or not user.check_password(password):
            raise ValidationError("Email or password didn’t match.")
        token, _ = Token.objects.get_or_create(user=user)
        has_circles = user.owned_circles.exists() or user.membership_set.filter(active=True).exists()
        is_new = not user.first_name and not has_circles
        return Response(BetaEmailAuthOutput({"token": token.key, "is_new": is_new, "email": user.email}).data)


class LogoutView(APIView):
    @extend_schema(request=None, responses={204: None})
    def post(self, request):
        if isinstance(request.auth, Token):
            Token.objects.filter(pk=request.auth.pk, user=request.user).delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
