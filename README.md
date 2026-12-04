# FreshGuard Backend

Node.js and Express API for fruit inspections, batch management, alerts, and
live events.

## Setup

```bash
npm install      # أول مرة بعد إضافة ws (بيحدّث package-lock.json)
cp .env.example .env
npm start
```

The server listens on `PORT` (default `3000`). SQLite creates `freshguard.db`
on first run and upgrades an older database automatically (new columns and
indexes are added without deleting data).

## Endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/health` | Health check |
| POST | `/api/ingest/inspection-json` | Save one inspection (JSON) |
| POST | `/api/ingest/inspection` | Save one inspection (multipart, optional `image`) |
| POST | `/api/ingest/inspections/batch` | Save up to 500 inspections atomically |
| POST | `/api/ingest/batches/open` | Open a batch (optional `line`) |
| POST | `/api/ingest/batches/:id/close` | Close a batch |
| POST | `/api/cv/analyze` | Analyze an image with the AI service (nothing is saved) |
| POST | `/api/cv/video/:id/import` | Turn a completed video job into inspections |
| WS | `/events` | Live events |

### Inspections

Required: `product`, `status`, `confidence` (0 to 1). Optional: `size_category`,
`needs_review` (boolean), `model_version`, `image_url`, `batch_id`, `line`.
Optional fields may be `null`.

- `status` must be one of `ALLOWED_STATUSES` (default `good`, `defective`).
- `image_url` must be an `/uploads/...` path or an `http(s)` URL.
- In multipart requests every value arrives as text; `confidence`,
  `needs_review` (`true`/`false`) and `batch_id` are converted before validation.
- Images must be real JPEG, PNG or WEBP content (checked from the file bytes,
  not the extension or the declared type), up to 5 MB. The stored file gets its
  extension from the detected type, and it is deleted if the request fails for
  any reason.

### Batches and lines

- A batch can belong to a `line`. An inspection sent to a batch of a different
  line is rejected.
- Without `batch_id`, the latest open batch **of the same line** is used (or a
  new one is opened).
- A bulk request must use one `batch_id` for all items or none, and one `line`.

### Error codes

| Code | Meaning |
| --- | --- |
| 400 | Invalid data or image |
| 404 | Batch or video job not found, or unknown route |
| 409 | Batch already closed, line mismatch, or video job not completed |
| 422 | Video job result is unreadable |
| 502 / 503 / 504 | AI service failed / not configured / timed out |
| 500 | Unexpected error (message is generic, details go to the server log) |

### Video import

`POST /api/cv/video/:id/import` (optional body `{ "batch_id": 3 }`) reads the
result of a completed job and saves every item with `crossed_line: true` as an
inspection. Expected job shape:

```json
{
  "status": "completed",
  "started_at": "2026-12-01T10:00:00Z",
  "line": "A",
  "product": "Orange",
  "model_version": "cv-v1",
  "items": [
    { "fruit_id": 1, "crossed_line": true, "t_seconds": 2.5,
      "damage_type": "mold", "size": "large", "confidence": 0.6 }
  ]
}
```

The inspection time is `started_at + t_seconds`. Importing the same job again
never duplicates (key: job id + fruit id). Response:
`{ job_id, batch_id, new, duplicate, rejected, skipped, rejected_items }`.

In this standalone copy jobs are read from `VIDEO_JOBS_DIR/<id>.json`
(`services/videoBridge.js`). In the shared repo replace that adapter with the
real video bridge.

### Live events (WebSocket)

Connect to `ws://HOST:PORT/events`. Every message is
`{ "event": "...", "data": {...}, "at": "ISO time" }`.

| Event | When |
| --- | --- |
| `inspection.created` | An inspection was saved (JSON, multipart, bulk or video import) |
| `alert.created` | A new alert was created |
| `batch.opened` / `batch.closed` | Batch lifecycle |

Failed requests never emit events. Event names are defined in `config.js`.

## Alerts

`ALERT_THRESHOLD` (confidence below it needs review), `DEFECT_RATE_THRESHOLD`
and `MIN_INSPECTIONS_FOR_DEFECT_RATE`. The defect-rate alert fires once, at the
moment the rate crosses the threshold (strictly above it), per batch. The server
refuses to start if these values are invalid.

## Tests and simulation

```bash
npm test               # same as npm run test:all
npm run simulate:cv    # writes into the database the server is using
npm run mock:ai        # fake AI service on port 4010
```

Tests use an in-memory database and a temporary uploads folder, so they never
touch `freshguard.db` or `uploads/`.
