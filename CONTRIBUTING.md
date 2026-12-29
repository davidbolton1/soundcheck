# Contributing to Soundcheck

A useful contribution helps a presenter decide what to do next. Reproduce the issue with the built-in Floe demo or a tiny local fixture. Keep real customer URLs, access tokens, session files and recordings out of the repository.

## Development loop

Use Node 22 or newer. Install dependencies with `npm ci`, then Chromium with `npm run browser`. Run `npm test` for the full suite or `node --test test/plan.test.cjs` for the plan and privacy checks.

| Run | Expected stopping point | Exit |
| --- | --- | --- |
| `npm run demo` | All five checks pass | 0 |
| `npm run demo -- --fault auth` | Seller login, HTTP 401 | 1 |
| `npm run demo -- --fault data` | Missing renewal | 1 |
| `npm run demo -- --fault integration` | Finance decision, HTTP 503 | 1 |
| `npm run demo -- --fault layout` | Steps three and four change after an initial clean run | 3 |

Use `npm start` for the local desk. Run the healthy scenario, then the outage. Compare images, save the report and open it in a disconnected browser. Check the presentation controls at phone width. The last slide should show the approved total. Presenter notes should stay outside the slide viewer.

## Where to change things

- `src/plan.cjs` validates the action format before the browser opens.
- `src/runner.cjs` performs actions, records evidence and stops at the first failure.
- `src/launch.cjs` manages isolated browser contexts and saved sign-ins.
- `src/store.cjs` scopes archives, writes private files and builds the offline report.
- `src/desk.cjs` owns loopback requests and the meeting timer.
- `ui/` is shared by the live desk and exported reports. Avoid remote resources so a report works without a network.

## Pull requests

Describe the demo moment, how to reproduce it and what the presenter should see. Add a regression test for behavioral changes. A new browser action needs a validation rule, a clear description, a failure case and a privacy check. Do not include raw browser exceptions or request bodies in reports. A failing screenshot mask should leave the capture unavailable.

For a potential privacy issue, use GitHub private vulnerability reporting if enabled. Keep sensitive details out of public reports.
