---
"redoc": patch
---

Fixed an issue where Redoc on `blob:` and `data:` pages left every external `$ref` of an API description unresolved when it had a relative `$ref`.
