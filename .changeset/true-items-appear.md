---
'redoc': patch
---

Fixed an issue where a `$ref` through an array was not resolved: a parameter such as `#/paths/~1orders/get/parameters/0` was missing, and a schema such as `#/components/schemas/Order/allOf/0` was shown as `any`.
