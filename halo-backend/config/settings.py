import os
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit

from corsheaders.defaults import default_headers
from django.core.exceptions import ImproperlyConfigured
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")

DEBUG = os.getenv("HALO_DEBUG") == "1"
DEMO_AUTH = os.getenv("HALO_DEMO_AUTH") == "1"
BETA_EMAIL_AUTH = os.getenv("HALO_BETA_EMAIL_AUTH") == "1"
PLACE_SEARCH_URL = os.getenv("HALO_PLACE_SEARCH_URL", "https://photon.komoot.io/api/" if DEBUG else "").strip()
SECRET_KEY = os.getenv("HALO_SECRET_KEY") or ("django-insecure-local-halo-development" if DEBUG else "")
if not SECRET_KEY or (DEMO_AUTH and not DEBUG):
    raise ImproperlyConfigured("Set HALO_SECRET_KEY outside development. Demo auth requires HALO_DEBUG=1.")

ALLOWED_HOSTS = os.getenv("HALO_ALLOWED_HOSTS", "localhost,127.0.0.1,10.0.2.2" if DEBUG else "").split(",")
if not DEBUG:
    SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
    SECURE_HSTS_SECONDS = 31536000
    SECURE_HSTS_INCLUDE_SUBDOMAINS = True
    SESSION_COOKIE_SECURE = True
    CSRF_COOKIE_SECURE = True
ROOT_URLCONF = "config.urls"
WSGI_APPLICATION = "config.wsgi.application"
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"
AUTH_USER_MODEL = "accounts.User"
USE_TZ = True
TIME_ZONE = "UTC"

INSTALLED_APPS = [
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "corsheaders",
    "rest_framework",
    "rest_framework.authtoken",
    "drf_spectacular",
    "accounts",
    "circles",
    "journeys",
    "followups",
    "notifications",
    "sos",
]
MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "corsheaders.middleware.CorsMiddleware",
    "django.middleware.common.CommonMiddleware",
]
CORS_ALLOWED_ORIGINS = [
    origin.strip()
    for origin in os.getenv(
        "HALO_CORS_ALLOWED_ORIGINS", "http://localhost:8081,http://127.0.0.1:8081" if DEBUG else ""
    ).split(",")
    if origin.strip()
]
CORS_ALLOW_HEADERS = (*default_headers, "idempotency-key", "sentry-trace", "baggage")
CORS_URLS_REGEX = r"^/api/v1/"

def database_config():
    # Railway provides a connection URL. Keep PG* variables for local WSL use.
    url = os.getenv("DATABASE_URL", "").strip()
    if url:
        parsed = urlsplit(url)
        if parsed.scheme not in ("postgres", "postgresql") or not parsed.hostname or not parsed.path.strip("/"):
            raise ImproperlyConfigured("DATABASE_URL must be a PostgreSQL connection URL.")
        query = parse_qs(parsed.query)
        return {
            "ENGINE": "django.db.backends.postgresql",
            "NAME": unquote(parsed.path.lstrip("/")),
            "USER": unquote(parsed.username or ""),
            "PASSWORD": unquote(parsed.password or ""),
            "HOST": parsed.hostname,
            "PORT": str(parsed.port or 5432),
            "OPTIONS": {"sslmode": query.get("sslmode", [os.getenv("PGSSLMODE", "prefer")])[0]},
        }
    return {
        "ENGINE": "django.db.backends.postgresql",
        "NAME": os.getenv("PGDATABASE", "halo"),
        "USER": os.getenv("PGUSER", "halo"),
        "PASSWORD": os.getenv("PGPASSWORD", ""),
        "HOST": os.getenv("PGHOST", ""),
        "PORT": os.getenv("PGPORT", "5432"),
        "OPTIONS": {"sslmode": os.getenv("PGSSLMODE", "prefer")},
    }


DATABASES = {"default": database_config()}

COGNITO_ISSUER = os.getenv("HALO_COGNITO_ISSUER", "").rstrip("/")
COGNITO_CLIENT_ID = os.getenv("HALO_COGNITO_CLIENT_ID", "")
COGNITO_DOMAIN = os.getenv("HALO_COGNITO_DOMAIN", "").rstrip("/")
if not DEBUG and not all((COGNITO_ISSUER, COGNITO_CLIENT_ID, COGNITO_DOMAIN)):
    raise ImproperlyConfigured("Configure the Cognito issuer, client ID and domain.")

PUSH_ACCESS_TOKEN = os.getenv("HALO_PUSH_ACCESS_TOKEN", "")

# Optional server-side PostHog events (disabled unless POSTHOG_API_KEY is set).
POSTHOG_API_KEY = os.getenv("POSTHOG_API_KEY", "").strip()
POSTHOG_HOST = os.getenv("POSTHOG_HOST", "https://us.i.posthog.com").strip().rstrip("/")

# Public app download config for /get/ (permanent GitHub Release APK or Google Play URL).
HALO_ANDROID_APK_URL = os.getenv(
    "HALO_ANDROID_APK_URL",
    "https://github.com/Pratham5v/halo-releases/releases/latest/download/halo.apk",
).strip()
HALO_APP_VERSION = os.getenv("HALO_APP_VERSION", "1.2.0").strip()

# Optional local voice-note STT microservice (disabled unless explicitly configured).
STT_ENABLED = os.getenv("HALO_STT_ENABLED") == "1"
STT_SERVICE_URL = os.getenv("HALO_STT_SERVICE_URL", "").strip().rstrip("/")
STT_SERVICE_API_KEY = os.getenv("HALO_STT_SERVICE_API_KEY", "").strip()
STT_SERVICE_TIMEOUT_SECS = float(os.getenv("HALO_STT_SERVICE_TIMEOUT_SECS", "45"))

from config.sentry import init_sentry

SENTRY_DSN = init_sentry(DEBUG)
REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": [
        "accounts.authentication.CognitoAuthentication",
        *(["accounts.authentication.SentryTokenAuthentication"] if (DEMO_AUTH or BETA_EMAIL_AUTH) else []),
    ],
    "DEFAULT_PERMISSION_CLASSES": ["rest_framework.permissions.IsAuthenticated"],
    "DEFAULT_RENDERER_CLASSES": ["rest_framework.renderers.JSONRenderer"],
    "DEFAULT_SCHEMA_CLASS": "drf_spectacular.openapi.AutoSchema",
    **({"NUM_PROXIES": int(os.getenv("HALO_NUM_PROXIES", "1"))} if not DEBUG else {}),
}
SPECTACULAR_SETTINGS = {
    "TITLE": "Halo API",
    "VERSION": "1.0.0",
    "SERVE_INCLUDE_SCHEMA": False,
    "ENUM_NAME_OVERRIDES": {
        "JourneyStatus": "journeys.models.Journey.Status",
        "TravelModeEnum": "journeys.models.TravelMode",
        "FollowUpStatus": "followups.models.FollowUp.Status",
    },
}
SECURE_CONTENT_TYPE_NOSNIFF = True
