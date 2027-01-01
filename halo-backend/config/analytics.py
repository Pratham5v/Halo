"""Lightweight, non-blocking PostHog event helper.

Strictly for non-PII product events (counts, booleans, coarse enums).
Never pass GPS coordinates, addresses, names, emails, phone numbers,
medical fields, PINs, tokens, or message bodies.
"""
from __future__ import annotations

import json
import threading
import urllib.request
from datetime import datetime, timezone

from django.conf import settings
from django.db import transaction


def _post(url: str, payload: bytes) -> None:
    try:
        req = urllib.request.Request(
            url,
            data=payload,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=3):
            pass
    except Exception:
        # Analytics must never affect API requests or safety flows.
        pass


def capture(
    event: str,
    user_id: int | str | None,
    properties: dict[str, str | int | float | bool | None] | None = None,
    *,
    after_commit: bool = False,
) -> None:
    api_key = getattr(settings, "POSTHOG_API_KEY", "")
    if not api_key or user_id is None:
        return
    host = getattr(settings, "POSTHOG_HOST", "https://us.i.posthog.com").rstrip("/")
    url = f"{host}/capture/"
    props: dict[str, str | int | float | bool | None] = {
        "source": "backend",
        **(properties or {}),
    }
    body = json.dumps(
        {
            "api_key": api_key,
            "event": event,
            "distinct_id": f"user_{user_id}",
            "properties": props,
            "timestamp": datetime.now(timezone.utc).isoformat(),
        }
    ).encode("utf-8")

    def _dispatch() -> None:
        threading.Thread(target=_post, args=(url, body), daemon=True).start()

    if after_commit:
        transaction.on_commit(_dispatch)
    else:
        _dispatch()
