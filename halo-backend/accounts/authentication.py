import json
from functools import lru_cache
from urllib.error import URLError
from urllib.request import Request, urlopen

import jwt
from django.conf import settings
from django.db import IntegrityError, transaction
from drf_spectacular.extensions import OpenApiAuthenticationExtension
from rest_framework import authentication, exceptions

from config.sentry import set_sentry_user

from .models import User


@lru_cache(maxsize=1)
def jwks_client(issuer):
    return jwt.PyJWKClient(f"{issuer}/.well-known/jwks.json", timeout=5)


class CognitoAuthentication(authentication.BaseAuthentication):
    def authenticate(self, request):
        header = authentication.get_authorization_header(request).split()
        if not header or header[0].lower() != b"bearer":
            return None
        if len(header) != 2 or not settings.COGNITO_ISSUER:
            raise exceptions.AuthenticationFailed("Cognito sign-in is unavailable or the token is invalid.")

        try:
            token = header[1].decode("ascii")
            signing_key = jwks_client(settings.COGNITO_ISSUER).get_signing_key_from_jwt(token)
            claims = jwt.decode(
                token,
                signing_key.key,
                algorithms=["RS256"],
                issuer=settings.COGNITO_ISSUER,
                options={"require": ["exp", "iss", "sub"], "verify_aud": False},
            )
            if claims.get("token_use") != "access" or claims.get("client_id") != settings.COGNITO_CLIENT_ID:
                raise ValueError("Unexpected token type or app client")
        except (jwt.PyJWTError, UnicodeError, ValueError) as error:
            raise exceptions.AuthenticationFailed("Invalid access token.") from error

        user = User.objects.filter(cognito_subject=claims["sub"]).first()
        if user is None:
            user = self.create_user(claims["sub"], token)
        if not user.is_active:
            raise exceptions.AuthenticationFailed("Account is inactive.")
        set_sentry_user(user)
        return user, claims

    @staticmethod
    def create_user(subject, token):
        request = Request(f"{settings.COGNITO_DOMAIN}/oauth2/userInfo", headers={"Authorization": f"Bearer {token}"})
        try:
            with urlopen(request, timeout=5) as response:
                profile = json.load(response)
        except (URLError, TimeoutError, ValueError) as error:
            raise exceptions.AuthenticationFailed("Could not load your Cognito profile.") from error

        email = profile.get("email", "")
        verified = profile.get("email_verified") in (True, "true")
        if profile.get("sub") != subject or not email or not verified:
            raise exceptions.AuthenticationFailed("A verified email is required.")
        try:
            with transaction.atomic():
                user, _ = User.objects.get_or_create(
                    cognito_subject=subject, defaults={"username": f"cognito-{subject}", "email": email.lower(), "password": "!"}
                )
        except IntegrityError as error:
            raise exceptions.AuthenticationFailed("This email is already associated with another account.") from error
        return user

    def authenticate_header(self, request):
        return "Bearer"


class SentryTokenAuthentication(authentication.TokenAuthentication):
    def authenticate(self, request):
        result = super().authenticate(request)
        if result is not None:
            set_sentry_user(result[0])
        return result


class CognitoAuthenticationSchema(OpenApiAuthenticationExtension):
    target_class = CognitoAuthentication
    name = "cognito"

    def get_security_definition(self, auto_schema):
        return {"type": "http", "scheme": "bearer", "bearerFormat": "JWT"}
