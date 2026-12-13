#!/usr/bin/env bash
# Shared by the nightly backup and restore jobs (.github/workflows/).
# Installs rclone and sets up three places it can reach, all from GitHub secrets:
#   supa:  the app's photo/video/recording storage in Supabase (S3 access keys)
#   b2:    the Backblaze B2 account
#   safe:  the B2 bucket, with every file locked (encrypted) using BACKUP_PASSWORD
# Nothing personal is printed: logs show only counts and ids.
set -euo pipefail

need=(SUPABASE_DB_URL SUPABASE_S3_REGION SUPABASE_S3_KEY_ID SUPABASE_S3_SECRET B2_KEY_ID B2_APP_KEY B2_BUCKET BACKUP_PASSWORD)
missing=()
for v in "${need[@]}"; do [ -n "${!v:-}" ] || missing+=("$v"); done
if [ ${#missing[@]} -eq ${#need[@]} ]; then
  echo "::notice::Backups are not set up yet (no backup secrets in GitHub). See docs/BACKUPS.md. Skipping."
  echo "skip=true" >> "$GITHUB_OUTPUT"
  exit 0
fi
if [ ${#missing[@]} -gt 0 ]; then
  echo "::error::These GitHub secrets are missing: ${missing[*]}. See docs/BACKUPS.md."
  exit 1
fi
echo "skip=false" >> "$GITHUB_OUTPUT"

if ! command -v rclone >/dev/null; then
  curl -fsSL https://rclone.org/install.sh | sudo bash >/dev/null
fi
rclone version | head -1

obscured=$(rclone obscure "$BACKUP_PASSWORD")
echo "::add-mask::$obscured"
{
  echo "RCLONE_CONFIG_SUPA_TYPE=s3"
  echo "RCLONE_CONFIG_SUPA_PROVIDER=Other"
  echo "RCLONE_CONFIG_SUPA_ENDPOINT=https://bnwoviixtfvqumvhoftt.storage.supabase.co/storage/v1/s3"
  echo "RCLONE_CONFIG_SUPA_REGION=$SUPABASE_S3_REGION"
  echo "RCLONE_CONFIG_SUPA_ACCESS_KEY_ID=$SUPABASE_S3_KEY_ID"
  echo "RCLONE_CONFIG_SUPA_SECRET_ACCESS_KEY=$SUPABASE_S3_SECRET"
  echo "RCLONE_CONFIG_SUPA_FORCE_PATH_STYLE=true"
  echo "RCLONE_CONFIG_B2_TYPE=b2"
  echo "RCLONE_CONFIG_B2_ACCOUNT=$B2_KEY_ID"
  echo "RCLONE_CONFIG_B2_KEY=$B2_APP_KEY"
  echo "RCLONE_CONFIG_SAFE_TYPE=crypt"
  echo "RCLONE_CONFIG_SAFE_REMOTE=b2:$B2_BUCKET"
  echo "RCLONE_CONFIG_SAFE_PASSWORD=$obscured"
  # File names are only entry and photo ids, so they stay readable (needed
  # to bring back one file). What is inside every file is encrypted.
  echo "RCLONE_CONFIG_SAFE_FILENAME_ENCRYPTION=off"
  echo "RCLONE_CONFIG_SAFE_DIRECTORY_NAME_ENCRYPTION=false"
} >> "$GITHUB_ENV"
