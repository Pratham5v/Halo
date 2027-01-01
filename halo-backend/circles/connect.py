import html
import re
import secrets

from django.db import IntegrityError, transaction
from django.db.models import Q
from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.decorators import method_decorator
from django.views.decorators.cache import never_cache
from rest_framework import permissions, serializers, status
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.response import Response
from rest_framework.throttling import UserRateThrottle
from rest_framework.views import APIView

from journeys.models import JourneyRecipient

from .api import CircleSerializer, generate_short_code
from .models import Circle, ConnectionRequest, Membership, UserConnectCode


def direct_circle_key(user_a_id: int, user_b_id: int) -> str:
    low, high = sorted((int(user_a_id), int(user_b_id)))
    return f"{low}:{high}"


def normalize_connect_input(raw: str) -> str:
    value = (raw or "").strip()
    if not value:
        return ""
    # Handle /c/<token>/ HTTPS links
    path_match = re.search(r"/c/([A-Za-z0-9_-]{12,})/?", value)
    if path_match:
        return path_match.group(1)
    # Handle halo://connect?code=<token>
    query_match = re.search(r"[?&]code=([^&\s]+)", value, re.I)
    if query_match:
        return query_match.group(1).strip()
    return value


def _issue_unique_credentials():
    for _ in range(8):
        short_code = generate_short_code()
        token = secrets.token_urlsafe(24)
        if not UserConnectCode.objects.filter(Q(short_code=short_code) | Q(token=token)).exists():
            return short_code, token
    raise RuntimeError("Could not generate unique connect credentials.")


def get_or_create_connect_code(user) -> UserConnectCode:
    existing = UserConnectCode.objects.filter(user=user).first()
    if existing:
        return existing
    for _ in range(5):
        short_code, token = _issue_unique_credentials()
        try:
            return UserConnectCode.objects.create(user=user, short_code=short_code, token=token)
        except IntegrityError:
            existing = UserConnectCode.objects.filter(user=user).first()
            if existing:
                return existing
    raise RuntimeError("Could not create connect code.")


def find_connect_code(raw_input: str) -> UserConnectCode | None:
    cleaned = normalize_connect_input(raw_input)
    if not cleaned:
        return None
    normalized_short = re.sub(r"[^A-Za-z0-9]", "", cleaned).upper()
    qs = UserConnectCode.objects.select_related("user")
    return qs.filter(Q(token=cleaned) | Q(short_code=normalized_short)).first()


def find_active_direct_circle(user_a_id: int, user_b_id: int) -> Circle | None:
    key = direct_circle_key(user_a_id, user_b_id)
    circle = Circle.objects.filter(kind=Circle.Kind.DIRECT, direct_key=key).first()
    if not circle:
        return None
    active_count = Membership.objects.filter(
        circle=circle, user_id__in=[user_a_id, user_b_id], active=True
    ).count()
    return circle if active_count == 2 else None


def ensure_direct_circle(user_a, user_b) -> Circle:
    key = direct_circle_key(user_a.id, user_b.id)
    circle, _ = Circle.objects.get_or_create(
        direct_key=key,
        defaults={
            "owner": user_a,
            "name": f"{user_a.first_name or 'Member'} & {user_b.first_name or 'Member'}"[:80],
            "kind": Circle.Kind.DIRECT,
        },
    )
    if circle.kind != Circle.Kind.DIRECT:
        circle.kind = Circle.Kind.DIRECT
        circle.save(update_fields=["kind"])
    for member_user in (user_a, user_b):
        membership, created = Membership.objects.get_or_create(
            circle=circle, user=member_user, defaults={"active": True}
        )
        if not created and not membership.active:
            membership.active = True
            membership.save(update_fields=["active"])
    # Restore revoked recipients on any open journeys between them only when re-created; leave past journeys untouched.
    return circle


