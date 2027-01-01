import os
import re
from typing import Any

SENSITIVE_KEY_RE = re.compile(
    r"(^|_)(lat|lon|lng|latitude|longitude|coord|coords|coordinates|accuracy|altitude|heading|speed|"
    r"location|live_point|sender_destination|origin_place|destination_place|stay_place|phone|"
    r"phone_number|sender_phone|mobile|tel|email|mail|first_name|last_name|full_name|username|"
    r"display_name|name|authorization|cookie|set-cookie|token|access_token|refresh_token|id_token|"
    r"push_token|pin|duress|password|secret|vehicle_plate|plate|address|transcript|body|note|notes|"
    r"emergency_note|emergencynote|allergies|conditions|medication|medical_id|medicalid|share_link|"
    r"short_code|invite_code|query|q)(_|$)",
    re.IGNORECASE,
)

EMAIL_RE = re.compile(r"[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}", re.IGNORECASE)
PHONE_RE = re.compile(r"(?:\+?\d[\d\s().-]{7,}\d)")
COORD_PAIR_RE = re.compile(r"(-?\d{1,3}\.\d{3,})\s*,\s*(-?\d{1,3}\.\d{3,})")
BEARER_RE = re.compile(r"(Bearer|Token)\s+[A-Za-z0-9._~+/=-]+", re.IGNORECASE)
SHARE_PATH_RE = re.compile(r"(/(?:t|share)/)[A-Za-z0-9_-]+")

_sentry_active = False


def _redact_phone(match: re.Match[str]) -> str:
    digits = re.sub(r"\D", "", match.group(0))
    return "[phone]" if 9 <= len(digits) <= 15 else match.group(0)


def scrub_string(value: str) -> str:
    value = SHARE_PATH_RE.sub(r"\1[redacted]", value)
    value = BEARER_RE.sub(r"\1 [redacted]", value)
    value = EMAIL_RE.sub("[email]", value)
    value = COORD_PAIR_RE.sub("[coords]", value)
    return PHONE_RE.sub(_redact_phone, value)


def scrub_url(url: str) -> str:
    without_query = url.split("?", 1)[0].split("#", 1)[0]
    return scrub_string(without_query)


def scrub_value(value: Any, depth: int = 0) -> Any:
    if depth > 5 or value is None:
        return value
    if isinstance(value, str):
        return scrub_string(value)
    if isinstance(value, list):
        return [scrub_value(item, depth + 1) for item in value[:30]]
    if isinstance(value, tuple):
        return [scrub_value(item, depth + 1) for item in value[:30]]
    if isinstance(value, dict):
        out: dict[str, Any] = {}
        for key, entry in value.items():
            key_str = str(key)
            if SENSITIVE_KEY_RE.search(key_str):
                out[key] = "[redacted]"
            elif key_str.lower() == "url" and isinstance(entry, str):
                out[key] = scrub_url(entry)
            else:
                out[key] = scrub_value(entry, depth + 1)
        return out
    return value


def scrub_breadcrumb(crumb: dict[str, Any], _hint: dict[str, Any] | None = None) -> dict[str, Any]:
    next_crumb = dict(crumb)
    if isinstance(next_crumb.get("message"), str):
        next_crumb["message"] = scrub_string(next_crumb["message"])
    data = next_crumb.get("data")
    if isinstance(data, dict):
        scrubbed = scrub_value(data)
        for url_key in ("url", "from", "to"):
            if isinstance(scrubbed.get(url_key), str):
                scrubbed[url_key] = scrub_url(scrubbed[url_key])
        scrubbed.pop("query", None)
        scrubbed.pop("body", None)
        next_crumb["data"] = scrubbed
    return next_crumb


