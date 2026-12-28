"""Optional, flag-gated voice-note transcription client for Halo.

Calls the standalone local Walkie-Talkie STT microservice (POST /v1/transcribe)
using only Python's standard library. Strictly disabled unless BOTH
HALO_STT_ENABLED=1 and HALO_STT_SERVICE_URL are set.
"""

from __future__ import annotations

import base64
import json
import logging
import threading
import uuid
from urllib.request import Request, urlopen

from django.conf import settings
from django.db import close_old_connections

logger = logging.getLogger(__name__)

_MIME_EXTENSIONS = {
    "audio/m4a": ".m4a",
    "audio/mp4": ".m4a",
    "audio/x-m4a": ".m4a",
    "audio/aac": ".aac",
    "audio/wav": ".wav",
    "audio/x-wav": ".wav",
    "audio/mpeg": ".mp3",
    "audio/ogg": ".ogg",
    "audio/webm": ".webm",
}


def is_stt_enabled() -> bool:
    return bool(getattr(settings, "STT_ENABLED", False) and getattr(settings, "STT_SERVICE_URL", ""))


def _decode_data_url(data_url: str) -> tuple[bytes, str, str]:
    header, _, encoded = data_url.partition(",")
    if not encoded or ";base64" not in header.lower():
        raise ValueError("Unsupported voice note audio format")
    mime = header[5:].split(";", 1)[0].strip().lower() if header.startswith("data:") else "audio/m4a"
    ext = _MIME_EXTENSIONS.get(mime, ".m4a")
    return base64.b64decode(encoded), mime, f"voice-note{ext}"


def _build_multipart(audio_bytes: bytes, mime: str, filename: str, duration_ms: int | None) -> tuple[bytes, str]:
    boundary = f"----HaloSTT{uuid.uuid4().hex}"
    parts: list[bytes] = []

    if duration_ms is not None and duration_ms > 0:
        parts.append(
            (
                f"--{boundary}\r\n"
                f'Content-Disposition: form-data; name="duration_ms"\r\n\r\n'
                f"{int(duration_ms)}\r\n"
            ).encode("utf-8")
        )

    parts.append(
        (
            f"--{boundary}\r\n"
            f'Content-Disposition: form-data; name="file"; filename="{filename}"\r\n'
            f"Content-Type: {mime}\r\n\r\n"
        ).encode("utf-8")
        + audio_bytes
        + b"\r\n"
    )
    parts.append(f"--{boundary}--\r\n".encode("utf-8"))
    return b"".join(parts), f"multipart/form-data; boundary={boundary}"


def _run_transcription(message_id: int, data_url: str, duration_ms: int | None) -> None:
    from .models import CircleMessage

    close_old_connections()
    try:
        audio_bytes, mime, filename = _decode_data_url(data_url)
        body, content_type = _build_multipart(audio_bytes, mime, filename, duration_ms)
        url = f"{settings.STT_SERVICE_URL}/v1/transcribe"
        headers = {"Content-Type": content_type}
        if settings.STT_SERVICE_API_KEY:
            headers["X-API-Key"] = settings.STT_SERVICE_API_KEY

        req = Request(url, data=body, headers=headers, method="POST")
        with urlopen(req, timeout=settings.STT_SERVICE_TIMEOUT_SECS) as resp:
            payload = json.loads(resp.read().decode("utf-8"))

        is_no_speech = bool(payload.get("is_no_speech")) or payload.get("status") == "no_speech"
        transcript = (payload.get("transcript") or "").strip()
        next_status = "no_speech" if (is_no_speech and not transcript) else "completed"
        CircleMessage.objects.filter(pk=message_id).update(
            transcript=transcript,
            transcript_status=next_status,
        )
    except Exception:
        logger.warning("Halo voice-note STT failed for message %s", message_id, exc_info=True)
        CircleMessage.objects.filter(pk=message_id).update(transcript_status="failed")
    finally:
        close_old_connections()


def enqueue_voice_note_transcription(message_id: int, data_url: str, duration_ms: int | None = None) -> None:
    if not is_stt_enabled():
        return
    threading.Thread(
        target=_run_transcription,
        args=(message_id, data_url, duration_ms),
        daemon=True,
    ).start()
