from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from rest_framework.authtoken.models import Token

from accounts.models import User
from circles.models import Circle, Membership
from journeys.models import SavedTrip
from sos.models import EmergencyContact


class Command(BaseCommand):
    help = "Seed Maya, Riya, Dev and a saved commute for local development."

    @transaction.atomic
    def handle(self, *args, **options):
        if not settings.DEMO_AUTH:
            raise CommandError("This command requires local demo authentication.")
        users = {}
        for name in ("Maya", "Riya", "Dev"):
            user, _ = User.objects.get_or_create(
                username=f"demo-{name.lower()}",
                defaults={"first_name": name, "email": f"{name.lower()}@example.test", "password": "!"},
            )
            users[name] = user
        circle, _ = Circle.objects.get_or_create(owner=users["Maya"], name="Flatmates")
        for user in users.values():
            Membership.objects.get_or_create(circle=circle, user=user)
        for name, number in (("Riya", "+12025550101"), ("Dev", "+12025550102")):
            contacts = users["Maya"].emergency_contacts
            if not contacts.filter(halo_user=users[name]).exists() and not contacts.filter(phone_number=number).exists():
                contacts.create(name=name, phone_number=number, halo_user=users[name])
        trip, _ = SavedTrip.objects.get_or_create(
            owner=users["Maya"], name="Work to Home",
            defaults={"origin_label": "Work", "destination_label": "Home", "estimated_minutes": 22},
        )
        self.stdout.write(f"Circle: {circle.id}\nSaved trip: {trip.id}")
        for name, user in users.items():
            token, _ = Token.objects.get_or_create(user=user)
            self.stdout.write(f"{name} (user {user.id}): {token.key}")
