#!/bin/sh
# Uploads dist/unsee-chrome.zip to Microsoft Edge Add-ons and submits it for review.
# Uses the Edge Add-ons API v1.1. Needs EDGE_PRODUCT_ID, EDGE_CLIENT_ID and EDGE_API_KEY
# (Partner Center > Microsoft Edge > Publish API). Requires curl and jq.
set -eu
api="https://api.addons.microsoftedge.microsoft.com/v1/products/$EDGE_PRODUCT_ID/submissions"

request() {
  curl -sS --fail-with-body -H "Authorization: ApiKey $EDGE_API_KEY" -H "X-ClientID: $EDGE_CLIENT_ID" "$@"
}

# start <curl args...>: send a request answered with 202 + Location header; print the operation id
start() {
  request -D - -o /dev/null "$@" | tr -d '\r' | awk 'tolower($1) == "location:" { print $2 }' | sed 's#.*/##'
}

# wait_for <operation url>: poll until the operation succeeds; fail with the API's message otherwise
wait_for() {
  for _ in $(seq 60); do
    body=$(request "$1")
    case "$(printf '%s' "$body" | jq -r .status)" in
      Succeeded) return 0 ;;
      InProgress) sleep 10 ;;
      *) printf '%s\n' "$body" >&2; return 1 ;;
    esac
  done
  echo "Timed out waiting for $1" >&2
  return 1
}

echo "Uploading package to Edge Add-ons..."
op=$(start -X POST -H 'Content-Type: application/zip' --data-binary @dist/unsee-chrome.zip "$api/draft/package")
wait_for "$api/draft/package/operations/$op"

echo "Submitting for certification..."
op=$(start -X POST -H 'Content-Type: application/json' -d '{"notes":"Automated release from GitHub Actions."}' "$api")
wait_for "$api/operations/$op"

echo "Submitted to Edge Add-ons. Microsoft reviews it before it goes live (up to 7 business days)."
