# n8n-nodes-socialmcp

Post and schedule to X (Twitter), LinkedIn and every network [SocialMCP](https://getsocialmcp.com) supports, straight
from your n8n workflows. **No developer app and no API keys for each network**: connect your accounts in
SocialMCP once, paste one SocialMCP API key into n8n, and post.

- Post now, schedule for a date, or add to your queue (the next open **posting slot** of each account).
- Single posts and threads, with images and videos.
- A network's own version of the post (say, a longer LinkedIn text next to an X thread).
- SocialMCP checks the length for every network before it accepts a post, so a too-long post fails in n8n
  with a clear message instead of failing later on the network.
- Safe to retry: every post carries an idempotency key, so n8n's **Retry On Fail** never posts twice
  ([details](#retries-and-the-idempotency-key)).
- **SocialMCP Trigger** starts a workflow when a post goes live, partly goes live, fails or is missed.
- Works as a tool for n8n's **AI Agent**.

[Installation](#installation) · [Credentials](#credentials) · [Operations](#operations) ·
[Usage](#usage) · [Example workflows](#example-workflows) · [Compatibility](#compatibility) ·
[Resources](#resources)

## Installation

In n8n, open **Settings → Community Nodes → Install**, enter `n8n-nodes-socialmcp` and confirm. On n8n
Cloud, search for **SocialMCP** in the nodes panel.

See n8n's [community nodes installation guide](https://docs.n8n.io/integrations/community-nodes/installation/)
for self-hosted setups.

## Credentials

1. Sign up at [getsocialmcp.com](https://getsocialmcp.com) (start free, no card needed) and connect your X,
   LinkedIn or other accounts.
2. Create an API key in **Settings → Developers**:
   [getsocialmcp.com/app/settings?section=developers](https://getsocialmcp.com/app/settings?section=developers).
3. In n8n, create a **SocialMCP API** credential and paste the key. Leave **Base URL** as it is.

n8n checks the key when you save the credential.

## Operations

| Resource | Operations |
|---|---|
| **Post** | Create (post now, schedule, or next posting slot; a post, a thread or an X Article), Get, Get Many (status, date and Updated Since filters, Return All), Update, Cancel, Retry, Delete (optionally also from the networks) |
| **Media** | Upload (image or video from a binary field), Add From URL |
| **Account** | Get Many (your connected accounts) |
| **Network** | Get Many (networks you can post to, with their character, thread and image limits) |
| **Posting Slot** | Get Open (free slots in a date range), Get Next (where a new post would go) |

**SocialMCP Trigger** (a polling trigger): starts the workflow when a post is published, partly published,
fails or is missed. [More below](#socialmcp-trigger).

Accounts, networks and posts are picked from dropdowns, or set by ID with an expression.

## Usage

### Post to X and LinkedIn

**Post → Create**, Content **Single Post**, Text `{{ $json.title }} {{ $json.link }}`, Post To
**Networks** → X and LinkedIn, When **Post Now**.

### Add to your queue

Set **When** to **Next Posting Slot**. Each account's post goes into its next free posting slot (set
your slots in SocialMCP). Use **Posting Slot → Get Next** first to see where it would land.

### Threads

Content **Thread** lets you type the parts. **Thread From a List** takes the parts from an expression,
for example the output of an AI step: `{{ $json.parts }}` where `parts` is `["First", "Second"]` or
`[{ "text": "First", "mediaIds": ["med_..."] }]`. Networks without threads (like LinkedIn) get the parts
as one post, or set a **Network Version** for them under Additional Fields.

### X Articles

Content **X Article** publishes a long-form post on X: a **Title** and a **Text** written in Markdown
(headings, bold, lists, quotes, code blocks, tables), for example the output of an AI step:
`{{ $json.markdown }}`. Add a cover under Additional Fields → **Article Cover Media ID** (an `id` from
**Media → Upload**). Articles go to X only, on accounts with X Premium, so set Post To → Networks → X.

### Images and videos

Put **Media → Upload** after a node that outputs a file (HTTP Request, Google Drive, Read Files…). It
returns a media `id`; use it in **Media IDs** on the Create step, for example `{{ $json.id }}`. Images (JPG,
PNG, WebP, GIF) up to 5 MB, videos (MP4, MOV) up to 1 GB; large videos are sent in parts. **Add From URL**
takes a public link instead (Dropbox and Google Drive share links work).

### SocialMCP Trigger

Choose the outcomes under **Trigger On** and how often n8n checks. Each check asks SocialMCP for the posts
that changed since the last one, so a post that fails after SocialMCP's own retries, or finishes on its
last network after later posts went out, still starts the workflow, and no post starts it twice. It starts
watching when you activate the workflow; testing the node in the editor shows your latest matching post.
Use it to share a post's links once it's live, or to get a message when one fails.

To catch up from your own code or a schedule instead, use **Post → Get Many** with **Updated Since** set to
the **Updated At** of the last post you handled.

### Errors

SocialMCP's error message is shown in n8n, with its `code` (for example `too_long` with the length and the
limit). A posting limit (HTTP 429) is never retried, because trying again won't change it; pick a later
time or the next posting slot instead. Turn on **Continue On Fail** to route failed items onward.

### Retries and the idempotency key

Each item gets an idempotency key from its execution, so **Retry On Fail** (and the node's own retries
when SocialMCP is briefly unreachable) returns the post already made instead of posting again. Retrying a
whole failed execution from the **Executions** list is a new execution with new keys: items posted before
the failure are posted again. If you retry executions that way, set **Idempotency Key** (under Additional
Fields) to something unique to each post, such as an RSS item's `guid` or a sheet row ID. A key is used
once: sending it again returns the first post, even if that post was canceled or failed.

### AI Agent

Connect the node to an AI Agent as a tool. The agent can draft and schedule posts, check open posting
slots and list what's planned.

## Example workflows

- [`examples/rss-to-x-and-linkedin.json`](examples/rss-to-x-and-linkedin.json): new blog posts from an RSS
  feed go into your queue on X and LinkedIn.
- [`examples/schedule-and-cancel.json`](examples/schedule-and-cancel.json): schedules a post a month out,
  lists it, then cancels and deletes it. Handy to try your setup without posting anything.

Import them in n8n with **Workflows → Import from File**, then pick your SocialMCP credential.

## Compatibility

Built and tested with n8n 2.49 (`n8nNodesApiVersion` 1).

## Common questions

**Do I need my own X or LinkedIn developer app?**
No. You connect your accounts in [SocialMCP](https://getsocialmcp.com) once, with each network's normal sign-in, and the node posts to all of them with one SocialMCP API key. No developer accounts, app reviews or tokens to refresh.

**Which networks can I post to?**
X (Twitter), LinkedIn and Bluesky today, with more on the way. The API's networks list gives each one's character limit, thread support and images per post.

**What if a post is too long for one network?**
SocialMCP checks every part against each network's limits before it accepts the post, and the error says which network and part, and by how much. A post written in parts goes out as a thread where the network has threads, and as one post where it doesn't.

**Can I see or change a post before it goes out?**
Yes. Scheduled posts appear on your SocialMCP calendar, where you can edit, reschedule or cancel them, and the node can do the same from n8n.

**Is it free?**
You can start free, no card needed. Paid plans are on the [pricing page](https://getsocialmcp.com/pricing).

**Can an AI agent post for me instead?**
Yes. Claude, ChatGPT, Cursor and other agents connect to the same account through the [SocialMCP MCP server](https://getsocialmcp.com/docs/mcp), so posts from your agent and from n8n land on one calendar.

## Also available

[Node.js](https://github.com/socialmcp/socialmcp-node) · [Python](https://github.com/socialmcp/socialmcp-python) · [Go](https://github.com/socialmcp/socialmcp-go) · [PHP](https://github.com/socialmcp/socialmcp-php) · [Ruby](https://github.com/socialmcp/socialmcp-ruby) · [Java](https://github.com/socialmcp/socialmcp-java) · [.NET](https://github.com/socialmcp/socialmcp-dotnet) · [Rust](https://github.com/socialmcp/socialmcp-rust) · [CLI](https://github.com/socialmcp/socialmcp-cli) · [Make](https://github.com/socialmcp/socialmcp-make) · [MCP server for AI agents](https://getsocialmcp.com/docs/mcp)

## Resources

- [SocialMCP website](https://getsocialmcp.com)
- [SocialMCP API docs](https://getsocialmcp.com/docs/api)
- [n8n community nodes documentation](https://docs.n8n.io/integrations/#community-nodes)

## Development

```sh
npm install
npm run lint        # n8n's community node rules (the same checks n8n runs before verifying)
npm test            # runs the node's execute() against a local fake SocialMCP API
npm run dev         # n8n with this node loaded, rebuilt on change
```

`npm run test:e2e` runs `examples/schedule-and-cancel.json` and `test/e2e/media.json` in a real n8n
(installed in `.n8n-e2e`, Node 24) against the SocialMCP API in `SOCIALMCP_TEST_BASE_URL` with
`SOCIALMCP_TEST_API_KEY`. It schedules a post a month out and deletes it: nothing is published.

## License

[MIT](LICENSE)
