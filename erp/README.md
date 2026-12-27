# FieldDeal ERP

The back office beside FieldDeal: books and VAT, payroll and attendance, assets, stock, purchasing and manufacturing.
Made by HeroFactory from [Odoo Community 19](https://github.com/odoo/odoo) (LGPL-3), which it runs unchanged, and the
add-ons in `addons/` (AGPL-3 or LGPL-3), each listed with its author and source in [SOURCES.md](SOURCES.md). `addons/suite`
is this version's own. Everyone who uses the ERP must be able to get this source: keep it public, and its address in the
brand file (`erpSourceUrl`), which puts it in the ERP's user menu. HeroFactory isn't connected with Odoo S.A.

## Run it

```bash
cp .env.example .env   # and fill it in
docker compose up -d --build
docker compose logs -f erp   # the first start sets everything up, about ten minutes
```

It answers on port 8090 of the machine itself: put a web server with HTTPS in front, as for FieldDeal.

Turned on: everything in Odoo Community that a business here can use (`server/install.json` has the list). More can be turned on under Apps, or with `erpExtras` in the brand file.

## The switch between FieldDeal and the ERP

| Setting | In FieldDeal | In the ERP |
|---|---|---|
| The other one's address | `ERP_URL` | `FSM_URL` |
| One secret, 32+ characters, the same in both | `SUITE_SECRET` | `SUITE_SECRET` |

Owners and admins of FieldDeal arrive signed in, as an ERP administrator the first time. Everyone else signs in with the
account an administrator makes for them. Each time an owner, an admin or the office goes over, FieldDeal sends its clients, and the invoices
it has issued as drafts under the same numbers, for the accountant to check and post. Nothing comes back the other way.

Have an accountant check the first payroll, VAT return and control statement before they're filed.
