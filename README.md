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

## P2.4 Development Authentication

Remote administrative API routes require a server-side development session. Configure one temporary admin account through environment variables before starting the API:

```bash
M_EVENTS_ADMIN_USERNAME=admin M_EVENTS_ADMIN_PASSWORD='use-a-local-secret' node server/dev-api.mjs
```

The login UI is available through the remote manager flow. Sessions are held in memory, expire after the configured `M_EVENTS_SESSION_TTL` (seconds, default eight hours), and disappear when the API restarts. The session cookie is HttpOnly, SameSite=Lax, and Path=/; `Secure` is intentionally omitted only because development runs on HTTP loopback. Production HTTPS must use Secure cookies and a reviewed identity system.

Authentication protects `/api/events` and leaves `/api/health` and `/api/public/events` publicly readable. Remote admin requests use credentialed CORS with explicit configured origins and mutation Origin checks. The public feed remains credential-free and wildcard-CORS. P2.4 has no signup, password reset, multi-user roles, tenant isolation, or production authentication provider.

## Event attachments

Event attachments use the authenticated M-Events API and Supabase Storage. Set `M_EVENTS_CONFIG.adminApi` in the browser configuration to the API URL; the browser must never receive the Storage service-role key.

The Netlify deployment adapter is `netlify/functions/api.mjs`, with `/api/*` rewritten to the function. Netlify Functions currently impose a platform request payload limit below the application’s 10 MB attachment limit, so uploads above that platform limit cannot be accepted through this adapter. Supporting the full 10 MB limit requires a direct-to-Supabase signed-upload flow or another upload-capable service.

Configure the server with:

```bash
M_EVENTS_SUPABASE_URL=https://your-project.supabase.co
M_EVENTS_SUPABASE_PUBLISHABLE_KEY=your-server-side-publishable-key
M_EVENTS_SUPABASE_SERVICE_ROLE_KEY=your-server-only-service-role-key
M_EVENTS_SUPABASE_ATTACHMENTS_BUCKET=event-attachments
```

Run the database migrations and create the bucket with public read access, or replace the public URL implementation with a reviewed signed-URL flow. The API accepts one JPEG, PNG, WebP, or PDF attachment up to 10 MB and stores it under a generated tenant/event-scoped object path. Service-role credentials must only exist in the server environment.

## P2.5 Client/Tenant Isolation

Tenant isolation applies to remote/server mode. A tenant represents one client installation and has only an ID, name, slug, and timestamps. Every version-2 remote event carries a server-assigned `tenantId`; the authenticated session supplies the tenant context. The browser cannot select or spoof a tenant with a query parameter, header, or request body.

Tenant-aware public feeds use the tenant slug:

```text
GET /api/public/pma-consulting/events
```

The compatibility route `GET /api/public/events` remains available only as the configured development admin tenant's default feed when tenant mode is enabled. It never aggregates tenants. Public projections do not expose `tenantId` or administrative metadata.

Tenant mode uses explicit version-2 storage:

```json
{
    "version": 2,
    "tenants": [],
    "events": []
}
```

Existing version-1 data is not migrated on startup. Use an explicit development migration with a temporary target configuration:

```bash
M_EVENTS_DATA_FILE=/path/to/events.json node server/migrate-data.mjs --tenant-id=tenant_pilot --name='Pilot Tenant' --slug=pilot
```

The migration assigns existing events to the supplied tenant, preserves event IDs and `createdAt`, and writes a pre-migration backup. No tenant switcher or tenant management API is included.

## P2.6 Production Persistence Foundation

P2.6 adds a persistence driver boundary without changing the EventService, API router, authentication, tenant isolation, or public projection:

```text
API → EventService → Repository Contract → JSON or PostgreSQL
```

JSON remains the default:

```bash
M_EVENTS_STORAGE_DRIVER=json node server/dev-api.mjs
```

PostgreSQL mode is explicit and never silently falls back to JSON:

```bash
M_EVENTS_STORAGE_DRIVER=postgres \
M_EVENTS_DATABASE_URL='<DATABASE_URL>' \
M_EVENTS_ADMIN_TENANT_ID=tenant_pilot \
node server/dev-api.mjs
```

Run the SQL migrations with:

```bash
npm run db:migrate
```

PostgreSQL mode requires a pre-existing database URL and a fixed `M_EVENTS_ADMIN_TENANT_ID`. It uses a pooled client and the schema in `server/db/migrations/001_initial_schema.sql`. The schema stores current date/time values as text to preserve existing date-only all-day semantics and timed local values without introducing a timezone conversion in this milestone.

To deliberately import a version-2 tenant-aware JSON store, use PostgreSQL mode and an explicit source file:

