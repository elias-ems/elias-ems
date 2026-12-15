#!/bin/sh
set -eu
mkdir -p /data/ems
chown node:node /data/ems
exec su-exec node node server.js
