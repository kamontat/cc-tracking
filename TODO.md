# TODO

- Split the storage bar by kind. Settings' _Data summary_ (`/settings?panel=data`) shows the
  bytes used against the estimated cap as one bar (PRD DD-223); split it by kind (cards,
  purchases, card payments, statement dates, limit groups, purchase lists, locations, owners),
  so the reader sees which data grows.
- Sync data in real time across users and devices, self-hosted. **Blocked on the dotfiles
  refactor** (the Raspberry Pi setup); revisit after it. Proposal from 2027-01-02:
  - Several users on several devices, all with the same permissions; edits show up live.
  - The server runs on a Raspberry Pi, reached only over Tailscale (no public address).
    `tailscale serve` gives HTTPS (which the service worker needs, DD-181) and adds the
    `Tailscale-User-Login` and `Tailscale-User-Name` headers, so no accounts or sign-in code.
    The server listens on `127.0.0.1` only, so no one can fake those headers. Each device
    must be logged in as a user, not a tagged device (tagged devices get no identity headers).
  - `server/`: one Node process serving `dist/` and `/api` on the same address, with SQLite
    through `node:sqlite`, one table (`key`, `value`, `updatedAt`, `deletedAt`, `rev`, `by`)
    using the `localStorage` keys. `by` is the user's login, which also gives the "recorded
    by" field from PRD Future work.
  - Realtime through Server-Sent Events (`GET /api/events?since=<rev>`), writes through
    `POST /api/changes`; the server adds one to `rev` on each write and pushes it to the
    other tabs.
  - The client wraps `Repository` (DC-01): save locally first, queue the change in
    `cc:sync:pending`, send it; save incoming changes raw and fire a `cc:changed` event that
    makes page islands reload their data. Offline edits wait in the queue. Conflicts follow
    DD-239 (newer `updatedAt` wins, whole record) and DD-240 (tombstones); while online the
    server's own clock sets `updatedAt`.
  - Sync is optional: without `/api/health` the app stays local-only, so previews, tests and
    `pnpm run dev` don't change. A status dot in the header and a Sync row in Settings.
  - Deploy: keep Cloudflare for PR previews, use the Pi for real data.
  - Needs a PRD decision first: reverse DD-03 and the non-goal "server or accounts", drop
    the "Single browser" constraint, add a sync data contract, add `/api/*` to `ENDPOINTS.md`.
  - Open questions: which browser's data seeds the server (the fullest, others merge in on
    first connect?), and whether Cloudflare production stays as a local-only fallback.
