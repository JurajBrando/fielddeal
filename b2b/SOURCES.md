# What's in here

| Part | From | Licence | Changed here |
|---|---|---|---|
| `agentsdr/` | [Kandid-ai/AgentSDR](https://github.com/Kandid-ai/AgentSDR) 0.4.0 (5384bca) | MIT | Sign-in from the suite (`src/lib/auth/suite.ts`), the switch at the top (`src/components/SuiteBar.tsx`), the "Set up" and "Find people" pages (`src/app/start`, `src/app/find`, `src/components/suite`, `src/lib/suite`, `src/app/api/suite`), fonts served from the app. Mailboxes by SMTP and IMAP, one by one or from a sheet (`src/lib/outreach/smtp*.ts`, with the places that send and read choosing between them and Gmail). The map, Common Crawl and website searches, and the tools' pages (`src/app/toolbox`) |
| the lead finder | [eracle/OpenOutreach](https://github.com/eracle/OpenOutreach), its `openoutfind` package 1.0.9 from PyPI | Apache 2.0 | Nothing. Its sender (`openoutsend`) isn't used |
| `finder/finder.py` | made for this suite: runs the lead finder for AgentSDR | MIT | |
| `finder/desk` | made for this suite: website contact, buying signals, offer matching, daily jobs, brand watch, email checks and big files | MIT | |
| `finder/engine` | [JurajBrando/lead-studio-lite](https://github.com/JurajBrando/lead-studio-lite) | MIT | The parts the desk uses, copied by `tools-port/leadstudio.py`, which has every change |
| `agentsdr/src/tools` | [JurajBrando/money-leak-calculators](https://github.com/JurajBrando/money-leak-calculators) | the suite's own maker's | Copied by `tools-port/port.mjs`, which has every change. Its contract-wins data is left out: that may not be used commercially |
| trades, contact rules | [JurajBrando/lead-studio-lite](https://github.com/JurajBrando/lead-studio-lite) | the suite's own maker's | Its OpenStreetMap trades and contact crawler, rewritten in TypeScript (`src/components/suite/openStreetMap.ts`, `src/lib/suite/pageContacts.ts`, `website.ts`) |

The daily jobs read lists by [smet.cz](https://smet.cz) (CC BY 4.0), Google's ad transparency reports, the SEC, the Gazette,
[Phishing.Database](https://github.com/Phishing-Database/Phishing.Database) (MIT) and [crt.sh](https://crt.sh), each time from their own servers.

The searches read [Overture Maps](https://overturemaps.org), [OpenStreetMap](https://www.openstreetmap.org/copyright) (ODbL) and
[Common Crawl](https://commoncrawl.org/terms-of-use) from their own public servers; nothing of theirs is included.

Not set up: AgentSDR's cloud call worker (`agentsdr/services/call-worker`), which keeps WhatsApp numbers open in browsers
made to look like ordinary people's. WhatsApp closes numbers for that. Calls from a person's own Chrome work without it.

Explee is an outside service, linked, not included. The licences are in `LICENSES/`.
