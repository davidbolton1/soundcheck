'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const {validate} = require('../src/plan.cjs')
const checkout = require('../examples/agentic-checkout.json')
const auth = require('../examples/auth0-concierge.json')

function targets(plan, key) {
  return validate(plan).steps.flatMap(step => step.actions).filter(a => a[key]).map(a => a[key])
}

test('Cedar & Pine follows the status path and never buys a second pair', () => {
  assert.equal(checkout.baseURL, 'https://checkout.davidbolton.dev')
  assert.deepEqual(targets(checkout, 'goto'), ['/?case=try-again'])
  assert.deepEqual(targets(checkout, 'click'), [
    '#story [data-do=safe]', 'header [data-do=trace]', '#sheet [data-do=close]',
    '#story [data-do=receiptTiming]', '#story [data-do=backToReceipt]'
  ])
  const actions = checkout.steps[0].actions
  assert.ok(actions.some(a => a.includes === 'Simulated checkout. No real payments.'))
})

test('Auth0 preflight only changes prompt previews with a saved local session', () => {
  assert.equal(auth.baseURL, 'http://localhost:3000')
  assert.equal(auth.capture, false)
  assert.ok(auth.session)
  assert.deepEqual(targets(auth, 'goto'), ['/'])
  assert.deepEqual(targets(auth, 'click'), [
    ".toggle button:has-text('Agent writes the prompt')",
    ".toggle button:has-text('Server writes the prompt')"
  ])
  for (const plan of [auth,checkout]) {
    for (const key of ['fill','press','response']) assert.deepEqual(targets(plan,key), [])
  }
})
