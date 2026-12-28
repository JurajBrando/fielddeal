#!/bin/bash
# One line for the Windows side: READY, FAILED, or what it is doing.
. /opt/fielddeal/common.sh
s=$(cat $L/status 2>/dev/null)
[ "$s" != READY ] || is_ready || s="Starting again..."
echo "${s:-STOPPED}"
