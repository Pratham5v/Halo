from datetime import timedelta
from uuid import UUID

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone
from rest_framework.authtoken.models import Token

from accounts.models import User
from circles.models import Circle, Membership
from journeys.models import Journey, SavedTrip, ShiftMember, TravelTrip, WorkShift
from sos.models import EmergencyContact


class Command(BaseCommand):
    help = "Seed Prathmesh, Maya, Riya, Dev and a saved commute for local development."

    @transaction.atomic
    def handle(self, *args, **options):
        if not settings.DEMO_AUTH:
            raise CommandError("This command requires local demo authentication.")
        users = {}
        for name in ("Maya", "Riya", "Dev"):
            defaults = {"first_name": name, "email": f"{name.lower()}@example.test", "password": "!"}
            if name == "Maya":
                defaults["phone_number"] = "+917000107108"
            user, _ = User.objects.get_or_create(username=f"demo-{name.lower()}", defaults=defaults)
            if name == "Maya" and not user.phone_number:
                user.phone_number = "+917000107108"
                user.save(update_fields=["phone_number"])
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
            defaults={"origin_label": "Work", "destination_label": "Home", "estimated_minutes": 22, "default_circle": circle},
        )
        if trip.default_circle_id is None:
            trip.default_circle = circle
            trip.save(update_fields=["default_circle"])
        if not SavedTrip.objects.filter(owner=users["Maya"], is_pinned=True).exists():
            trip.is_pinned = True
            trip.save(update_fields=["is_pinned"])
        for name, origin, destination, minutes in (
            ("Gym", "Home", "Gym", 17),
            ("Mum’s", "Home", "Mum’s", 34),
        ):
            SavedTrip.objects.get_or_create(owner=users["Maya"], name=name, defaults={
                "origin_label": origin, "destination_label": destination,
                "estimated_minutes": minutes, "default_circle": circle, "default_mode": Journey.TravelMode.DRIVE,
            })
        jaipur_origin = {"label": "Gurugram", "latitude": 28.4595, "longitude": 77.0266}
        jaipur_city = {"label": "Jaipur", "latitude": 26.9124, "longitude": 75.7873}
        hotel_pearl = {"label": "Hotel Pearl Palace, Jaipur", "latitude": 26.9195, "longitude": 75.7922}
        hawa_mahal = {"label": "Hawa Mahal, Jaipur", "latitude": 26.9239, "longitude": 75.8267}
        for name, origin, destination, minutes, orig_place, dest_place, mode in (
            ("Gurugram to Jaipur", "Gurugram", "Jaipur", 275, jaipur_origin, jaipur_city, Journey.TravelMode.DRIVE),
            ("Hawa Mahal", "Hotel Pearl Palace", "Hawa Mahal", 18, hotel_pearl, hawa_mahal, Journey.TravelMode.CAB),
            ("Hotel Pearl Palace", "Hawa Mahal", "Hotel Pearl Palace", 14, hawa_mahal, hotel_pearl, Journey.TravelMode.CAB),
        ):
            SavedTrip.objects.get_or_create(owner=users["Maya"], name=name, defaults={
                "origin_label": origin,
                "destination_label": destination,
                "estimated_minutes": minutes,
                "origin_place": orig_place,
                "destination_place": dest_place,
                "default_circle": circle,
                "default_mode": mode,
                "quick_access": False,
            })
        if not TravelTrip.objects.filter(owner=users["Maya"]).exists():
            leaving = timezone.now()
            TravelTrip.objects.create(
                owner=users["Maya"],
                title="Gurugram to Jaipur",
                origin_label="Gurugram",
                origin_place={"name": "Gurugram", "address": "Gurugram, Haryana", "latitude": 28.4595, "longitude": 77.0266},
                destination_label="Jaipur",
                destination_place={"name": "Jaipur", "address": "Jaipur, Rajasthan", "latitude": 26.9124, "longitude": 75.7873},
                leaving_at=leaving,
                returning_at=leaving + timedelta(days=3),
                stay_name="Hotel Pearl Palace",
                stay_place={"name": "Hotel Pearl Palace", "address": "Hathroi Fort, Hari Kishan Sangal Marg, Jaipur", "latitude": 26.9195, "longitude": 75.7922},
                stops=[
                    {"id": "hawa-mahal", "title": "Hawa Mahal", "address": "Badi Choupad, Pink City, Jaipur", "latitude": 26.9239, "longitude": 75.8267, "eta_minutes": 18, "arrived_at": None},
                    {"id": "amber-fort", "title": "Amber Fort", "address": "Devisinghpura, Amer, Jaipur", "latitude": 26.9855, "longitude": 75.8513, "eta_minutes": 26, "arrived_at": None},
                    {"id": "hotel-pearl", "title": "Hotel Pearl Palace", "address": "Hathroi Fort, Hari Kishan Sangal Marg, Jaipur", "latitude": 26.9195, "longitude": 75.7922, "eta_minutes": 14, "arrived_at": None},
                ],
                audience_circle_ids=[str(circle.id)],
                audience_contacts=[],
                offline_saved=False,
            )
        demo_id = UUID("1844fe36-e249-4f5d-9a03-804ee581a836")
        started = timezone.now() - timedelta(days=1, hours=2)
        arrived = started + timedelta(minutes=32)
        Journey.objects.get_or_create(id=demo_id, defaults={
            "sender": users["Maya"], "circle": circle, "status": Journey.Status.ARRIVED,
            "started_at": started, "closed_at": arrived, "expected_arrival_at": arrived,
            "alert_at": arrived + timedelta(minutes=10), "travel_mode": Journey.TravelMode.CAB,
            "trip_snapshot": {
                "id": str(demo_id), "name": "Cyber Hub to Home", "origin_label": "Cyber Hub",
                "destination_label": "Home", "estimated_minutes": 32,
            },
        })
        self.stdout.write(f"Circle: {circle.id}\nSaved trip: {trip.id}")
        users["Prathmesh"], _ = User.objects.get_or_create(
            username="demo-prathmesh",
            defaults={"first_name": "Prathmesh", "last_name": "Mehrotra", "email": "prathmesh@example.test", "password": "!"},
        )
        employee, _ = User.objects.get_or_create(
            username="demo-work-maya", defaults={"first_name": "Maya", "last_name": "Rao",
            "email": "maya.work@example.test", "password": "!"},
        )
        users["WorkMaya"] = employee
        manager = users["Prathmesh"]
        work, _ = Circle.objects.get_or_create(owner=employee, name="Operations")
        for person in (manager, employee):
            Membership.objects.get_or_create(circle=work, user=person)
        for label, origin, destination, duration in (
            ("Office to Home", "Office", "Home", 24), ("Home to Office", "Home", "Office", 30),
        ):
            SavedTrip.objects.get_or_create(owner=employee, name=label, defaults={
                "origin_label": origin, "destination_label": destination, "estimated_minutes": duration,
                "default_circle": work, "default_mode": "cab",
            })
        if not ShiftMember.objects.filter(employee=employee, shift__manager=manager).exists():
            shift = WorkShift.objects.create(manager=manager, label="Operations · Employee demo", day=timezone.localdate())
            ShiftMember.objects.create(shift=shift, employee=employee, duty="travel")
        for name, user in users.items():
            token, _ = Token.objects.get_or_create(user=user)
            self.stdout.write(f"{name} (user {user.id}): {token.key}")
