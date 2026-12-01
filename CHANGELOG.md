# Changelog

## 0.1.0

First release.

- **Post**: Create (single post, thread, or thread parts from a list; to networks, accounts or your
  default networks; post now, schedule, or next posting slot; network versions; media), Get, Get Many
  (status and date filters, Return All), Update, Cancel, Retry, Delete (optionally also from the networks).
- **Media**: Upload from a binary field (images as one request, videos in parts), Add From URL.
- **Account**, **Network**: Get Many. **Posting Slot**: Get Open, Get Next.
- An idempotency key per item, so n8n retries never post twice.
- Usable as an AI Agent tool.
