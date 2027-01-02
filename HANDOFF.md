# Halo Project Handoff

Updated 2 January 2027. Source of truth: `/home/prthm5v/projects/halo` (Ubuntu WSL checkout). Do not edit older Windows checkouts. Remote is GitHub `Pratham5v/Halo`, branch `main`. Confirm `git status --short --branch` before starting work.

## Product

Halo (v1.2.0) is a calm, daily-use safety and journey-coordination app with opt-in location sharing.

- **Personal (Home)** lets individuals share routine commutes, ETAs with a grace period, quick check-ins, and arrival confirmations with Circles or direct 1-to-1 connections.
- **Travel** covers city and abroad trips (`IN`, `AE`, `PT` packs), stay/safe places, pocket check, offline packs, phrases, docs, and postcards.
- **Work** gives managers shift-level oversight of employee travel, arrivals, and safety incidents, while employees get a dedicated Commute + My shift view.

Journeys are routine safety check-ins. SOS is always reachable, while day-to-day screens stay calm and clear. Consent, location freshness, and honest status labels matter. Never imply emergency-service dispatch; calling `112` (or local emergency number) opens the phone dialer.

## Visual and UX direction

- Warm ivory surfaces (`#FFF9F7`), deep plum-ink (`#301333`), violet/lilac active states (`#4720EA` / `#EEE6FA`), editorial Playfair Display headlines, and DM Sans body type.
- Coral/brick red (`#972B33` / `#AE301D`) is reserved for SOS and overdue urgency. Safe arrival uses explicit wording, checkmarks, and green accents.
- Use the existing avatar collection in `halo-mobile/src/avatars.ts`. Avoid AI-generated human portraits.
- Prioritize mobile hierarchy, intentional spacing, clear tap targets, and calm motion/haptics.
- Work manager tabs: Journeys, Teams, Inbox, You. Employee tabs: Commute, My shift, Inbox, You.

## Repository and stack

- `halo-backend/`: Django 5.2, DRF 3.17, PostgreSQL, drf-spectacular (OpenAPI), Gunicorn, Sentry. Apps: `accounts`, `circles`, `journeys`, `followups`, `notifications`, `sos`.
- `halo-mobile/`: Expo SDK 56, React Native 0.85, Expo Router, TypeScript, `@rnmapbox/maps`, Reanimated, Sentry (EU), PostHog. Routes in `src/app/`, screens in `src/screens/`, shared UI in `src/components/`.
- Development is WSL-first with Node 22 via `nvm` (`source ~/.nvm/nvm.sh`). Read `halo-backend/README.md`, `halo-mobile/README.md`, and `halo-mobile/AGENTS.md` before changing setup or Expo APIs.
- Local env files (`halo-backend/.env`, `halo-mobile/.env.local`) and local `.apk`/`.aab`/`.ipa` builds are ignored by Git and must never be printed, committed, or shared.

## Key implemented areas

- **Core journeys & privacy:** Saved trips, quick check-ins, ETA + grace period, overdue worker (`run_worker`), auto-wipe of live location on arrival/cancel/overdue, and expiring zero-app web tracking links (`/t/<token>/`, boarding-pass hero card + route ticket + live map + clean revoke/expiry).
- **Connections & messaging:** Multi-member Circles, direct 1-to-1 connections, shareable personal QR codes (with live approvals, photo scan, card export), rich chat (replies, reactions, attachments, voice notes, flag-gated STT client), cached Inbox previews with loading skeleton, and share-sheet trip import.
- **SOS & safety toolkit:** Hold-to-send SOS with instant active rendering (no ready-screen flash), live recipient response status (`seen`, `calling`, `on_my_way`), location refresh, post-SOS `You're safe.` closure screen, PIN and silent duress PIN, fake call, siren, Medical ID, Nearby Help, and country-aware emergency dialing.
- **Metro & Travel:** Offline Delhi and Dubai Metro planners (`DelhiMetroScreen.tsx`), 16 Travel screens under `src/screens/travel/`, and Halo Log.
- **Observability:** Sentry mobile error tracking/tracing/replay + backend Sentry (`send_default_pii=False`), and expanded non-PII PostHog analytics across mobile and backend.
- **Seasonal theme:** `auto` / `christmas` / `christmas_violet` / `classic` theme modes; classic icon is default in `app.config.js`.

## Known backlog / things to keep in mind

- **Backend tests:** Unit tests exist for `circles/tests.py` and recent SOS flows; expand coverage for full journey lifecycle, overdue worker, and share links.
- **Production worker & beta push:** Confirm Railway runs `run_worker` continuously alongside the API. Preview/beta builds omit `googleServicesFile`, so Android push registration logs warnings on beta until a matching Firebase config is added.
- **Sentry cleanup:** Filter aborted background `GET /journeys/` polling cancellations (`HALO-MOBILE-5`) and upload Hermes source maps for readable JS stack frames.
- **Pre-declared widget & parity:** `HaloQuickWidget` is configured in `app.config.js` with no `src/` handler yet. Background location, push, and share intent remain Android-first.
- **Region defaults:** Several work/travel paths still default to `Asia/Kolkata` or sample Gurgaon locations.
- **Recently extracted helpers:** Pure Travel helpers/types live in `src/travel-mode-helpers.ts`; standalone SOS UI primitives live in `src/components/SOSPrimitives.tsx`.

## Working conventions

1. Treat the WSL checkout as the source of truth. Run `git status --short --branch` and check recent commits before editing.
2. Confirm whether the user wants discussion, mockup, implementation, or review.
3. Keep changes scoped. Commit and push only when asked, splitting commits by meaningful functionality.
4. Use seeded demo accounts. Never expose credentials, tokens, private phone numbers, or env file contents.
5. Run `npm run typecheck` and `npm run lint` in `halo-mobile/` before reporting done, and note clearly whether physical Android testing took place.
