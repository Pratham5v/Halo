# Halo

Halo is a calm, daily-use personal safety and journey-coordination app with opt-in location sharing.

Instead of always-on tracking or panic-only SOS screens, Halo lets people share routine commutes, ETAs with a grace period, and arrival confirmations with their chosen Circle or 1-to-1 connections, while keeping a practical SOS toolkit one tap away.

## Repository layout

- `halo-backend/`: Django 5.2, Django REST Framework, PostgreSQL, drf-spectacular (OpenAPI), Gunicorn, Sentry.
  - Main apps: `accounts`, `circles`, `journeys`, `followups`, `notifications`, `sos`.
  - Setup, demo seeding, API, and background worker commands: see [halo-backend/README.md](halo-backend/README.md).
- `halo-mobile/`: Expo SDK 56, React Native 0.85, Expo Router, TypeScript, Mapbox (`@rnmapbox/maps`), Reanimated, Sentry, PostHog.
  - Routes live in `src/app/`, screens in `src/screens/`, shared components in `src/components/`.
  - Local setup, dev builds, and Android instructions: see [halo-mobile/README.md](halo-mobile/README.md) and [halo-mobile/AGENTS.md](halo-mobile/AGENTS.md).
- `HANDOFF.md`: Current product state, visual direction, and working conventions.

## Key highlights (v1.2.0)

- **Daily journeys & check-ins:** Saved trips, ETA + grace period, route-level live traffic, expiring zero-app web tracking links (`/t/<token>/`), and automatic location wipe on arrival, cancel, or overdue.
- **Connections & sharing:** Multi-member Circles plus direct 1-to-1 connections, shareable personal QR codes, messaging with reactions/replies/voice notes, and share-sheet trip import (Maps, Uber, Ola, Rapido, Careem).
- **SOS & safety toolkit:** Hold-to-send SOS, live responder status (`seen`, `calling`, `on_my_way`), post-SOS closure screen, PIN and silent duress PIN, fake call, siren, Medical ID, Nearby Help, and country-aware emergency dialing (`112` opens the dialer; Halo never implies emergency dispatch).
- **Travel & Work modes:** City/abroad trip companion (`IN`, `AE`, `PT` packs), offline Delhi and Dubai Metro planners, and shift-based manager/employee commute oversight.

## Common checks

From `halo-mobile/`:

```bash
npm run typecheck
npm run lint
```

Never commit local `.env` files, `.env.local`, credentials, or `.apk` builds.
