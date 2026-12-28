#!/bin/bash
# pack.sh <system folder> <out.tar.gz>: the Linux system with FieldDeal in it, as "wsl --import" takes it
set -e
tar -C "$1" --numeric-owner -cf - --exclude='./proc/*' --exclude='./sys/*' --exclude='./dev/*' --exclude='./run/*' --exclude='./tmp/*' --exclude='./var/cache/apt/*' --exclude='./var/lib/apt/lists/*' --exclude='./var/log/*' --exclude=./etc/resolv.conf \
  --exclude='./opt/fielddeal/log/*' --exclude=./opt/fielddeal/erp/odoo-trimmed --exclude=./opt/fielddeal/b2b-setup --exclude=./opt/fielddeal/make-db.sh --exclude=./opt/fielddeal/slim.sh --exclude=./opt/fielddeal/setup.sh --exclude=./opt/fielddeal/boot.sql . | pigz -9 >"$2"
