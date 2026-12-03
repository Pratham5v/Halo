import time

from django.core.management.base import BaseCommand
from django.db import close_old_connections

from journeys.services import mark_overdue
from notifications.push import deliver_one


class Command(BaseCommand):
    help = "Process overdue journeys and queued Expo notifications."

    def add_arguments(self, parser):
        parser.add_argument("--once", action="store_true")
        parser.add_argument("--no-push", action="store_true")

    def handle(self, *args, **options):
        try:
            while True:
                close_old_connections()
                overdue = mark_overdue()
                if overdue:
                    self.stdout.write(f"Marked {overdue} journey(s) overdue.")
                delivered = not options["no_push"] and deliver_one()
                if options["once"]:
                    break
                if not overdue and not delivered:
                    time.sleep(2)
        except KeyboardInterrupt:
            self.stdout.write("Worker stopped.")
