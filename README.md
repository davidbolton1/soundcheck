# Soundcheck

[![Rehearsal checks](https://github.com/davidbolton1/soundcheck/actions/workflows/test.yml/badge.svg)](https://github.com/davidbolton1/soundcheck/actions/workflows/test.yml)

**Know where your demo will break before you share your screen.**

Soundcheck runs your presentation in Chromium. It checks the signed-in role, the record you want to show, the response from an integration and the result your audience should see. If a step fails, it stops and gives you the exact action, a screenshot when available and a way to keep the conversation moving.

![Three steps passed. Finance approval returned HTTP 503. The final quote is unchecked.](docs/finance-outage.svg)

This is the finance outage in the included Floe practice demo. Everything in Floe runs on your machine. No external accounts, emails or real quotes.

**See a real report.** Open the [latest successful run on main](https://github.com/davidbolton1/soundcheck/actions/workflows/test.yml?query=branch%3Amain+is%3Asuccess). Download the **Soundcheck-Floe** artifact, unzip it and open the HTML file in a browser. The archive includes phone and desktop previews. GitHub may ask you to sign in. Reports expire after 30 days.

## Try a finance outage

Use Node.js 22 or newer and npm. Run these commands from the repository root.

```sh
npm ci
npm run browser
npm start
```

Open the local address printed in your terminal.

1. Choose **Healthy demo** and click **Rehearse**. A clean pass with screenshots saves a walkthrough.
2. Choose **Finance outage** and rehearse again. The first three checks should pass. Step four should report HTTP 503. The final step stays unchecked.
3. Compare **This run** with **Last pass**. Read the fallback, then open **Play saved walkthrough**. Use the arrow keys or the on-screen controls. Escape closes the viewer.
4. Choose **Save report** to keep the results, images and available backup in one offline HTML file. Open the file in a browser with JavaScript enabled. Review the entire file before sharing.

Try **Rejected login** and **Missing renewal** to practice two other interruptions. To watch the browser work, start with `npm start -- --headed`. On Linux, if Chromium needs system packages, use `npx playwright install --with-deps chromium`.

## Bring a real demo

Start with a test tenant, a dedicated account and a predictable record. Use a read-only path when possible. Soundcheck clicks real buttons. It does not undo changes, reset data or retry failed business actions.

```sh
npm run check -- init https://demo.example/deals "Your deals"
npm run check -- validate demo.local.json
npm start -- demo.local.json
```

Replace the example URL and heading first. The starter verifies the opening screen. Add a step for each moment you promise to show. [The renewal template](examples/renewal.json) includes a saved login, a search, an integration check and a quote preview. Replace its fictional URL and selectors. [The runnable Floe plan](demo/plan.json) shows the full flow.

Every plan has a `name`, `baseURL` and ordered `steps`. Each step has a `name`, `kind`, and `actions`. Use `navigation`, `auth`, `data`, `integration` or `outcome`. Add a `cue` for your talk track and a `fallback` you can use under pressure. A kind-specific suggestion fills in for missing fallbacks. The first action must be a navigation. Each step must end in an assertion.

| Action | What it does |
| --- | --- |
| `{"goto":"/deals"}` | Opens a URL on the plan origin and checks for an HTTP error. |
| `{"fill":"#user","env":"DEMO_USER"}` | Reads a value from the process environment. Use `value` for public sample text only. |
| `{"press":"#search","key":"Enter"}` | Presses a key on the matching element. |
| `{"click":"#draft"}` | Clicks a single element. |
| `{"visible":"#profile"}` | Checks visibility. |
| `{"text":"#total","includes":"$84,000"}` | Waits for a case-sensitive substring in the visible text. |
| `{"count":".deal","min":3}` | Requires at least three visible matches. |
| `{"path":"/deals"}` | Checks the exact pathname on the plan origin. |
| `{"response":"/api/status","method":"GET","click":"#refresh","status":200}` | Starts listening before clicking. Checks the first matching response by origin, pathname and optional method. Ignores query strings. |

Use a specific selector for each assertion. A matching network response can also come from a background request. Pair it with a visible outcome. Checks run in order in one browser tab. Popups, browser extensions, separate frames and email inboxes need their own handling.

### Sign in once

For SSO or MFA, set `"session": "sandbox-seller"` at the top level and run the login command. Sign in manually, return to your demo in the original tab and press Enter. Start or restart the desk afterwards.

```sh
npm run check -- login demo.local.json
npm start -- demo.local.json
```

Each rehearsal starts a fresh browser context. A saved session can restore cookies, local storage and IndexedDB. Session storage and device-specific challenges may require signing in again. Assert the visible role and tenant, since a login redirect can return HTTP 200. For same-origin forms, use environment-backed fills. Only run trusted plans. They can read named environment variables and operate your account.

### Check before the meeting

Choose **Schedule**, enter the meeting time in the browser’s local time zone and select a lead time. The local server accepts one pending run up to seven days ahead. The tab can close. Keep the computer awake and the terminal running. Restarting clears the schedule. A timer more than a minute late is marked missed. A successful result is flagged for rechecking after `freshMinutes` (default 30). Set `timeout` in milliseconds per browser action (default 8000).

### Run from a terminal or CI

```sh
npm run demo
npm run demo -- --fault integration
node bin/soundcheck.cjs run demo.local.json --json
npm test
```

The second command deliberately exits 1. A pass exits 0, a failed check exits 1 and a setup error exits 2. JSON output includes the report paths without image bytes. Tests exercise the sample server, the loopback desk, a phone-sized offline report and all three fault modes. The included workflow runs only against the bundled fixture.

## Privacy and storage

- The desk binds to 127.0.0.1. It has no hosted service or telemetry. The pages you rehearse still make their own network requests. Use a trusted workstation and keep the desk off public networks.
- Screenshots cover the viewport. Password inputs, one-time-code inputs, fill targets and elements marked `data-soundcheck-private` are masked. Supply additional selectors in `"mask": [".email", "#token"]` or set `"capture": false`. Masks cannot catch every echo, canvas or piece of customer data. Inspect both the current run and any embedded backup before sharing a report.
- Keep names, notes, selectors, paths and expected text free of secrets. Reports include them. An offline report contains private notes even if the slideshow hides them. Treat saved sessions like passwords.
- Local state lives under `.soundcheck/` in the working directory. The desk lists ten recent runs per plan and keeps backups those reports reference. A new saved login starts a new archive. Use a different `SOUNDCHECK_PROFILE` value for every tenant or account when changing environment variables. Sign out and delete old session files when finished. Remove old archives when you no longer need them.
- A saved walkthrough represents a past run. It can be stale. Review it before the call, share only the presentation window and identify the backup as a recording of an earlier rehearsal.

## Contribute

Run `npm test` before submitting changes. Include a local reproduction and test for each new failure mode. Keep customer data, browser state and real screenshots out of issues and pull requests. See the [MIT license](LICENSE).
