#!/bin/sh
set -eu
umask 077
set -C
{
  echo 'TAG=local
PUBLIC_HOST=localhost
PORT_SUFFIX=:8443
NAMESPACE=pulse9local
S3_ENDPOINT=http://objects:9000
S3_BUCKET=pulse-local'
  for key in DB_PASSWORD DB_APP_PASSWORD REDIS_PASSWORD VECTOR_KEY JWT_SECRET KNOWLEDGE_SECRET S3_ACCESS_KEY S3_SECRET_KEY; do
    printf '%s=%s\n' "$key" "$(openssl rand -hex 24)"
  done
} > "${1:?new private env file required}"
