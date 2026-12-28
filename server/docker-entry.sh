#!/bin/sh
# Starts as root only to hand the data folder to the ordinary "node" user, then runs the server as that user, who can't
# change the program, install anything or gain more rights. Files written by older versions (as root) are handed over once.
set -e
if [ "$(id -u)" = "0" ]; then
  find "${QC_DATA_DIR:-/data}" ! -user node -exec chown -h node:node {} +
  exec setpriv --reuid=node --regid=node --init-groups --no-new-privs --bounding-set=-all --inh-caps=-all env HOME=/home/node "$@"
fi
exec "$@"
