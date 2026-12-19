from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("circles", "0005_circlemessage_postcard")]

    operations = [
        migrations.AddField(
            model_name="circlemessage",
            name="media",
            field=models.JSONField(blank=True, null=True),
        ),
    ]
