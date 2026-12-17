# Mark Six Analysor

Local analyser for Hong Kong Mark Six: number frequency, pattern snapshot, banker-bet odds, and ticket checks.

## Data source

HKJC GraphQL (`https://info.cld.hkjc.com/graphql/base/`, operation `marksixResult`) — same feed as [Mark Six results](https://bet.hkjc.com/ch/marksix/results).

Wide date ranges return empty, so we fetch **month by month** for a trailing ~1 year and save locally:

```bash
npm run fetch:hkjc
```

Writes:
- `data/hkjc-draws.json` — normalized draws
- `data/hkjc-draws-raw.json` — full HKJC payload
- `src/data/hkjc-draws.json` — bundled into the app
- `public/data/hkjc-draws.json` — static copy

## Run

```bash
npm install
npm run fetch:hkjc
npm run dev
```
