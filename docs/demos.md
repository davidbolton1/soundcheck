# Rehearse two of David Bolton’s demos

Run these commands from Soundcheck’s root after `npm ci` and `npm run browser`. Each plan includes a line to say and a fallback for each step.

## Cedar & Pine · Agentic checkout

[Public simulation](https://checkout.davidbolton.dev/?case=try-again) · [Plan](../examples/agentic-checkout.json) · [App source](https://github.com/davidbolton1/agentic-checkout-lab/tree/1dfae1988b315763f26adce016b5a3250c2307a6/dist)

```sh
npm start -- examples/agentic-checkout.json
```

Choose **Rehearse**. Start your presentation with the question “When a shopper says ‘try again,’ should the agent buy another pair or check the first order?”

Soundcheck verifies the simulation notice and the $24 starting price, then chooses **Check my order**. It checks that one pair was confirmed, opens the protocol trace, compares two bank timings and verifies the original receipt again. The checkout ID is C-014. The resulting order is CP-8472. The comparison should show 10.4 seconds for the earlier return and 7.05 for the later one.

This rehearsal uses the public client-side simulator. The trace shows simulated events. A pass says nothing about the availability of a bank or production payment provider. The plan never clicks **Buy another pair**.

## Tarn & Timber · Auth0 approval preflight

[App setup](https://github.com/davidbolton1/agent-permission-slip#run-it) · [Plan](../examples/auth0-concierge.json) · [UI source](https://github.com/davidbolton1/agent-permission-slip/blob/10f72a9c5b1744d4e4d5e9b2b13be79c8d14b96c/src/app/demo.tsx)

1. Configure the separate Tarn & Timber app with an Auth0 test tenant and run it at `http://localhost:3000`. Keep its terminal open.
2. In Soundcheck’s terminal, run the login command below. Sign in manually with a test account. Return to the original demo tab and press Enter in the terminal to save that session.
3. Start the desk with the second command. Choose **Rehearse**.

```sh
npm run check -- login examples/auth0-concierge.json
npm start -- examples/auth0-concierge.json
```

Soundcheck opens the protected page, checks the initial shopper request and switches both prompt modes. It stops at the enabled **Run the shopping trip** button with the server-written mode selected in the rehearsal browser. Select that mode again in the tab you will present.

This plan leaves screenshots off because login pages and signed-in screens can show account details. It never runs a shopping trip, requests a Guardian approval or resets orders. A passing result verifies access and the opening UI. Live push delivery and checkout require a separate manual demonstration with the test tenant.

## Verification scope

Both plans ran in Chromium against the linked source revisions with external requests blocked. Cedar & Pine used its public HTML, styles and JavaScript. Tarn & Timber used its React component with a fictional signed-in shopper. These checks covered the interactions and expected text. They excluded the public deployment, the Auth0 login exchange and all external services. The automated tests in this repository check the plan format and permitted clicks without connecting to either demo.
