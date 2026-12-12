# Test report

**Run date:** 2026-12-12  
**Runtime:** Node.js 22.16.0  
**Test runner:** Vitest 5.1.2

## Result

| Check | Result |
| --- | --- |
| Backend integration tests | **14 passed, 0 failed** |
| Test files | 2 passed |
| Statements covered | 89.55% |
| Branches covered | 82.11% |
| Functions covered | 95.00% |
| Lines covered | 95.89% |
| TypeScript + production frontend build | Passed |
| `npm audit` | 0 vulnerabilities |

Coverage is from `npm run test:coverage -w server`. The API entry point and seed script are excluded from coverage; the test suite uses temporary SQLite databases, while the app itself uses a persistent file-backed SQLite database.

## TDD note

The API acceptance tests were written before the endpoint implementation. Their first run could not import the not-yet-created app; the implemented API then passed the suite. These results were recorded before the fresh submission repository's initial commit.

## Behaviors exercised

- Account registration, configured admin role assignment, login, and invalid credentials.
- Authentication and administrator-only event management.
- Event-code uniqueness on create and update, multi-field search, and inclusive date ranges.
- HTTPS event-thumbnail validation, storage, clearing, and migration of an existing SQLite schema.
- Seat increases and protection of booking history from event deletion.
- Ticket-count validation, oversell rejection, booking totals, and atomic handling of concurrent requests for the last seat.
- Past-event booking rejection, owner-only cancellation, duplicate cancellation rejection, seat restoration, and cancellation cutoff enforcement.
