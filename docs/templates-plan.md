# n8n templates plan (after the node is verified)

Build these once `n8n-nodes-socialmcp` is live and verified, then submit them to n8n.io/workflows through
the Creator Portal. Each one: a sticky note explaining setup, the SocialMCP credential, and posting to the
queue (**Next Posting Slot**) by default so nothing goes out by surprise. WordPress and Shopify appear only
as sources.

| # | Template | Trigger / source | What SocialMCP does |
|---|---|---|---|
| 1 | Blog RSS → X thread + LinkedIn post | RSS Feed Trigger | AI step writes a 3–5 part thread and a LinkedIn version; **Create** with Thread From a List + Network Version, next posting slot |
| 2 | YouTube upload → LinkedIn and X | YouTube (RSS of a channel) | Post the title, a one-line summary and the link; LinkedIn gets the longer text |
| 3 | Google Sheets content calendar → queue | Google Sheets Trigger (new row) | Row text + date: **Create** scheduled at the row's time, or next posting slot when empty; write the post id back to the sheet |
| 4 | Notion content calendar → queue | Notion Trigger (database item set to "Ready") | Same as 3, updating the Notion item with the post status |
| 5 | WordPress post published → posts | WordPress (new post) / webhook | Title, excerpt, link and featured image (**Media → Add From URL**) |
| 6 | Shopify new product → posts | Shopify Trigger (product created) | Product name, price, link and first image; queue on X and LinkedIn |
| 7 | GitHub release → changelog post | GitHub Trigger (release published) | AI turns release notes into a short "what shipped" post or thread |
| 8 | Daily "what I built" from commits | Schedule + GitHub (commits of the day) | AI summarises the day's commits into one post in your voice; next posting slot (the "build in public" wedge) |
| 9 | Product Hunt / launch day kit | Manual trigger + form | Schedules a series of launch posts across the day |
| 10 | Podcast episode → audiogram post | RSS (podcast feed) | Episode title + link; video from a link via **Add From URL** |
| 11 | Newsletter issue → thread | Email trigger (IMAP) or Beehiiv/Substack RSS | AI splits the issue into a thread with a link back |
| 12 | Failed post alerts | Schedule (every 15 min) | **Post → Get Many** status failed/missed → Slack or email; optional **Retry** |
| 13 | Weekly queue check | Schedule (Monday) | **Posting Slot → Get Open** for the week → email "you have N open slots" with an AI-drafted post per slot |
| 14 | AI social agent (chat) | Chat Trigger + AI Agent | SocialMCP as a tool: draft, check length, schedule, list what's planned |
| 15 | Image folder → posts | Google Drive Trigger (new file in a folder) | **Media → Upload** the file, AI writes the caption, next posting slot |

Order to build: 1, 3, 8, 14, 7, then the rest. Templates need the node to be verified first so they work
on n8n Cloud.
