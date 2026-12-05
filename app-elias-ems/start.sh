#!/bin/sh
set -eu
mkdir -p /data/elias-ems
chown node:node /data/elias-ems
exec su-exec node node server.mjs