```bash
M_EVENTS_STORAGE_DRIVER=postgres \
M_EVENTS_DATABASE_URL='<DATABASE_URL>' \
npm run db:import-json -- --file=/path/to/v2-events.json --dry-run
```

Remove `--dry-run` only after reviewing the counts. Imports are transaction-based, preserve IDs, timestamps, statuses, and tenant ownership, and abort on database conflicts. Version-1 JSON must first use the existing explicit v1-to-v2 migration. Source JSON is never removed automatically.

PostgreSQL integration tests are opt-in and refuse to use `M_EVENTS_DATABASE_URL`:

```bash
M_EVENTS_TEST_DATABASE_URL='<DEDICATED_TEST_DATABASE_URL>' npm run test:postgres
```

If `M_EVENTS_TEST_DATABASE_URL` is absent, the live PostgreSQL test is reported as not run. No cloud database or production persistence service is configured by this project.

## P2.3 API Hardening

The development server now separates transport, domain logic, persistence, and file storage:

```text
HTTP Server
    ↓
API Router
    ↓
Event Service
    ↓
Server Event Repository
    ↓
EventFileStore
    ↓
.data/m-events.json
```

The server repository and service are deliberately independent of HTTP status codes and filesystem details. A future database adapter or authentication layer can replace the development pieces without rewriting the Event Manager contract.

Development configuration can be overridden with `M_EVENTS_HOST`, `M_EVENTS_PORT`, `M_EVENTS_DATA_FILE`, `M_EVENTS_BODY_LIMIT`, and `M_EVENTS_ADMIN_ORIGINS`. Defaults are loopback host `127.0.0.1`, port `8787`, `.data/m-events.json`, a 64 KB request limit, and the local client origins used by this project. The unauthenticated admin API must not be exposed publicly.

Before each successful file mutation, the JSON store writes `.data/m-events.backup.json` using the same temporary-file/rename pattern. Recovery is explicit and never an HTTP endpoint:

```bash
node server/recover-data.mjs
```

The active data file is never silently reset after malformed JSON or an unsupported version. The API returns structured safe errors with a per-request `X-Request-Id`; server logs include that ID for diagnosis. Administrative and health responses use `Cache-Control: no-store`. The public feed also uses `no-store` for predictable development behavior.

Run the isolated server and file-store tests with:

```bash
node tests/server/file-store.test.mjs
node tests/server/p2.3.test.mjs
```

## P2.2 Public Calendar Themes

The reusable `<m-events-calendar>` widget keeps its Shadow DOM isolation and exposes a small CSS custom-property API for client integration. Host websites control placement and width; M-Events controls the protected calendar UI.

Default theme:

```html
<m-events-calendar></m-events-calendar>
```

Inherit basic host typography and text characteristics:

```html
<m-events-calendar theme="inherit"></m-events-calendar>
```

Custom theme:

```html
<m-events-calendar theme="custom"></m-events-calendar>
```

Supported public variables:

```css
m-events-calendar {
    --m-events-font: Georgia, serif;
    --m-events-font-size: 1rem;
    --m-events-heading-font-size: 1.15rem;
    --m-events-heading-font-weight: 700;
    --m-events-event-font-size: 0.78rem;
    --m-events-background: #fff;
    --m-events-surface: #f7f5f2;
    --m-events-text: #222;
    --m-events-text-muted: #6f6f6f;
    --m-events-primary: #6b213c;
    --m-events-primary-text: #fff;
    --m-events-border: #ddd7d2;
    --m-events-today-background: #6b213c;
    --m-events-today-text: #fff;
    --m-events-event-background: #f7f5f2;
    --m-events-event-text: #222;
    --m-events-hover-background: #eee7e3;
    --m-events-radius: 8px;
    --m-events-button-radius: 6px;
    --m-events-event-radius: 5px;
    --m-events-padding: 18px;
    --m-events-cell-gap: 5px;
    --m-events-event-gap: 4px;
    --m-events-border-width: 1px;
}
```

Example placement:

```html
<section class="events-section">
    <div class="container">
        <h2>Events</h2>
        <m-events-calendar
            theme="inherit"
            feed-url="https://events.example.com/api/public/events">
        </m-events-calendar>
    </div>
</section>
```

```css
.events-section { padding: 4rem 1.5rem; }
.events-section .container { max-width: 1100px; margin: 0 auto; }
m-events-calendar { --m-events-primary: #6b213c; --m-events-radius: 8px; }
```

Do not style internal selectors such as `.week-days`, `.event`, or `.multi-day-segment`. Theme variables intentionally cross the Shadow DOM boundary while internal markup remains protected. Invalid or missing tokens fall back to the default theme. Theme changes are visual-only and do not refetch event data.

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
