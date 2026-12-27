#!/bin/sh
# A Railway volume belongs to root: hand it over, then run as an ordinary user.
set -eu
if [ "$(id -u)" = 0 ]; then
  chown -R 1001 /data
  exec setpriv --reuid=1001 --regid=1001 --clear-groups env HOME=/data python /opt/finder/finder.py
fi
exec python /opt/finder/finder.py
