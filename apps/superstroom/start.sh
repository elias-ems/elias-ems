#!/bin/sh
set -eu
mkdir -p /data/superstroom
chown node:node /data/superstroom
exec su-exec node node server.js
