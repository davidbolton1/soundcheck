'use strict'
const {actionType, resolveURL, validate} = require('./plan.cjs')

const advice = {
  auth: ['Check the account and renew the demo session.', 'Use a signed-in backup tab if available. Skip the sign-in sequence.'],
  integration: ['Check the integration and confirm the expected route and status.', 'Show the last successful handoff if available. Describe the dependency as offline.'],
  data: ['Verify the selected tenant, filters and sample records.', 'Use a saved example to explain the numbers. Avoid empty search results.'],
  outcome: ['Check whether the last change landed before repeating it.', 'Stop at the last confirmed action and explain the expected result.'],
  navigation: ['Check the target address, network, VPN and page selectors.', 'Introduce the use case while you switch to a saved walkthrough.']
}
const {explain} = require('./diagnosis.cjs')
class Mismatch extends Error {
  constructor(message,httpStatus) { super(message); this.httpStatus=httpStatus }
}
function describe(a) {
  switch (actionType(a)) {
    case 'goto': return 'Open the configured page'
    case 'visible': return 'See ' + a.visible
    case 'click': return 'Click ' + a.click
    case 'fill': return 'Fill ' + a.fill
    case 'press': return 'Press ' + a.key + ' on ' + a.press
    case 'path': return 'Reach ' + a.path
    case 'count': return 'Find at least ' + a.min + ' visible matches for ' + a.count
    case 'text': return a.text + ' contains “' + a.includes + '”'
    case 'response': return [a.method, a.response, '→ HTTP', a.status].filter(Boolean).join(' ')
  }
}
async function perform(page, a, base, env, timeout) {
  const loc = s => page.locator(s)
  switch (actionType(a)) {
    case 'goto': {
      const response = await page.goto(resolveURL(a.goto, base).href, {waitUntil:'domcontentloaded', timeout})
      if (response && response.status() >= 400) throw new Mismatch('Page returned HTTP ' + response.status() + '.',response.status())
      return
    }
    case 'click': return loc(a.click).click({timeout})
    case 'press': return loc(a.press).press(a.key, {timeout})
    case 'visible': return loc(a.visible).waitFor({state:'visible', timeout})
    case 'path': return page.waitForURL(url => url.origin === resolveURL(base).origin && url.pathname === a.path, {timeout, waitUntil:'domcontentloaded'})
    case 'text': {
      // A hidden sibling must not satisfy an assertion on the visible record.
      const item = loc(a.text)
      const end = Date.now() + timeout
      await item.waitFor({state:'visible', timeout})
      do {
        if (await item.isVisible() && (await item.innerText({timeout:Math.max(1,end-Date.now())})).includes(a.includes)) return
        await new Promise(resolve => setTimeout(resolve, 100))
      } while (Date.now() < end)
      throw new Mismatch('The element appeared, but its visible text did not match.')
    }
    case 'count':
      return loc(a.count).filter({visible:true}).nth(a.min - 1).waitFor({state:'visible',timeout})
    case 'fill': {
      if (a.env && !env[a.env]) throw new Mismatch('Set the ' + a.env + ' environment variable before running.')
      if (resolveURL(page.url()).origin !== resolveURL(base).origin) {
        throw new Mismatch('Refused to enter a value outside the configured origin. Use a saved session for external sign-in.')
      }
      return loc(a.fill).fill(a.env ? env[a.env] : a.value, {timeout})
    }
    case 'response': {
      const target = resolveURL(a.response, base)
      const [response] = await Promise.all([
        page.waitForResponse(r => {
          const url = new URL(r.url())
          return url.origin === target.origin && url.pathname === target.pathname &&
            (!a.method || r.request().method() === a.method)
        }, {timeout}),
        loc(a.click).click({timeout})
      ])
      if (response.status() !== a.status) throw new Mismatch('Expected HTTP ' + a.status + ', got HTTP ' + response.status() + '.',response.status())
      return
    }
  }
}
function pending(plan) {
  return plan.steps.map(s => ({
    name:s.name, kind:s.kind, cue:s.cue || '', status:'pending',
    fallback:s.fallback || advice[s.kind][1], checks:s.actions.map(describe)
  }))
}
async function capture(page, plan) {
  if (plan.capture === false) return {capture:'off'}
  const selectors = ['input[type=password]', 'input[autocomplete="one-time-code"]', '[data-soundcheck-private]', ...(plan.mask || []),
    ...plan.steps.flatMap(s => s.actions.filter(a => a.fill).map(a => a.fill))]
  try {
    const bytes = await page.screenshot({
      type:'jpeg', quality:86, animations:'disabled', timeout:4000,
      maskColor:'#293347', mask:[...new Set(selectors)].map(s => page.locator(s))
    })
    return {capture:'ok', image:'data:image/jpeg;base64,' + bytes.toString('base64')}
  } catch {
    // Never retry without masks, even when a selector is invalid.
    return {capture:'missing'}
  }
}
function summary(run) {
  const {steps, ...meta} = run
  return {...meta, steps:steps.map(({image, overlay, ...s}) => s)}
}
async function rehearse(page, plan, {base=plan.baseURL, env=process.env, progress=()=>{}}={}) {
  validate(plan)
  const timeout = plan.timeout || 8000
  const start = Date.now()
  const run = {name:plan.name, started:new Date(start).toISOString(), status:'running',
    freshMinutes:plan.freshMinutes || 30, steps:pending(plan)}
  for (const [i, step] of run.steps.entries()) {
    const t = Date.now()
    step.status = 'running'
    progress(summary(run))
    for (const [j, action] of plan.steps[i].actions.entries()) {
      try {
        await perform(page, action, base, env, timeout)
      } catch (error) {
        step.status = 'failed'
        step.action = j + 1
        step.expected = step.checks[j]
        step.problem = error instanceof Mismatch ? error.message :
          error.name === 'TimeoutError' ? 'Timed out after ' + timeout + ' ms waiting for this action.' :
          'Browser action failed. Check the selector, navigation and browser session.'
        step.fix = advice[step.kind][0]
        Object.assign(step,await explain(page,action,step,error,!!plan.session))
        run.failed = i + 1
        for (const later of run.steps.slice(i + 1)) later.status = 'skipped'
        break
      }
    }
    step.ms = Date.now() - t
    // Allow the UI to paint the error returned by a failed request.
    if (step.status === 'failed') await page.waitForTimeout(200).catch(() => {})
    Object.assign(step, await capture(page, plan))
    if (step.status === 'failed') break
    step.status = 'passed'
  }
  run.status = run.failed ? 'failed' : 'passed'
  run.finished = new Date().toISOString()
  run.ms = Date.now() - start
  return run
}
module.exports = {rehearse, summary, pending, describe}
