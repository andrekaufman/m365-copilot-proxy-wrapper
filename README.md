# M365 Copilot Proxy Docker wrapper

Docker packaging for:

https://github.com/cramt/m365-copilot-proxy

The upstream repository is fetched unmodified during CI and patched at build time with small, focused scripts under `patches/` (each verified by regression tests under `tests/`):

- `patches/citations.mjs` — captures Microsoft 365 `sourceAttributions` and optionally emits private citation metadata (`M365_EMIT_SOURCE_META`) so Open WebUI can render native citations.
- `patches/entity-links.mjs` — unwraps Microsoft 365 directory entity links (`[Name](https://www.office.com/search?...EntityRepresentationId=...)` → `Name`) in prose across streamed chunks while preserving code blocks and regular links.
- `patches/attachment-quota.mjs` — classifies semantic attachment-reading quota refusals into HTTP 429 cooldowns so LiteLLM can fail over cleanly to another account.
- `patches/login-offscreen-email.mjs` — excludes Microsoft's off-screen hidden duplicate `input[name="loginfmt"]` (`.moveOffScreen` / `[aria-hidden="true"]`) so direct password re-auth proceeds straight to password + TOTP instead of timing out behind the footer.
- `patches/login-skip-proofup.mjs` — dismisses Microsoft's optional post-MFA "Let's keep your account secure" proof-up prompt (`#skipMfaRegistrationLink`, e.g. "Inte nu" / "Not now") before waiting on "Stay signed in?".

Image:

ghcr.io/andrekaufman/m365-copilot-proxy:latest