def build_shared_context(viewer_id: int, other_id: int) -> str:
    if viewer_id == other_id:
        return ""
    shared_circle_qs = (
        Circle.objects.filter(
            kind=Circle.Kind.GROUP,
            memberships__user_id=viewer_id,
            memberships__active=True,
        )
        .filter(
            memberships__user_id=other_id,
            memberships__active=True,
        )
        .distinct()
    )
    shared_circles = list(shared_circle_qs.order_by("name").values_list("name", flat=True)[:3])
    if len(shared_circles) == 1:
        return f"You’re both in {shared_circles[0]}"
    if len(shared_circles) == 2:
        return f"Both in {shared_circles[0]} & {shared_circles[1]}"
    if len(shared_circles) > 2:
        total_circles = shared_circle_qs.count()
        return f"Both in {shared_circles[0]} + {total_circles - 1} more"

    viewer_peers = set(
        Membership.objects.filter(
            circle__kind=Circle.Kind.DIRECT,
            circle__memberships__user_id=viewer_id,
            circle__memberships__active=True,
            active=True,
        )
        .exclude(user_id__in=[viewer_id, other_id])
        .values_list("user_id", flat=True)
    )
    if not viewer_peers:
        return ""
    mutual_names = list(
        Membership.objects.filter(
            circle__kind=Circle.Kind.DIRECT,
            circle__memberships__user_id=other_id,
            circle__memberships__active=True,
            active=True,
            user_id__in=viewer_peers,
        )
        .exclude(user_id__in=[viewer_id, other_id])
        .values_list("user__first_name", flat=True)
        .distinct()
        .order_by("user__first_name")
    )
    mutual_names = [name.strip() for name in mutual_names if (name or "").strip()]
    if len(mutual_names) == 1:
        return f"Mutual connection with {mutual_names[0]}"
    if len(mutual_names) == 2:
        return f"Mutual connections with {mutual_names[0]} & {mutual_names[1]}"
    if len(mutual_names) > 2:
        return f"Mutual connections with {mutual_names[0]} + {len(mutual_names) - 1} more"
    return ""


def serialize_incoming_request(req: ConnectionRequest) -> dict:
    return {
        "id": str(req.id),
        "user_id": req.requester_id,
        "name": req.requester.first_name or "Halo user",
        "avatar": req.requester.avatar or "",
        "context_label": build_shared_context(req.target_id, req.requester_id),
        "created_at": req.created_at.isoformat(),
    }


def serialize_connect_profile(record: UserConnectCode, request) -> dict:
    incoming = (
        ConnectionRequest.objects.filter(target=record.user, status=ConnectionRequest.Status.PENDING)
        .select_related("requester")
        .order_by("-created_at")[:20]
    )
    link_url = request.build_absolute_uri(f"/c/{record.token}/")
    return {
        "short_code": record.short_code,
        "token": record.token,
        "link_url": link_url,
        "paused": record.paused,
        "updated_at": record.updated_at.isoformat(),
        "pending_requests": [serialize_incoming_request(req) for req in incoming],
    }


class ConnectActionThrottle(UserRateThrottle):
    rate = "40/minute"


class ConnectSettingsInput(serializers.Serializer):
    paused = serializers.BooleanField()


class ConnectCodeInput(serializers.Serializer):
    code = serializers.CharField(max_length=512, trim_whitespace=True)


@method_decorator(never_cache, name="dispatch")
class ConnectMeView(APIView):
    def get(self, request):
        record = get_or_create_connect_code(request.user)
        return Response(serialize_connect_profile(record, request))

    def patch(self, request):
        payload = ConnectSettingsInput(data=request.data)
        payload.is_valid(raise_exception=True)
        record = get_or_create_connect_code(request.user)
        record.paused = payload.validated_data["paused"]
        record.save(update_fields=["paused", "updated_at"])
        return Response(serialize_connect_profile(record, request))


class ConnectResetView(APIView):
    def post(self, request):
        record = get_or_create_connect_code(request.user)
        short_code, token = _issue_unique_credentials()
        record.short_code = short_code
        record.token = token
        record.paused = False
        record.save(update_fields=["short_code", "token", "paused", "updated_at"])
        return Response(serialize_connect_profile(record, request))


