# M365 Copilot Proxy Docker wrapper

Docker packaging for:

https://github.com/cramt/m365-copilot-proxy

The upstream repository is fetched unmodified during CI and patched at build time with small, focused scripts under `patches/` (each verified by regression tests under `tests/`):

- `patches/citations.mjs` — captures Microsoft 365 `sourceAttributions` and optionally emits private citation metadata (`M365_EMIT_SOURCE_META`) so Open WebUI can render native citations.
- `patches/entity-links.mjs` — unwraps Microsoft 365 directory entity links (`[Name](https://www.office.com/search?...EntityRepresentationId=...)` → `Name`) in prose across streamed chunks while preserving code blocks and regular links.
- `patches/attachment-quota.mjs` — classifies semantic attachment-reading quota refusals into HTTP 429 cooldowns so LiteLLM can fail over cleanly to another account.

Image:

ghcr.io/andrekaufman/m365-copilot-proxy:latest
