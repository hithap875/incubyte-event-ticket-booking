# Elsewhere — Event Ticket Booking

Elsewhere is a responsive event-discovery and ticket-booking app built for the Incubyte TDD kata. People can search upcoming events, reserve seats, and manage their bookings; admins can publish and maintain events. The API persists users, events, and bookings in SQLite.

## What’s included

- React SPA with a beige, light-blue, and burgundy palette; sign-up/sign-in; event discovery and filters; ticket booking; and confirmed booking cancellation.
- Event cards with thumbnails, including editable HTTPS image URLs for administrator-created events.
- Admin tools for creating, editing, and deleting events, plus adding seats.
- TypeScript/Express REST API with JWT authentication and role-based admin authorization.
- SQLite persistence, unique event codes, atomic booking/cancellation transactions, and a seed command for local demo data.
- Integration tests for authentication, access control, event searches, inventory, booking totals, and cancellation rules.

## Live application

The deployed application is available at [Elsewhere on Render](https://event-ticket-booking-qpdh.onrender.com).

## Requirements

- Node.js 22 or newer
- npm 10 or newer

## Run locally

From the project root, in PowerShell:

```powershell
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
```

Edit `.env` before seeding. Use a private random `JWT_SECRET` of at least 32 characters and set `ADMIN_EMAIL` plus a private `ADMIN_PASSWORD` between 12 and 72 characters. The seed command creates that administrator and four sample upcoming events; it can be rerun safely.

```powershell
npm install
npm run seed
npm run dev
```

Open [http://localhost:5173](http://localhost:5173). Sign in with the email and password configured in `.env`. New accounts are regular users; registration using the configured `ADMIN_EMAIL` also receives the admin role. The API runs on port 4000, and Vite proxies `/api` requests to it.

The database is created at `server/data/event-booking.sqlite` by default. Change `DATABASE_PATH` in `.env` to use another file. This is a persistent SQLite database, not an in-memory production store.

## Deploy a free demo on Render

The included `render.yaml` builds and serves the React app and API from one Render web service. Create a **new public GitHub repository** for this kata, push this project, then create a Render Blueprint from that repository. Set `ADMIN_EMAIL` and a private `ADMIN_PASSWORD` when Render prompts for them; do not commit `.env` or paste credentials into chat.

The free web service uses an ephemeral filesystem for SQLite. It sleeps when idle, and its database—including accounts and bookings—can be lost after a restart, redeploy, or spin-down. Treat this as a demo, not durable production storage. Render may also enforce included bandwidth/build limits.

## Useful commands

```powershell
npm test             # backend integration tests
npm run test:coverage # backend coverage report
npm run build         # type-check and build the server and SPA
```

## API overview

Except for `GET /api/health` and the authentication routes, API routes require `Authorization: Bearer <token>`. Event and booking operations are authenticated; event creation, modification, deletion, and seat increases require the admin role.

| Method | Route | Access | Purpose |
| --- | --- | --- | --- |
| POST | `/api/auth/register` | Public | Create an account and receive a token |
| POST | `/api/auth/login` | Public | Log in and receive a token |
| GET | `/api/events` | User | List upcoming events |
| GET | `/api/events/search` | User | Filter by `name`, `venue`, `category`, `from`, `to`, `minPrice`, or `maxPrice` |
| POST | `/api/events` | Admin | Create an event |
| PUT | `/api/events/:id` | Admin | Update event details |
| DELETE | `/api/events/:id` | Admin | Delete an event with no booking history |
| POST | `/api/events/:id/book` | User | Reserve `{ "tickets": 2 }` |
| POST | `/api/events/:id/add-seats` | Admin | Increase inventory with `{ "seats": 50 }` |
| GET | `/api/bookings/me` | User | List the signed-in user’s bookings |
| POST | `/api/bookings/:id/cancel` | Owner | Cancel before the event starts |

### Booking rules

- Event codes are unique without regard to letter case.
- Event thumbnails are optional; event image URLs must use HTTPS. The schema migrates existing databases automatically.
- Ticket counts and seat additions must be positive whole numbers; requests that exceed available inventory are rejected without changing inventory.
- Events that have started cannot be booked. A booking can only be cancelled by its owner, before the event starts, and only once; the app asks for confirmation before submitting the cancellation.
- A confirmed booking records the ticket count, the booking timestamp, the status, and the total at the event’s ticket price at booking time.
- Cancelling restores the booking’s seats. Events with booking history cannot be deleted, preserving the audit trail.

## Tests and report

The backend integration suite uses a temporary in-memory SQLite database per test. The running application uses a file-backed SQLite database. See [the test report](./reports/TEST_REPORT.md) for the latest recorded run and coverage.

## Screenshots

The landing page and the core booking views were captured from the running app:

![Elsewhere landing page](./docs/screenshots/landing.png)

![Upcoming events and filters](./docs/screenshots/event-list.png)

![Ticket booking and price summary](./docs/screenshots/booking-dialog.png)

![My bookings](./docs/screenshots/my-bookings.png)

## My AI Usage

I used GitHub Copilot in VS Code (Copilot SDK) during this assessment. I asked it to turn the kata requirements into backend acceptance tests, implement the API and React interface, and help diagnose type-checking, test, and dependency-audit results. I reviewed the generated changes against the requirements and ran the test suite and production build.

AI assistance accelerated the initial implementation and made it easier to cover edge cases such as duplicate event codes, seat restoration, and cancelling after an event starts. The tests and explicit API rules kept the work verifiable; generated changes still needed review and iteration.

The assessment also requires the unedited AI chat history in `prompts/`. This environment does not provide a safe raw-transcript export through the coding tools, so the session must be exported from Copilot and placed in that folder before final submission. See [`prompts/README.md`](./prompts/README.md); do not submit an edited or reconstructed transcript.

## Project layout

```text
client/       React, Vite, Tailwind CSS, and the responsive SPA
server/       Express API, SQLite schema, seed script, and integration tests
reports/      Recorded test and coverage results
docs/         Screenshots for the README
prompts/      Original, unedited Copilot session export (add before submission)
```
