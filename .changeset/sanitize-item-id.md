---
'redoc': patch
---

Fixed an issue where operations whose `operationId` contained `#` had broken URLs. Links that were shared with `#` in the URL still open the operation.
