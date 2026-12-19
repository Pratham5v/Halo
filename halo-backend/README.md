# Halo backend

The first build covers updates-only journeys. Maya can start a saved trip, change her ETA before the deadline, check in, or cancel. Flatmates receive an in-app update when a trip becomes overdue and can record a contact attempt, ask another recipient to check, and see when that person accepts.

## Run on this WSL installation

From Ubuntu WSL:

```bash
cd "/mnt/c/Users/Prathmesh Mehrotra/OneDrive/Documents/ChatGPT/emergency app/halo-backend"
halo_home="$HOME/.local/share/halo"
pg_ctl="$halo_home/pg17/usr/lib/postgresql/17/bin/pg_ctl"
"$pg_ctl" -D "$halo_home/pg-data" status >/dev/null || \
  "$pg_ctl" -D "$halo_home/pg-data" -l "$halo_home/postgres.log" \
  -o "-k $halo_home/pg-socket -p 55432 -c listen_addresses= -c jit=off" -w start
source "$halo_home/backend-venv/bin/activate"
python manage.py migrate
python manage.py seed_demo
python manage.py runserver 127.0.0.1:8000
```

In a second WSL terminal, from the same directory and virtual environment:

```bash
python manage.py run_worker --no-push
```

The worker checks for overdue journeys and writes events and inbox entries in `--no-push` mode. Run it without that option to also send queued pushes once real Expo devices are registered. The API schema is at [localhost:8000/api/v1/schema/](http://localhost:8000/api/v1/schema/).

Apply migrations before starting the updated API and push worker. Android registers its notification sound version per installation after creating the custom channels. Older installations keep their existing channels, including when they register again without a sound version.

## Use another PostgreSQL installation

Create a dedicated database and a login role that owns it in your existing PostgreSQL instance. Copy `.env.example` to `.env` and set its connection values. For a fresh Python environment, use an installed Python 3.10 or newer:

```bash
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python manage.py migrate
```

If Ubuntu has `virtualenv` instead of the Python venv module, use `virtualenv .venv` for the first command. A PostgreSQL service running on Windows may need a WSL-reachable host address and an authorized login. The dedicated WSL database above uses a private Unix socket.

## Use the API

- Use `GET/POST /api/v1/saved-trips/` and `PATCH/DELETE /api/v1/saved-trips/<id>/` to manage your saved journeys. Saving or pinning a template does not share it. Journey history keeps the route labels it had at departure.
- `POST /api/v1/places/search/` accepts a typed `query` and returns place names, addresses, and coordinates. Development uses Photon’s public instance. Set `HALO_PLACE_SEARCH_URL` to a Photon API endpoint for a deployed backend. The endpoint receives the typed search only. A phone’s one-time location reading stays in the app until the user explicitly saves it as a place.

- In local demo mode, run `python manage.py seed_demo` and use the printed credentials as `Authorization: Token <token>`. These credentials are for local development.
- Use `GET /api/v1/circles/` and `GET /api/v1/saved-trips/` to find the IDs for a trip.
- Start with `POST /api/v1/journeys/` and send `circle_id`, `saved_trip_id`, and `expected_arrival_at` (an ISO 8601 timestamp with offset). A planned trip can send `travel_mode`, an optional cab or transit `vehicle_plate`, and `grace_minutes` (1–60, default 10). The server preserves the grace time when the ETA changes. In demo mode, `sharing_mode: "demo_route"` shares the illustrated route labels with authorized recipients while the trip is active. Updates-only is the default.
- For a one-off journey, send a `route` with `origin_label`, `destination_label`, and optional place objects in place of `saved_trip_id`. The sender can use `POST /api/v1/journeys/<id>/save/` after closing a journey with a route. Repeating that request returns the same saved journey.
- Send a unique `Idempotency-Key` header for journey and follow-up actions. Reuse the same key if retrying that action with the same body.
- Circle invitations return a single-use token for the owner to share. The invited user redeems it using the matching account email. The API does not send invitation email.
- Keep `HALO_DEMO_AUTH=0` outside local development. Configure the Cognito issuer, app client ID, and managed-login domain from `.env.example`. The mobile client should request `openid email` and send its access token as `Authorization: Bearer <token>`.

## SOS foundation

- Use `GET/POST /api/v1/emergency-contacts/` and `GET/PATCH/DELETE /api/v1/emergency-contacts/<id>/` to manage a private address book. Send `name`, `phone_number` in international format (e.g. `+919876543210`), and an optional `relationship`. Optionally set `halo_user_id` to someone in a shared Circle for in-app alerts. Phone-only contacts can be reached through the phone’s messaging app.
- Start with `POST /api/v1/sos-incidents/`. Send an empty object for a standalone incident, or provide `journey_id` to link one of your active or overdue journeys. Include `circle_id` to create an in-app alert for each other active member of that Circle. Circle selection is explicit. An incident can start with zero recipients, and `recipient_count` counts recorded alerts rather than confirmed deliveries.
- Use `GET /api/v1/sos-incidents/` for your recent incidents and `GET /api/v1/sos-incidents/<id>/` for details. An alerted Circle member can read the incident while they still belong to the Circle. The linked journey ID is private to the sender. A Circle member who joined after the SOS was raised does not receive that incident.
- To alert linked emergency contacts, pass `notify_contacts: true` in place of `circle_id`. Halo posts in-app alerts for contacts with an active shared Circle. Recipients retain access while the contact link and a shared Circle are active.
- Use `GET /api/v1/sos-alerts/` to read your recent SOS alerts. The sender can use `POST /api/v1/sos-incidents/<id>/resolve/` to close an incident and record a resolution alert for the original recipients who are still active Circle members.
- Start and resolve requests require an `Idempotency-Key`. Halo records Inbox alerts and queues event-specific Expo pushes for registered recipient devices. Run `python manage.py run_worker` with push enabled. Push payloads link to the incident without including coordinates.
- After sending an SOS, the sender can attach one timestamped foreground location with `PUT /api/v1/sos-incidents/<id>/location/`. Active incident details return the reading to the sender and authorized recipients. Resolving the SOS clears the location.

## Railway beta deployment

The beta runs the Django API and PostgreSQL only. The notification worker remains available for local development and is not started by the container.

1. Add the GitHub repository as a Railway service and set its root directory to `/halo-backend`. Railway builds the included Dockerfile.
2. Add a PostgreSQL service in the same project. Reference its `DATABASE_URL` in the API service.
3. Provide the hosted application settings for the existing Cognito sign-in flow. The example environment file describes the settings used by Halo.
4. Deploy the API service and generate its public domain in Railway. The container runs migrations before starting Gunicorn.
5. Use the public domain followed by `/api/v1` as `EXPO_PUBLIC_HALO_API_URL` in the EAS preview environment when preparing the Android beta.

The Dockerfile uses `deploy/start-api.sh`. Local WSL development can continue using the existing `PG*` variables and commands above. When `DATABASE_URL` is present, it takes precedence.

The hosted beta does not send push notifications or automatically process overdue journeys without the worker. Use the local worker for notification development. The free plan has a shared monthly usage allowance, and services stop when it is exhausted.
