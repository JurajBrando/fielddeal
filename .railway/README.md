# FieldDeal and FieldDeal ERP on Railway

One project, eight services, one database among them, from this repository. Three are public: `crewtavo` (FieldDeal), `erp` and `agentsdr` (B2B). The database (`db`) isn't.

1. Put this folder in the repository `railway.ts` names, and make an empty project on Railway (Hobby plan or above:
   the ERP needs more memory than the trial gives).
2. In this folder: `npm install`, `railway login`, `railway link`, `railway config plan`, `railway config apply`.
3. Set the values that are kept out of the repository, in each service's Variables. Long ones: `openssl rand -hex 32`.

| Service | Variable | Value |
|---|---|---|
| `db` | `POSTGRES_PASSWORD` | a long one |
| `crewtavo` | `JWT_SECRET`, `SUITE_SECRET`, `ERP_DB_PASSWORD`, `B2B_DB_PASSWORD` | a long one each |
| `agentsdr` | `BETTER_AUTH_SECRET`, `INTEGRATION_CREDENTIALS_KEY`, `UNSUBSCRIBE_SECRET` | a long one each. Never change the second: it opens the saved keys |
| `erp` | `COMPANY_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` | the business, and its administrator (12 characters or more). The first two can be left out: the name then comes from the app |

4. Settings → Networking → Generate Domain on `crewtavo` (port 8080), `erp` (port 8069) and `agentsdr` (port 3000), then deploy them all.
   The app sets up the database first, then the ERP, which takes several minutes.
5. Open FieldDeal, make the owner's account and the business. From then on customers, prices, quotes, jobs, invoices, payments,
   stock and hours are the same in both: nothing to connect.
   B2B joins them the first time you open it from the switch, and Management shows all three.
6. Own addresses, like app.firm.sk and erp.firm.sk: add each under Custom Domain. Change `crewtavo`'s in FieldDeal (Settings →
   Web address).
7. Keep a copy of the secrets somewhere else, and turn on backups for the `db-data`, `storage-data`, `erp-files` and
   `finder-data` volumes. FieldDeal's own nightly backup holds the whole database, the ERP's part too, but not the files on the volumes.

To sell it again: turn the working project into a template (project Settings → Generate Template), with
`${{secret(32, "abcdef0123456789")}}` in place of each secret. Each customer then gets a project of their own from one link.
