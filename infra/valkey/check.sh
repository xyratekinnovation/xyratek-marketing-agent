#!/bin/sh
# Confirms Valkey answers with the configured password. Run with: pnpm infra:check
set -e
printf 'valkey '
valkey-cli -a "$REDIS_PASSWORD" --no-auth-warning ping
printf 'valkey version '
valkey-cli -a "$REDIS_PASSWORD" --no-auth-warning info server | grep '^valkey_version' | cut -d: -f2
