---
'redoc': patch
---

Fixed generated GraphQL query samples for fields that return a union: the member's fields are now selected through an inline fragment, so the query is valid.
