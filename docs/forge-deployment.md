# VVVion Forge: first release and publishing

Forge lives in chat history. The editor keeps state only in the current tab and account. It does not run commands, install packages, visit URLs, attach external tools, access the VVVion Disk, or deploy. Model requests use the signed-in builtin chat authentication, entitlement, rate and quota gates. Only the prompt and current Forge files are submitted to the selected VVVion provider; no other conversation or account files are attached. Do not paste credentials.

The built-in static preview renders a small HTML tag allowlist and styles.css, strips navigation, forms, active content and URL attributes, and uses a sandboxed no-network iframe. Download project JSON for source round trips, or the sanitized standalone index.html to publish a static page.

## Model access

Every model starts disabled for Forge. In Admin → Models, turn on **Allow in VVVion Forge** on each saved chat model you choose. The switch saves immediately and does not affect ordinary chat, the public model API, or Premium rules. Opening Forge refreshes the list. The server rejects a direct request for a disabled, unknown or service model before contacting a provider. If no usable model is enabled, manual editing, preview and export remain available.

## Recommended next step: managed static publishing

For the manual pilot use a fresh folder containing only the exported `index.html` and a new Layero project on its own hostname. [Layero CLI](https://docs.layero.ru/cli/deploy) supports folder deployments without Git; run `npx layero@latest deploy --dry-run` first. A real deployment to a project without Git replaces its main URL, so do not reuse a live project or vvvion.space. Check access from target networks before committing to the host.

For a built-in Publish button, start with an adapter to a separate static hosting account (for example [Cloudflare Workers Static Assets](https://developers.cloudflare.com/workers/static-assets/direct-upload/) without user-supplied Worker code) with an isolated origin on a different registrable domain from vvvion.space. Build no user-supplied code for this static phase. Publish only the same sanitized bytes as the HTML export, with server-generated artifact hashes and an explicit confirmation. A production implementation must enforce ownership, role and quotas on the server, retain version records, support unpublish/rollback, and return the exact live preview URL after verification.

Connection requires an account/project, a least-privilege server-only credential scoped to publishing artifacts, a separate hosting domain (or the provider's isolated preview host), and a plan for per-account quotas and abuse/reporting. Tokens never enter Forge transcripts or project files. Preview and publish should be separate actions; the app's site, Caddy config, and Oracle deployment do not participate.

For dynamic web apps add a different integration later: ephemeral hardened build workers, explicit commands with wall-clock/CPU/memory limits, default-deny egress, no user or deployment secrets in the worker, and reproducible build logs. Workers must not reach the Oracle host, private addresses, metadata endpoint, Docker socket, or the provider credential. Release only a reviewed signed artifact to an isolated runtime; never hand shell access to the chat model.
