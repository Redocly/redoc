---
"redoc": minor
---

Made scroll-spy menu highlights, URL updates, and top/landing navigation obey scrolling inside an outer container, and added a `scrollContainer` option (CSS selector, element, or resolver) to specify the scrolling context explicitly (switchable after mount without re-running spec builds). Without an explicit `scrollContainer` option, Redoc auto-detects the nearest container that actually overflows and falls back to `window`.
