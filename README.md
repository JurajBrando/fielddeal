# FieldDeal

Od prvého kontaktu po poslednú platbu.

FieldDeal is a modified version of [Crewtavo](https://github.com/jviars/crewtavo), made by HeroFactory. It's
free software under the GNU AGPL-3.0 with the additional terms in [NOTICE](NOTICE). It isn't an official Crewtavo release.

[![Deploy on Railway](https://railway.com/button.svg)](https://railway.com/deploy/nBcd8N?referralCode=fHfcMS)

This makes your own FieldDeal in your own Railway account, which bills you for the hosting (Hobby plan or above).
Sign up first once it's running: the first person is the owner.
The link carries HeroFactory's Railway referral code, so HeroFactory may earn a commission.

## Run it

Needs Docker and Node 22.

```bash
npm run instance        # builds and starts everything at http://localhost:8080
```

Keep the `.env.instance` file it makes, and a copy somewhere else: without it a backup can't be restored.
For a server with your own domain, or Railway, see [docs/deploy.md](docs/deploy.md).

This folder is generated. Change the brand file or the app in the white-label repository and make it again.
