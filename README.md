# M365 Copilot Proxy Docker wrapper

Docker packaging for:

https://github.com/cramt/m365-copilot-proxy

A small patch applied during build time in `patch-citations.mjs` had to be written to expose Microsoft 365 source-attribution metadata. This makes is possible for Open WebUI to render native citations. 
The upstream repository is fetched completely unmodified during CI.

Image:

ghcr.io/andrekaufman/m365-copilot-proxy:latest
