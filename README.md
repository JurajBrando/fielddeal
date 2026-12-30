# FieldDeal

Od prvého kontaktu po poslednú platbu.

FieldDeal is a modified version of [Crewtavo](https://github.com/jviars/crewtavo), made by HeroFactory. It's
free software under the GNU AGPL-3.0 with the additional terms in [NOTICE](NOTICE). It isn't an official Crewtavo release.

[![Deploy on Railway](https://railway.com/button.svg)](https://railway.com/deploy/nBcd8N?referralCode=fHfcMS)

This makes your own FieldDeal in your own Railway account, which bills you for the hosting (Hobby plan or above).
Sign up first once it's running: the first person is the owner.
The link carries HeroFactory's Railway referral code, so HeroFactory may earn a commission.

## Also from HeroFactory

[Bazzly](https://bazzly.ai/?atp=Juraj) - Reddit marketing for SaaS: it finds Reddit threads where buyers ask for recommendations and drafts replies with AI; you post from your own account via its extension.

There is no free plan. The 7-day trial (5 credits) requires a card; paid is $199/mo per project (170 credits). Warmed-account posting and upvotes are optional paid features - check subreddit and platform rules before using them.

Disclosure: the Bazzly link above is an affiliate link, so HeroFactory may earn a commission if you sign up through it, at no extra cost to you.

## Run it

Needs Docker and Node 22.

```bash
npm run instance        # builds and starts everything at http://localhost:8080
```

Keep the `.env.instance` file it makes, and a copy somewhere else: without it a backup can't be restored.
For a server with your own domain, or Railway, see [docs/deploy.md](docs/deploy.md).

This folder is generated. Change the brand file or the app in the white-label repository and make it again.
