#!/bin/bash
# Puts a newer FieldDeal in, read from its input (the installer's package), and leaves the business's data alone.
. /opt/fielddeal/common.sh
stop_all
cd /
rm -rf /opt/fielddeal.new; mkdir /opt/fielddeal.new
gzip -dc | tar -C /opt/fielddeal.new --strip-components=3 --exclude='./opt/fielddeal/data' -xf - ./opt/fielddeal
if [ "${PIPESTATUS[*]}" != "0 0" ] || [ ! -f /opt/fielddeal.new/version ]; then
  rm -rf /opt/fielddeal.new; echo "UPDATE FAILED"; exit 1
fi
rm -rf /opt/fielddeal.old
mv /opt/fielddeal/data /opt/fielddeal.new/data && mv /opt/fielddeal /opt/fielddeal.old && mv /opt/fielddeal.new /opt/fielddeal
rm -rf /opt/fielddeal.old; sync; echo UPDATED
