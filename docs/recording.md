# Record your own demo

Start with a disposable account in a trusted sandbox. Clicks during recording really happen. Rehearsal repeats them, so use a workflow that can run twice without sending mail, spending money or changing customer records.

In the default desk, choose **Record demo** and enter a name and stable starting URL. Use a saved login name if the demo is protected. After you finish, the desk opens your recording and shows its local file path. Use that path in place of `renewal.local.json` in the commands below. Choose **Demos** to return to it later.

You can also record from the repository root after installing dependencies and Chromium. Run this command on a computer with a display. Replace the URL with a stable page on your demo site.

```sh
npm run check -- record https://demo.example/deals --output renewal.local.json --name "Renew a contract" --session seller
```

Leave off `--session seller` for a public demo. The default filename is `demo.local.json`. Choose a fresh filename in an existing directory. The recorder refuses to overwrite a file.

## Make the first checkpoint

1. Chromium opens **paused**. Sign in manually if needed. A matching saved session is reused when present. The recorder disappears on other origins, including a third-party sign-in page. Return to the starting site in the same tab.
2. Click **Record**, then **Check**. Pick an element that proves the right account is open. Use **Move** if the bar is in the way.
3. Name the step, for example *Confirm the seller workspace*. Select `auth` and enter a short, stable phrase like *My renewals* if you want to check its exact spelling. A blank expected text checks only that the selected element is visible.
4. Add a cue you can say out loud and a fallback you can actually use. For example, *Show yesterday’s approved quote and explain the discount threshold.* Click **Save step**.

## Walk through the story

Click the demo's buttons and links normally. Soundcheck remembers those clicks across page loads. At each important result, use **Check** again. A step can contain several clicks, or just an assertion. **Undo** removes the last pending action, or reopens the last completed step by removing its assertion. It cannot reverse a change made on the demo site.

For a search or plain text box, click **Add input**, select the box and enter an environment variable name such as `DEMO_PRODUCT`. Click **Save input**, then type the demo value into the site yourself. The recorder does not read what you type there. Set the variable when you run the plan.

Click **Finish** when all pending actions have a checkpoint. **Cancel** or closing the browser discards the recording. Review the saved JSON before replaying it.

```sh
# Only if you specified a session and still need to save or refresh it
npm run check -- login renewal.local.json

# Example for a POSIX shell
DEMO_PRODUCT=Desk npm run check -- run renewal.local.json --headed
DEMO_PRODUCT=Desk npm start -- renewal.local.json
```

Recording never saves a new login. The separate login command saves browser state locally. Select a signed-in start page that works when opened directly with that session.

## What gets saved

The plan contains your start address, optional session name, selectors, variable names, checkpoint names, notes and any expected text you explicitly enter. Treat the plan as plain text. Use demo-safe paths, element IDs and notes. Never enter credentials, real customer information or secrets into the recorder. The bar is part of the demo page. Only use it on a site you trust.

No screenshots are taken during recording. **Replaying** the plan normally creates local screenshots. Add `"mask": ["#customer-details"]` to the plan or set `"capture": false` before running if needed. Mark private regions of your own app with `data-soundcheck-private` to exclude direct selection and mask them on replay.

## When to edit the plan

- The recorder works in the top-level page on the starting origin. It tracks trusted clicks on buttons and links. It skips typing, new tabs, frames, file downloads and interactions on other origins. Avoid browser Back and address-bar navigation during recording.
- Prefer stable IDs or `data-testid` attributes. Inspect structural selectors such as `:nth-of-type(2)` after a redesign. Add `press`, `count`, or `path` actions manually when needed.
- An integration checkpoint confirms a visible result. For an HTTP check, replace the relevant click with a `response` action like the one in [Floe](../demo/plan.json). Keep the visible result check as well.
- If the site blocks the overlay, configure the JSON plan directly. Keep the demo site's security settings intact.
