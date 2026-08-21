# MSystem M-Events

M-Events is the public event management and website calendar module for the MSystem ecosystem.

## Current Stage

This is the initial v0.1 development foundation.

## Current Capabilities

- Event normalization and validation
- Draft and published event states
- Browser-based development storage
- Public-only event reader
- Embeddable monthly calendar Web Component
- Shadow DOM style isolation
- Responsive calendar behavior
- Event detail display
- Demo admin and client website environments

## Architecture

M-Events follows a layered architecture:

```
Admin Interface
    ↓
Event Repository
    ↓
Event Provider (Local by default, HTTP-ready)
    ↓
Event Model (normalization & validation)
    ↓
localStorage

Public Calendar
    ↓
Public Event Source (Local by default, HTTP-ready)
    ↓
Published-only public projection
    ↓
Calendar Web Component
    ↓
Client Website
```

Browser localStorage is intentionally used for development only and is isolated behind the local event provider. The application-facing repository is asynchronous so the provider can later be replaced with an M-Events API without creating a second application path.

P2.0 includes client-side `HttpEventProvider` and `HttpPublicEventSource` implementations for future remote testing. They accept configured URLs, use `fetch()`, normalize responses, handle request failures, and do not contain credentials or production endpoints. No backend, database, authentication, or remote service is part of P2.0.

The public source is intentionally separate from the administrative provider. Public output is projected to published event fields only and never exposes administrative timestamps or write capabilities.

The public feed shape is:

```json
{
    "id": "evt_example",
    "title": "Community Weekend",
    "description": "...",
    "start": "2026-08-28",
    "end": "2026-08-30",
    "allDay": true,
    "location": {
        "name": "Community Hall",
        "address": "..."
    },
    "category": "Community",
    "registrationUrl": "https://example.test/register"
}
```

Repository and public-source methods are asynchronous. Local development still requires no backend and continues to use the existing `mEventsData` key.

## P2.1 Development API

P2.1 adds a development-only Node API using built-in Node modules and a persistent JSON file. It binds to loopback by default because the administrative API has no authentication.

Start the API in one terminal:

```bash
node server/dev-api.mjs
```

Start the static client in another terminal:

```bash
python3 -m http.server 8080
```

Development URLs:

- Local Admin: `http://localhost:8080/views/events.html`
- Remote Admin: `http://localhost:8080/views/events.html?admin-api=http://127.0.0.1:8787/api`
- Local Public Calendar: `http://localhost:8080/demo/calendar.html`
- Remote Public Calendar: `http://localhost:8080/demo/remote-calendar.html`

Local mode uses browser `localStorage`. Remote development mode uses `.data/m-events.json`. These datasets are intentionally separate and are never silently merged or uploaded.

The remote architecture is:

```text
Admin → EventRepository → HttpEventProvider → Development API → .data/m-events.json
Website → HttpPublicEventSource → GET /api/public/events → published projection
```

The development API provides `/api/health`, administrative event CRUD under `/api/events`, and the read-only published feed at `/api/public/events`. HTTP providers are client-side infrastructure only. P2.1 does not include a production server, database, authentication, hosting, or deployment configuration.

## Development

ES modules require a local HTTP server. Start the development server:

```bash
python3 -m http.server 8000
```

Then access:

- Admin: http://localhost:8000/demo/admin.html
- Calendar: http://localhost:8000/demo/calendar.html

## Test Flow

1. Create a draft event.
2. Confirm it does not appear on the public calendar.
3. Create a published event in the current month.
4. Confirm it appears on the calendar.
5. Click the event and confirm its details open.
6. Test previous and next month navigation.
7. Resize the browser and confirm responsive behavior.

## Future Direction

- M-Core integration
- Full event management dashboard
- Edit/delete/publishing tools
- API-backed storage
- Client/calendar identifiers
- Multiple public calendar views
- Configuration-driven themes
- Production website embedding
