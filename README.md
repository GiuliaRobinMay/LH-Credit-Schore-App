# Lesko Help — Credit Score Coach

A free, private credit-score coach for the [Lesko Grants & Free Resources
community](https://lesko-help-2.mn.co/). Estimate where you stand, get an
action plan built from your answers, and track your climb over time —
**without giving anyone your Social Security number. Not even us.**

## What it does

1. **Estimate** — six plain-language questions produce an estimated score
   range (300–850) with a live gauge, using FICO's published factor weights:
   payment history 35%, amounts owed 30%, length of history 15%, new credit
   10%, credit mix 10%. Self-reported estimators like this typically land
   within 20–30 points of a real score. A "never had credit" path shows the
   free way to start a file from zero.
2. **Action plan** — the answers become a personalized, impact-ranked list of
   free moves (autopay, utilization under 30% then 10%, dispute errors,
   pause applications, …).
3. **My progress** — log real scores whenever you check them (free via bank
   apps, Experian, Credit Karma), see the trend on a chart with score bands
   and a goal line, celebrate the climb.
4. **The free stuff corner** — the official free resources, Lesko style:
   [AnnualCreditReport.com](https://www.annualcreditreport.com) (free weekly
   reports from all three bureaus, now permanent), CFPB dispute tools, NFCC
   nonprofit credit counseling.

## Privacy model (the whole point)

- **No backend, no account, no analytics.** This is a static page.
- Everything the user types lives in **their own browser's localStorage**
  and never leaves the device. There is nothing to breach on our side
  because we hold nothing.
- We never ask for SSN, date of birth, or account numbers — an estimator
  doesn't need them.
- Users can **export** their data as a JSON file, **import** it on another
  device, and **erase everything** with one button.
- The estimate is educational — it is not a FICO® Score, not a credit pull
  (no inquiry of any kind), and not financial advice. FICO is a registered
  trademark of Fair Isaac Corporation.

## Running it

It's a plain static site — no build step, no dependencies. Open
`index.html` in a browser, or serve the folder any way you like.

To publish: enable **GitHub Pages** on this repo (Settings → Pages → Deploy
from branch → `main` → `/ (root)`) and share the URL with the community.

## Files

```
index.html          the whole app, one page
assets/styles.css   Lesko Help visual language (cream, navy, red italics, suits)
assets/app.js       estimator, tips engine, tracker, chart — vanilla JS
```

## Ideas for later (deliberately not in v1)

- **Sign-in (e.g. Google) + sync** — would let people keep progress across
  devices, but turns us into custodians of sensitive financial data
  (privacy policy, encryption, retention duties). If added, keep scores
  end-to-end on-device and use sign-in only for identity, or encrypt
  client-side before syncing.
- **Real score connection** — pulling actual scores requires an FCRA
  "permissible purpose" and a credit-bureau partner API; a big compliance
  step. The log-it-yourself tracker deliberately avoids all of that.
- Embedding in the community (Mighty Networks) as a linked tool or iframe.
- Spanish-language version; printable one-page action plan.
