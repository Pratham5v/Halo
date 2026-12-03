from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("journeys", "0002_quick_checkin")]

    operations = [
        migrations.AddField(
            model_name="journey", name="travel_mode",
            field=models.CharField(
                blank=True, default="", max_length=7,
                choices=[("walk", "Walk"), ("transit", "Transit"), ("cab", "Cab"), ("drive", "Drive")],
            ),
        ),
        migrations.AddField(
            model_name="journey", name="vehicle_plate", field=models.CharField(blank=True, default="", max_length=20),
        ),
        migrations.AddField(
            model_name="journey", name="sharing_mode",
            field=models.CharField(
                default="updates_only", max_length=12,
                choices=[("updates_only", "Trip updates only"), ("demo_route", "Trip updates and demo route")],
            ),
        ),
    ]
