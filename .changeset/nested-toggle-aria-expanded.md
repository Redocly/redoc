---
"redoc": patch
---

Added `aria-expanded` to the nested field toggle buttons so screen readers announce whether a field is expanded or collapsed. The toggle labels in GraphQL fields and server variables no longer switch between "Show" and "Hide" text, so the state is announced only once.
