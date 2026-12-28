#!/bin/bash
# Starts FieldDeal and stays until it is stopped (stop.sh, or Windows shutting down).
. /opt/fielddeal/common.sh
if is_ready; then say READY; exit 0; fi
stop_all
mkdir -p /opt/fielddeal/log; chown fielddeal: /opt/fielddeal/log /opt/fielddeal/data
rm -f /opt/fielddeal/log/*.log /opt/fielddeal/log/status
exec runuser -u fielddeal -- /opt/fielddeal/run.sh
