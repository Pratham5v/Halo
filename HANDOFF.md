# Halo Project Handoff

Updated 17 December 2026. Source of truth: `/home/prthm5v/projects/halo` (Ubuntu WSL checkout). Do not edit the older Windows checkout. Current remote is GitHub `Pratham5v/Halo`, branch `main`. Confirm `git status` before starting. Latest employee perspective work was pushed in commits through `a4c646a`. Do not assume uncommitted changes exist.

## Product

Halo is a daily-use safety and journey-coordination app with two perspectives under Work mode.

- **Personal** lets individuals coordinate journeys with family and friends through Circles of Care.
- **Work** lets managers oversee employee travel, shifts, arrivals and safety incidents. Employees have a dedicated Work view.

Journeys are routine safety check-ins. SOS is available and prominent, while the day-to-day experience should feel calm, clear and useful. Consent, location freshness and accurate status labels matter. Never imply emergency-service dispatch. Calling 112 opens the phone dialler.

## Visual and UX direction

- Warm ivory surfaces, deep ink, violet/lilac active states, editorial Playfair headlines and DM Sans body type.
- Coral/brick red is reserved for SOS and urgency. Safe arrival uses explicit wording, checkmarks and green accents.
- Use the existing avatar collection in `halo-mobile/src/avatars`. The user dislikes generated human portraits and AI-looking artwork.
- Prioritize mobile hierarchy, intentional spacing, clear tap targets and useful visuals. Avoid decoration without meaning.
- Work manager navigation is Journeys, Teams, Inbox, You. Employee navigation changes the first two labels to Commute and My shift.
- The manager dashboard map drawer is draggable and selected clusters should have a clear visual selection state.

## Repository and stack

- `halo-backend/`: Django, Django REST Framework and PostgreSQL. Main areas include accounts, circles, journeys, SOS, notifications and follow-ups.
- `halo-mobile/`: Expo Router, React Native and TypeScript. Screens are in `src/screens`, route wrappers in `src/app`, shared UI in `src/components`.
- Development is WSL-first. Read both READMEs and `halo-mobile/AGENTS.md` before changing setup or Expo APIs. Check the installed Expo major and use matching versioned docs for native changes.
- Backend setup, PostgreSQL, demo seeding, API and worker commands are in `halo-backend/README.md`. Mobile web/dev-client and physical Android instructions are in `halo-mobile/README.md`.
- Local environment files (`halo-backend/.env`, `halo-mobile/.env.local`) contain credentials. They are ignored by Git and must never be printed, committed or shared. Use the example env files and populate local values as needed.

## Implemented areas

### Personal Halo

Phone/OTP demo flow and Android Cognito email authentication. Daybook, saved journeys, quick check-in, journey planning, Circles, Inbox and SOS. Journey status, arrival confirmation, push notifications, location sharing, saved routes and route preview. SOS sender and receiver screens, emergency contacts, location capture, call-112 action and Nearby Help prototype.

### Work manager

- Dashboard map with selectable employee clusters and a pullable journey drawer.
- Teams with shift selection, directory, search, invitation/contact actions and interactive Members, Travelling, Safe and Overdue counts.
- Work Inbox with Alerts, Messages and Activity, plus manager shift report/all-safe notifications.
- Employee profile with Overview, Activity and Safety.
- SOS incident screen with active/responding states, acknowledgement, timeline, updates, employee contact actions and Nearby Help.
- Nearby teammate results for real incidents are limited to coworkers with fresh location shared with that manager during an active work journey. Gurgaon service listings are demo/sample data. 112 opens the dialler.

### Work employee view (recent)

- From Work mode → You, managers switch into employee view and back.
- Demo manager is Prathmesh. Separate `WorkMaya` account represents employee Maya Rao, distinct from personal Maya.
- Employee tabs are Commute, My shift, Inbox and You.
- Commute reuses personal planning and arrival screens. Work departures are associated with the employee's shift and shared with its assigned manager.
- My shift shows shift and manager information, announcements, commute and sharing status, SOS status and recent activity.
- Employee Inbox includes manager conversation, announcements and arrival/alert activity.
- SOS alerts the assigned manager even before a commute starts, and linked emergency contacts. Employees can see manager acknowledgement. Active SOS prevents an all-safe shift report until the incident is resolved.
- Demo seeding creates the separate work employee, private Operations circle, manager relationship, sample routes, shift membership and auth token. The example env file has an empty `EXPO_PUBLIC_HALO_WORK_MAYA_TOKEN` key. Run the seed command, add its output token to local `.env.local`, then restart Expo when required.

## Known gaps

- Employee view has been reviewed in a local browser at narrow and standard widths, but has not been tested on a Samsung S24 or Android development build.
- Verify the local employee demo account/token. Never include secrets in handoff notes or chat output.
- Company onboarding, invitation acceptance, full team management and role/permission administration are unfinished. The current work setup is seeded locally.
- Parts of the manager dashboard/map and employee presence remain demo-oriented. Label sample data accurately.
- Verify live background location, push delivery and opening the correct SOS on two Android devices. Apply database migrations before starting the updated API and worker.
- Nearby service data/distances in the Work view are sample data; live place discovery is not integrated there.
- Walkie-talkie remains a disabled placeholder.

## Recommended next step

Run an end-to-end two-account/device check with manager Prathmesh and employee WorkMaya. Apply migrations and seed demo data. Have the employee start Office → Home, confirm the manager sees the commute, raise SOS, acknowledge and resolve it as the manager, then confirm the employee sees the outcome and the shift report does not claim everyone is safe prematurely. Fix any failures and test at least once on Android. Afterward, proceed with workplace onboarding/invitations and company settings.

## Guidance for the next agent

1. Treat the WSL checkout as the source of truth. Start with `git status --short --branch`, recent commits and the project instructions.
2. Confirm whether the user wants discussion, a mockup, implementation or review. They often want design discussion first and mockups for approval when requested.
3. Keep changes scoped. Commit/push only when asked, and split requested commits by meaningful functionality.
4. Use seeded demo accounts. Never expose credentials, Cognito secrets, private phone numbers or environment-file contents.
5. Report exactly what changed and what checks were run. State clearly whether Android hardware testing took place.
