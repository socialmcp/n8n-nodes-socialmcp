# Changelog

## Unreleased

- **Post → Create**: Content **X Article** publishes a long-form post on X with a title, written in
  Markdown, with an optional cover (Additional Fields → Article Cover Media ID).
- **Post → Update**: Article Title and Article Cover Media ID, sent with the new Text.

## 0.1.1

- Published from GitHub Actions with npm provenance, as n8n verification requires.

## 0.1.0

First release.

- **Post**: Create (single post, thread, or thread parts from a list; to networks, accounts or your
  default networks; post now, schedule, or next posting slot; network versions; media), Get, Get Many
  (status, date and Updated Since filters, Return All), Update, Cancel, Retry, Delete (optionally also from the networks).
- **Media**: Upload from a binary field (images as one request, videos in parts), Add From URL.
- **Account**, **Network**: Get Many. **Posting Slot**: Get Open, Get Next.
- **SocialMCP Trigger**: a polling trigger for posts that are published, partly published, failed or
  missed, built on `updatedSince`, so a late outcome is never skipped.
- An idempotency key per item, so n8n retries never post twice.
- Usable as an AI Agent tool.
