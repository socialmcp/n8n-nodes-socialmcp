# Publishing and getting the node verified

What you (the founder) need to do to get `n8n-nodes-socialmcp` on npm and verified by n8n, so it shows up
in the n8n nodes panel, including on n8n Cloud. Everything in the code is ready; these steps need your
accounts.

## Why it matters

Unverified community nodes only work on self-hosted n8n, and users install them by typing the package name.
**Verified** nodes appear in the nodes panel search for everyone, including n8n Cloud, with one-click
install. That is the goal.

## 1. GitHub repository

1. Create the public repo `socialmcp/n8n-nodes-socialmcp` (the `repository` URL in `package.json` and the
   documentation links in `nodes/SocialMcp/SocialMcp.node.json` point there).
2. Push this folder: `git remote add origin git@github.com:socialmcp/n8n-nodes-socialmcp.git && git push -u origin main`.
3. Check the **CI** workflow goes green (lint, typecheck, build, tests on Node 22 and 24).

n8n checks that the npm package's repository link works, that the repo is public, and that the author
matches between npm and GitHub. `package.json` says author **SocialMCP <hello@getsocialmcp.com>**.

## 2. npm account

1. Create (or use) an npm account, ideally an npm organisation or user called `socialmcp`, with 2FA on.
   The package name `n8n-nodes-socialmcp` is unscoped, so any account can own it; check it's still free
   with `npm view n8n-nodes-socialmcp` (a 404 means free).
2. Since May 1, 2026 n8n only verifies nodes **published from GitHub Actions with a provenance
   statement**. Never publish from your laptop (`prepublishOnly` runs `n8n-node prerelease`, which blocks
   that anyway).

## 3. First publish (creates the package on npm)

npm's trusted publishing (tokenless) can only be set up on a package that already exists, so the very
first version goes out with a short-lived token, still from GitHub Actions and still with provenance:

1. npmjs.com → Access Tokens → **Generate New Token → Granular Access Token**: read and write, all
   packages (the package doesn't exist yet), expiry 7 days.
2. GitHub repo → Settings → Secrets and variables → Actions → **New repository secret** `NPM_TOKEN`.
3. Release from your machine: `npm run release` (lints, builds, asks for the version: choose **0.1.0**
   without bumping if asked, or keep it as is; updates the changelog, commits, tags `0.1.0` and pushes).
   The tag starts `.github/workflows/publish.yml`, which publishes with `--provenance`. Tags have no `v`
   prefix (n8n's convention); the workflow matches `*.*.*`.
4. Check on npmjs.com that the package page shows the green **Provenance** badge.

## 4. Switch to trusted publishing

1. npmjs.com → the package → **Settings → Trusted Publisher → GitHub Actions**: owner `socialmcp`,
   repository `n8n-nodes-socialmcp`, workflow `publish.yml`, environment empty.
2. Still on Settings → **Publishing access**: "Require two-factor authentication and disallow tokens".
3. Delete the `NPM_TOKEN` secret on GitHub and revoke the token on npm.

From then on every release is just `npm run release`.

## 5. Check it the way n8n will

```sh
npx @n8n/scan-community-package n8n-nodes-socialmcp
```

It must pass with no errors (it lints the published package). Locally, `npm run lint` passes with two
warnings: the node and credential use one icon file instead of separate light/dark files. The brand icon is
a filled gradient tile with a white octopus, which reads well on both themes, so a single file is
deliberate.

Then install it on a self-hosted n8n (Settings → Community Nodes → Install → `n8n-nodes-socialmcp`), add a
SocialMCP API credential, and run `examples/schedule-and-cancel.json`.

## 6. Submit for verification

1. Sign in at the **n8n Creator Portal**: [creators.n8n.io/nodes](https://creators.n8n.io/nodes) (create
   an account with hello@getsocialmcp.com; use the same identity as the GitHub org if asked).
2. Submit `n8n-nodes-socialmcp` with:
   - Description: "Post and schedule to X, LinkedIn and more from n8n, without your own developer app or
     API keys for each network. Add to your queue, threads, images and video, per-network versions."
   - Docs: the GitHub README. API docs: https://getsocialmcp.com/docs/api
   - A test account: reviewers need to try it. Give them a SocialMCP login with a connected test account
     and an API key in the submission notes, not in the repo. (The getsocialmcp repo mentions a
     `reviewer@getsocialmcp.com` user; if that's a review login you already keep, reuse it.)
3. n8n emails you as the review moves along.

### What reviewers check

- Package: name starts with `n8n-nodes-`, keyword `n8n-community-node-package`, MIT, `n8n` section lists
  the built node and credential, **no runtime dependencies** (we have none), published with provenance
  from GitHub Actions, npm repo link matches the public GitHub repo, same author on both.
- Code: TypeScript, passes `@n8n/scan-community-package` (the same lint rules `npm run lint` runs), uses
  n8n's HTTP helpers with the credential (`httpRequestWithAuthentication`), no environment variables or
  file access, no restricted globals (`setTimeout`, `process`…), proper `NodeApiError` /
  `NodeOperationError` errors, `continueOnFail` support, `pairedItem` on every output item.
- One service per package (✓), not duplicating an existing node (there's no SocialMCP node), no logic or
  flow-control nodes (✓).
- UX: Resource → Operation pattern, standard operation names (Create, Get, Get Many, Update, Delete),
  Return All + Limit on Get Many, dropdowns or resource locators for IDs, Title Case labels, sentence
  case descriptions, booleans described with "Whether…", English only, password field for the API key,
  a credential test.
- Docs: README with install, credentials, operations, usage and example workflows (✓).
- They may reject nodes that compete with n8n's paid features; social posting doesn't.

### Timeline

- Review: **up to four weeks** per n8n's docs. Plan for a round of change requests.
- n8n fetches the package from npm for the final check, so the version you submit must already be
  published (with provenance).
- Every later version must also be published from GitHub Actions with provenance.

## After it's verified

Build the templates in `docs/templates-plan.md` and submit them through the same Creator Portal.
