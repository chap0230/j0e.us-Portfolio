#!/usr/bin/env bash
#
# scripts/setup-admin-user.sh
#
# Bootstraps the single admin user in the Cognito user pool created by
# `<NamePrefix>ApiStack` (default `example-admin-pool`).  Required because
# `selfSignUpEnabled: false` blocks the public sign-up flow.
#
# After this script runs the operator should:
#   1. Sign in to the admin UI with the username + password set here.
#   2. Enrol a TOTP authenticator app (Authy, 1Password, Google
#      Authenticator, etc.) from the AWS Cognito console under
#      "Sign-in experience → MFA" or via `aws cognito-idp
#      associate-software-token`.  The user pool is configured with
#      MFA OPTIONAL (audit B-10) so initial sign-in does NOT require
#      TOTP, but enrolling immediately is strongly recommended.
#
# Usage:
#   SITE_ADMIN_USERNAME=joe \
#   SITE_ADMIN_EMAIL=joe@example.com \
#   ./scripts/setup-admin-user.sh
#
# The password is read interactively (so it does not land in shell
# history or `ps -ef`).  To pass it non-interactively (e.g. from a CI
# secrets manager) set `SITE_ADMIN_PASSWORD` before running — but be aware
# that env-passed passwords are recorded in `~/.bash_history` and visible
# briefly in `ps`.  Audit B-20.
#
# Required env vars:
#   SITE_ADMIN_USERNAME  — Cognito username (e.g. "joe")
#   SITE_ADMIN_EMAIL     — verified email address
#
# Optional env vars:
#   SITE_ADMIN_PASSWORD  — admin password (read interactively if missing)
#   AWS_REGION          — defaults to `aws configure get region`
#   USER_POOL_NAME      — defaults to `<NAME_PREFIX>-admin-pool`
#   NAME_PREFIX         — defaults to `example`
#   USER_POOL_ID        — overrides the discovery lookup entirely
#
# Prerequisites: AWS CLI v2, admin-level credentials with
# `cognito-idp:AdminCreateUser` and `cognito-idp:AdminSetUserPassword`.

set -euo pipefail

require_var() {
  local name="$1"
  if [[ -z "${!name:-}" ]]; then
    echo "ERROR: $name is required (see header comment for usage)" >&2
    exit 64
  fi
}

require_var SITE_ADMIN_USERNAME
require_var SITE_ADMIN_EMAIL

# Read the password interactively when not provided via env (audit B-20).
if [[ -z "${SITE_ADMIN_PASSWORD:-}" ]]; then
  echo "Set a permanent password for ${SITE_ADMIN_USERNAME}."
  echo "Cognito requires: 12+ chars, upper, lower, digit, symbol."
  read -srp "Admin password: " SITE_ADMIN_PASSWORD
  echo
  read -srp "Confirm password: " SITE_ADMIN_PASSWORD_CONFIRM
  echo
  if [[ "$SITE_ADMIN_PASSWORD" != "$SITE_ADMIN_PASSWORD_CONFIRM" ]]; then
    echo "ERROR: passwords do not match" >&2
    exit 64
  fi
  unset SITE_ADMIN_PASSWORD_CONFIRM
fi

NAME_PREFIX="${NAME_PREFIX:-example}"
USER_POOL_NAME="${USER_POOL_NAME:-${NAME_PREFIX}-admin-pool}"

REGION="${AWS_REGION:-$(aws configure get region 2>/dev/null || true)}"
if [[ -z "$REGION" ]]; then
  echo "ERROR: AWS_REGION is not set and aws CLI has no default region" >&2
  exit 64
fi

# Discover the user pool ID by name unless one was passed in.
if [[ -z "${USER_POOL_ID:-}" ]]; then
  USER_POOL_ID="$(aws cognito-idp list-user-pools \
    --max-results 60 \
    --region "$REGION" \
    --query "UserPools[?Name=='${USER_POOL_NAME}'].Id | [0]" \
    --output text)"
  if [[ "$USER_POOL_ID" == "None" || -z "$USER_POOL_ID" ]]; then
    echo "ERROR: could not find Cognito user pool named ${USER_POOL_NAME} in $REGION" >&2
    echo "       Set USER_POOL_NAME or USER_POOL_ID explicitly to override." >&2
    exit 1
  fi
fi

echo "Using user pool: $USER_POOL_ID ($REGION)"

# 1. Create the user. MessageAction=SUPPRESS prevents Cognito from sending
#    the auto-generated invitation email; we set the password ourselves.
aws cognito-idp admin-create-user \
  --region "$REGION" \
  --user-pool-id "$USER_POOL_ID" \
  --username "$SITE_ADMIN_USERNAME" \
  --user-attributes \
    "Name=email,Value=$SITE_ADMIN_EMAIL" \
    "Name=email_verified,Value=true" \
  --message-action SUPPRESS

# 2. Set a permanent password so the user can sign in immediately.
aws cognito-idp admin-set-user-password \
  --region "$REGION" \
  --user-pool-id "$USER_POOL_ID" \
  --username "$SITE_ADMIN_USERNAME" \
  --password "$SITE_ADMIN_PASSWORD" \
  --permanent

# Don't leave the password sitting in the env after this script exits.
unset SITE_ADMIN_PASSWORD

cat <<EOF

Admin user created.

Next steps:
  1. Navigate to the Admin UI sign-in page (https://<your-domain>/admin).
  2. Sign in with username '$SITE_ADMIN_USERNAME' and the password you set.
  3. (Recommended) Enrol a TOTP authenticator: AWS console → Cognito →
     <user pool> → "Users" → ${SITE_ADMIN_USERNAME} → "Multi-factor
     authentication" → "Activate MFA".

If you need to reset the password later, use:
  aws cognito-idp admin-set-user-password --user-pool-id $USER_POOL_ID \\
    --username $SITE_ADMIN_USERNAME --region $REGION \\
    --password '<new-password>' --permanent

EOF
