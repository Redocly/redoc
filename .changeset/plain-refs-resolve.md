---
'redoc': patch
---

Fixed an issue where operations, parameters, responses and other objects were missing, and schemas were shown as `any`, when the `$ref` to them was percent-encoded, such as `#/paths/~1orders~1%7Bid%7D`.
