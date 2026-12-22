#!/usr/bin/env bash
# Deploys the push-notification server code (functions/) and the security rules to Firebase.
# Made for Google Cloud Shell (shell.cloud.google.com), signed in as the project's owner:
#
#   git clone https://github.com/js-tosh/Claude-TickTick.git && cd Claude-TickTick && bash scripts/deploy-push.sh
#
# Safe to run again (for example after the server code changes).
set -euo pipefail
cd "$(dirname "$0")/.."
PROJECT="${PROJECT:-just-task-it-87482}"

echo "== Project: $PROJECT"
gcloud config set project "$PROJECT" >/dev/null 2>&1 || true

# The function has to run where the database is (a Firebase rule for database triggers).
LOCATION="$(gcloud firestore databases describe --database='(default)' --project "$PROJECT" --format='value(locationId)' 2>/dev/null || true)"
case "$LOCATION" in
  nam5 | '') REGION=us-central1 ;;
  eur3) REGION=europe-west1 ;;
  *) REGION="$LOCATION" ;;
esac
echo "== Database location: ${LOCATION:-unknown} -> functions region: $REGION"
echo "TASKS_REGION=$REGION" > functions/.env

echo "== Installing the server code's packages"
(cd functions && npm ci --no-audit --no-fund)

FIREBASE="npx --yes firebase-tools@15.38.1"
if ! $FIREBASE projects:list >/dev/null 2>&1; then
  echo "== Sign in to Firebase (follow the link, then paste the code back here)"
  $FIREBASE login --no-localhost
fi

echo "== Deploying (the first time takes a few minutes)"
if ! $FIREBASE deploy --only functions,firestore:rules --project "$PROJECT" --force; then
  # The very first deploy sets up Google's permissions, which can take a minute or two to apply.
  echo "== First try did not finish; waiting 2 minutes and trying once more"
  sleep 120
  $FIREBASE deploy --only functions,firestore:rules --project "$PROJECT" --force
fi

echo
echo "Done. Push notifications are on."
