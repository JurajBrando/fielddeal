#!/bin/bash
# Writes everything (database, files, this computer's keys) as one file to its output. FieldDeal is stopped for that.
. /opt/fielddeal/common.sh
stop_all >&2
[ -f data/secrets ] || { echo "Nothing to back up yet." >&2; exit 1; }
tar -C /opt/fielddeal -cf - --exclude=data/db/postmaster.pid data version | gzip -1
[ "${PIPESTATUS[*]}" = "0 0" ]