class ConnectPreviewView(APIView):
    throttle_classes = [ConnectActionThrottle]

    def post(self, request):
        payload = ConnectCodeInput(data=request.data)
        payload.is_valid(raise_exception=True)
        record = find_connect_code(payload.validated_data["code"])
        if not record or not record.user.is_active:
            raise NotFound("That QR code or connection code isn’t valid.")
        target = record.user
        if target.id == request.user.id:
            return Response({"is_self": True, "user_id": target.id, "name": target.first_name or "You", "avatar": target.avatar or ""})
        existing_circle = find_active_direct_circle(request.user.id, target.id)
        if record.paused and not existing_circle:
            raise NotFound("This person has paused new QR connection requests.")
        outgoing = ConnectionRequest.objects.filter(
            requester=request.user, target=target, status=ConnectionRequest.Status.PENDING
        ).first()
        incoming = ConnectionRequest.objects.filter(
            requester=target, target=request.user, status=ConnectionRequest.Status.PENDING
        ).first()
        pending_direction = "incoming" if incoming else "outgoing" if outgoing else None
        req_obj = incoming or outgoing
        return Response({
            "is_self": False,
            "user_id": target.id,
            "name": target.first_name or "Halo user",
            "avatar": target.avatar or "",
            "context_label": build_shared_context(request.user.id, target.id),
            "already_connected": existing_circle is not None,
            "circle_id": str(existing_circle.id) if existing_circle else None,
            "pending_direction": pending_direction,
            "request_id": str(req_obj.id) if req_obj else None,
        })


class ConnectRequestCreateView(APIView):
    throttle_classes = [ConnectActionThrottle]

    @transaction.atomic
    def post(self, request):
        payload = ConnectCodeInput(data=request.data)
        payload.is_valid(raise_exception=True)
        record = find_connect_code(payload.validated_data["code"])
        if not record or not record.user.is_active:
            raise NotFound("That QR code or connection code isn’t valid.")
        target = record.user
        if target.id == request.user.id:
            raise ValidationError("You can’t connect with yourself.")
        existing_circle = find_active_direct_circle(request.user.id, target.id)
        if existing_circle:
            return Response({"status": "connected", "circle": CircleSerializer(existing_circle).data})
        if record.paused:
            raise NotFound("This person has paused new QR connection requests.")
        # Auto-accept if the target already sent a pending request to the caller.
        reverse = ConnectionRequest.objects.select_for_update().filter(
            requester=target, target=request.user, status=ConnectionRequest.Status.PENDING
        ).first()
        if reverse:
            reverse.status = ConnectionRequest.Status.ACCEPTED
            reverse.responded_at = timezone.now()
            reverse.save(update_fields=["status", "responded_at"])
            circle = ensure_direct_circle(request.user, target)
            return Response({"status": "connected", "circle": CircleSerializer(circle).data})
        existing = ConnectionRequest.objects.select_for_update().filter(
            requester=request.user, target=target, status=ConnectionRequest.Status.PENDING
        ).first()
        if existing:
            return Response({"status": "pending", "request_id": str(existing.id), "target_name": target.first_name or "Halo user"})
        created = ConnectionRequest.objects.create(requester=request.user, target=target)
        return Response(
            {"status": "pending", "request_id": str(created.id), "target_name": target.first_name or "Halo user"},
            status=status.HTTP_201_CREATED,
        )


@method_decorator(never_cache, name="dispatch")
class ConnectRequestListView(APIView):
    def get(self, request):
        incoming = (
            ConnectionRequest.objects.filter(target=request.user, status=ConnectionRequest.Status.PENDING)
            .select_related("requester")
            .order_by("-created_at")[:30]
        )
        return Response([serialize_incoming_request(req) for req in incoming])


