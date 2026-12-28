# FieldDeal for Windows

`FieldDeal-Setup-<version>.exe` puts the whole of FieldDeal (field service, ERP, B2B, Management) on one Windows 10 or 11
computer, in WSL. Everything listens on that computer only, and it starts empty: the first person to sign up is the owner.

- **What it can't do on one computer:** nobody outside reaches it, so crews' phones, links sent to clients, card payments'
  confirmations and incoming calls need a server (the Railway button, or `docs/deploy.md`).
- **Updating:** run a newer setup program. It makes a backup in `Documents\FieldDeal Backups`, then leaves the data alone.
- **Backups:** Start menu → FieldDeal → Back up FieldDeal, and Restore a backup. One file with everything in it.

## How it's made

| File | What it is |
| --- | --- |
| `linux/run.sh` | Starts the database, sign-in, files, field service, the ERP, the lead finder and B2B. At the first start it makes this computer's own passwords |
| `linux/start.sh`, `stop.sh`, `status.sh`, `backup.sh`, `restore.sh`, `update.sh` | What the Windows side calls |
| `linux/make-db.sh`, `setup.sh`, `slim.sh`, `boot.sql` | While the package is made: the empty database, with the ERP and B2B set up in it |
| `app.nsi` | FieldDeal.exe: starts it, waits, opens the browser; `/stop`, `/backup`, `/restore`, `/quiet` |
| `setup.nsi`, `turn-on-wsl.cmd` | The setup program (NSIS 3) |
| `storage.mjs` | Keeps files in a folder, in place of Supabase Storage |

1. An Ubuntu 24.04 folder (`debootstrap`) with `wkhtmltopdf`, `curl`, `procps`, Python 3.13, Node 22 and Bun, and a user `fielddeal`.
2. In its `/opt/fielddeal`: `pg` (PostgreSQL 17, conda-forge), `bin` (GoTrue 2.197.0, PostgREST 16.4) and `migrations` (GoTrue's),
   `fsm` (`npm run build:server`, `dist/server`), `erp` (this repository's, and Odoo Community 19 in `erp/odoo`), `venv` (Odoo's
   requirements and `openupgradelib`), `sdr` (`b2b/agentsdr` built, `.next/standalone`), `b2b` (the finder, its Python packages and
   Chromium), `storage.mjs` bundled with `postgres`, the files in `linux/`, and `version`.
3. `make-db.sh` and `slim.sh` inside it, then `pack.sh <folder> fielddeal.tar.gz`.
4. `make.sh fielddeal.tar.gz <this repository> <version> FieldDeal-Setup-<version>.exe`. Add `parts` at the end for a small program with three data files beside it.
