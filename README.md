# M365 Copilot Proxy Docker wrapper

Docker packaging for:

https://github.com/cramt/m365-copilot-proxy

The upstream repository is fetched unmodified during CI.

A small build-time patch in `patch-citations.mjs` exposes Microsoft
365 source-attribution metadata so Open WebUI can render native citations.

No credentials are stored in this repository.

Image:

ghcr.io/andrekaufman/m365-copilot-proxy:latest