class ConnectRequestAcceptView(APIView):
    @transaction.atomic
    def post(self, request, request_id):
        req = get_object_or_404(
            ConnectionRequest.objects.select_for_update().select_related("requester", "target"),
            id=request_id,
            target=request.user,
            status=ConnectionRequest.Status.PENDING,
        )
        req.status = ConnectionRequest.Status.ACCEPTED
        req.responded_at = timezone.now()
        req.save(update_fields=["status", "responded_at"])
        circle = ensure_direct_circle(req.target, req.requester)
        return Response(CircleSerializer(circle).data)


class ConnectRequestDeclineView(APIView):
    @transaction.atomic
    def post(self, request, request_id):
        req = get_object_or_404(
            ConnectionRequest.objects.select_for_update(),
            id=request_id,
            target=request.user,
            status=ConnectionRequest.Status.PENDING,
        )
        req.status = ConnectionRequest.Status.DECLINED
        req.responded_at = timezone.now()
        req.save(update_fields=["status", "responded_at"])
        return Response(status=status.HTTP_204_NO_CONTENT)


def disconnect_direct_circle(circle: Circle):
    Membership.objects.filter(circle=circle).update(active=False, share_phone=False)
    JourneyRecipient.objects.filter(journey__circle=circle).update(revoked=True)


def public_connect_page(_request, token: str):
    record = UserConnectCode.objects.select_related("user").filter(token=token, paused=False).first()
    if not record or not record.user.is_active:
        body = (
            "<!doctype html><html><head><meta charset='utf-8'/>"
            "<meta name='viewport' content='width=device-width,initial-scale=1'/>"
            "<title>Halo Connect</title>"
            "<style>body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;background:#FFF9F7;color:#301333;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:24px;text-align:center}"
            ".card{max-width:360px;background:#FFFCFA;border:1px solid #E7DCE8;border-radius:22px;padding:28px 24px}</style></head>"
            "<body><div class='card'><h2>Link unavailable</h2><p style='color:#6E5F73'>This Halo connection link was reset or paused.</p></div></body></html>"
        )
        return HttpResponse(body, status=404)

    first = html.escape(record.user.first_name or "someone")
    short = html.escape(f"{record.short_code[:4]}-{record.short_code[4:]}" if len(record.short_code) == 8 else record.short_code)
    deep_link = f"halo://connect?code={html.escape(record.token, quote=True)}"
    body = (
        "<!doctype html><html><head><meta charset='utf-8'/>"
        "<meta name='viewport' content='width=device-width,initial-scale=1'/>"
        f"<title>Connect with {first} on Halo</title>"
        "<style>"
        "body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;background:#FFF9F7;color:#301333;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:24px}"
        ".card{width:100%;max-width:360px;background:#FFFCFA;border:1px solid #E7DCE8;border-radius:24px;padding:30px 24px;text-align:center;box-shadow:0 12px 32px rgba(48,19,51,0.08)}"
        ".brand{font-family:Georgia,serif;font-weight:800;font-size:28px;letter-spacing:-1px;margin-bottom:14px}"
        ".dot{color:#4720EA}"
        "h1{font-family:Georgia,serif;font-size:24px;margin:0 0 8px}"
        "p{color:#6E5F73;font-size:14px;line-height:1.5;margin:0 0 20px}"
        ".btn{display:block;background:#4720EA;color:#fff;text-decoration:none;font-weight:700;padding:14px 18px;border-radius:14px;margin-bottom:14px}"
        ".code{display:inline-block;background:#F1EAFC;color:#4720EA;font-weight:700;letter-spacing:2px;padding:8px 14px;border-radius:10px;font-size:15px}"
        "</style></head>"
        "<body><div class='card'>"
        "<div class='brand'>halo<span class='dot'>.</span></div>"
        f"<h1>Connect with {first}</h1>"
        "<p>Add them 1-to-1 on Halo. Live location stays off by default.</p>"
        f"<a class='btn' href='{deep_link}'>Open in Halo</a>"
        f"<div class='code'>{short}</div>"
        "</div></body></html>"
    )
    return HttpResponse(body)
