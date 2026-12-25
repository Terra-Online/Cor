# Cor Admin

OEM moderation console for UGC audit.

## Local

```bash
pnpm install
pnpm dev
```

Local server: `http://localhost:5429`

Pages:

- Admin console: `http://localhost:5429/`
- Direct submission review: `http://localhost:5429/?submissionId=<submission-id>` (images and comments, independent of the queue's date range and current status)
- Atlos image report: `http://localhost:5429/report`
- User registration report: `http://localhost:5429/report/users`
- Translation report: `http://localhost:5429/report/translations`

Default API routing:

- Authentication -> `http://localhost:8787/auth/*`
- Moderation and upload data -> `localhost:5429/api/*` -> `http://127.0.0.1:8787/*`
- `https://admin.opendfieldmap.org` -> `https://api.opendfieldmap.org`

`pnpm preview` keeps `/api/*` pointed at `https://api.opendfieldmap.org` so a
production build can be checked against the production API locally.

Local overrides belong in `.env.development.local`; production builds must leave
`VITE_AUTH_API_BASE` and `VITE_DATA_API_BASE` unset so both resolve to
`https://api.opendfieldmap.org` on `admin.opendfieldmap.org`.

## Production

Deploy the SPA to Cloudflare Workers Static Assets and bind it only to:

```text
https://admin.opendfieldmap.org
```

Deploy:

```bash
pnpm build
pnpm exec wrangler deploy
```

Security constraints enforced in `wrangler.toml`:

- `workers_dev = false`
- `preview_urls = false`
- custom domain route: `admin.opendfieldmap.org`

Cloudflare Access policy:

- Application domain: `admin.opendfieldmap.org`
- Policy action: Allow
- Include: the administrator identity group used by the OEM team

The review console verifies the OEM session through Bayes. Reviewers and administrators can inspect pending submissions and their screenshots. The console displays each screenshot unblurred, labels its spoiler setting, and blocks approval until all images on the exact version have loaded. Archive, coverage, orphan image and AI tools require administrator access. Cloudflare Access protects the hostname, while Bayes enforces moderation permissions.

## Version-bound management

The inspector shows the latest submitted version (frontier), the currently public
version, review status, deletion facts and retained flags separately. Review and
disable bind the clicked frontier. Administrators can restore an author-deleted or
disabled submission from the inspector when its lifecycle version is available.
The snapshot's review status still determines public visibility after restoration.
Clear flags acts on the submission. Retained reports covers both comments and images across all dates, in
100-row pages; actions reset the list to its first page.

Open Activity, Report history or Versions in the inspector to page through retained
records. A review correction binds the selected snapshot's decision and review
version. Editing a comment or image caption, or reusing a historical snapshot,
appends a revision against the displayed frontier. After a conflict or an
uncertain write, the inspector reloads the records for inspection.

Approval requires the image for the inspected version to render in the inspector.
For bulk approval, open each selected item with an image and wait for it to load.
Use Retry image if the preview fails.

Bulk actions are independent requests. The UI waits for every outcome, refreshes
once and reports committed, unchanged, conflicted and failed requests. A conflict
requires inspecting the refreshed row and clicking again. A validation error is
shown as a contract mismatch; commands never fall back to legacy status payloads.

Local checks (no backend or browser required):

```sh
pnpm install --frozen-lockfile
pnpm test
pnpm lint
pnpm build
```

Vitest and jsdom mount the actual React pages and use the real HTTP client with an
isolated fetch transport. The optional Bayes `scripts/vitest.cor.config.ts` suite
loads this checkout via `COR_REPO_ROOT` and exercises the real authenticated
moderation routes and new-model test database. These checks do not contact a live
admin service or validate deployed Cloudflare Access/cookie configuration.

UGC deletion concurrency: disable commands send the row's `lifecycleVersion` as
`expectedLifecycleVersion`. This prevents a delayed command from deleting content
again after an administrator restored it. A missing version from an older backend
is treated as zero during rollout.
