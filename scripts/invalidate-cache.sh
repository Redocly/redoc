#!/usr/bin/env bash

set -e                                      # exit on error

echo jsdelivr clearing cache
curl -i -X POST https://purge.jsdelivr.net/ \
 -H 'cache-control: no-cache' \
 -H 'content-type: application/json' \
 -d '{
      "path": [
        "npm/redoc@2/bundles/redoc.browser.lib.js",
        "npm/redoc@2/bundles/redoc.lib.js",
        "npm/redoc@2/bundles/redoc.standalone.js"
      ]
    }'

echo
echo start invalidate cloudfront

aws cloudfront create-invalidation --distribution-id $DISTRIBUTION --paths "/redoc/*"

echo Cache cleared successfully

exit 0