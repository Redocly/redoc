---
'redoc': patch
---

Fixed AsyncAPI schemas in Avro format that showed `null` for `fixed` types and for types referenced by their full name, and repeated a field's description and default on other fields of the same type.
