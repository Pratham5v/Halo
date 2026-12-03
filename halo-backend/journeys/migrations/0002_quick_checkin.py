from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("journeys", "0001_initial")]

    operations = [
        migrations.AddField(model_name="journey", name="is_checkin", field=models.BooleanField(default=False)),
        migrations.AddField(model_name="journey", name="note", field=models.CharField(blank=True, default="", max_length=200)),
    ]