def scrub_event(event: dict[str, Any], _hint: dict[str, Any] | None = None) -> dict[str, Any]:
    user = event.get("user")
    if isinstance(user, dict):
        event["user"] = {"id": str(user["id"])} if user.get("id") else None

    request = event.get("request")
    if isinstance(request, dict):
        if isinstance(request.get("url"), str):
            request["url"] = scrub_url(request["url"])
        request.pop("query_string", None)
        request.pop("data", None)
        request.pop("cookies", None)
        if isinstance(request.get("headers"), dict):
            request["headers"] = scrub_value(request["headers"])

    if isinstance(event.get("message"), str):
        event["message"] = scrub_string(event["message"])

    exception = event.get("exception")
    if isinstance(exception, dict) and isinstance(exception.get("values"), list):
        for ex in exception["values"]:
            if isinstance(ex, dict) and isinstance(ex.get("value"), str):
                ex["value"] = scrub_string(ex["value"])

    if isinstance(event.get("extra"), dict):
        event["extra"] = scrub_value(event["extra"])

    if isinstance(event.get("contexts"), dict):
        event["contexts"] = scrub_value(event["contexts"])

    breadcrumbs = event.get("breadcrumbs")
    if isinstance(breadcrumbs, dict) and isinstance(breadcrumbs.get("values"), list):
        breadcrumbs["values"] = [
            scrub_breadcrumb(crumb) if isinstance(crumb, dict) else crumb
            for crumb in breadcrumbs["values"]
        ]
    elif isinstance(breadcrumbs, list):
        event["breadcrumbs"] = [
            scrub_breadcrumb(crumb) if isinstance(crumb, dict) else crumb
            for crumb in breadcrumbs
        ]

    spans = event.get("spans")
    if isinstance(spans, list):
        cleaned_spans = []
        for span in spans:
            if not isinstance(span, dict):
                cleaned_spans.append(span)
                continue
            next_span = dict(span)
            if isinstance(next_span.get("description"), str):
                next_span["description"] = scrub_url(next_span["description"])
            if isinstance(next_span.get("data"), dict):
                next_span["data"] = scrub_value(next_span["data"])
            cleaned_spans.append(next_span)
        event["spans"] = cleaned_spans

    return event


def _default_traces_rate() -> float:
    raw = os.getenv("SENTRY_TRACES_SAMPLE_RATE", "0.2").strip()
    try:
        rate = float(raw)
    except ValueError:
        rate = 0.2
    return max(0.0, min(1.0, rate))


def traces_sampler(sampling_context: dict[str, Any]) -> float:
    wsgi_environ = sampling_context.get("wsgi_environ") or {}
    path = wsgi_environ.get("PATH_INFO") or ""
    if not path:
        tx_ctx = sampling_context.get("transaction_context") or {}
        path = str(tx_ctx.get("name") or "")

    if path.startswith("/health"):
        return 0.0
    if path.startswith("/api/v1/sos-incidents"):
        return 1.0

    parent_sampled = sampling_context.get("parent_sampled")
    if parent_sampled is not None:
        return 1.0 if parent_sampled else 0.0

    return _default_traces_rate()


def init_sentry(debug: bool) -> str:
    global _sentry_active
    dsn = os.getenv("HALO_SENTRY_DSN", os.getenv("SENTRY_DSN", "")).strip()
    if not dsn:
        _sentry_active = False
        return ""

    import sentry_sdk
    from sentry_sdk.integrations.django import DjangoIntegration

    release = (
        os.getenv("HALO_SENTRY_RELEASE", "").strip()
        or os.getenv("RAILWAY_GIT_COMMIT_SHA", "").strip()
        or None
    )
    environment = os.getenv("SENTRY_ENVIRONMENT", "development" if debug else "production").strip()

    sentry_sdk.init(
        dsn=dsn,
        integrations=[DjangoIntegration()],
        traces_sampler=traces_sampler,
        send_default_pii=False,
        environment=environment,
        release=release,
        before_send=scrub_event,
        before_send_transaction=scrub_event,
        before_breadcrumb=scrub_breadcrumb,
    )
    _sentry_active = True
    return dsn


def set_sentry_user(user: Any) -> None:
    if not _sentry_active:
        return
    user_id = getattr(user, "id", None)
    if user_id is None:
        return
    import sentry_sdk

    sentry_sdk.set_user({"id": f"user_{user_id}"})
