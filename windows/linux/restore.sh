#!/bin/bash
# Puts back a file backup.sh made, read from its input. What was here is kept until the new one is in.
. /opt/fielddeal/common.sh
stop_all
rm -rf /opt/fielddeal/incoming; mkdir /opt/fielddeal/incoming
gzip -dc | tar -C /opt/fielddeal/incoming -xf -
if [ "${PIPESTATUS[*]}" != "0 0" ] || [ ! -f incoming/data/secrets ] || [ ! -f incoming/data/db/PG_VERSION ]; then
  rm -rf /opt/fielddeal/incoming; echo "NOT A BACKUP"; exit 1
fi
if [ "$(printf '%s\n' "$(cat incoming/version)" "$(cat version)" | sort -V | tail -1)" != "$(cat version)" ]; then
  rm -rf /opt/fielddeal/incoming; echo "NEWER VERSION"; exit 1
fi
rm -rf /opt/fielddeal/data.old
mv data data.old && mv incoming/data data && rm -rf /opt/fielddeal/incoming /opt/fielddeal/data.old
chown -R fielddeal: data; sync; echo RESTORED
