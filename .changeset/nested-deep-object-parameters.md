---
"redoc": patch
---

Fixed an issue where nested objects of `deepObject` parameters and form fields were written as JSON instead of nested brackets, such as `filter[category][name]=value`.
