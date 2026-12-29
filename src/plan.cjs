'use strict'

const fields = {
  goto: [], visible: [], click: [], text: ['includes'],
  fill: ['value', 'env'], response: ['status', 'click', 'method'],
  path: [], press: ['key'], count: ['min']
}
const kinds = ['navigation', 'auth', 'data', 'integration', 'outcome']
const str = value => typeof value === 'string' && value.trim().length > 0
const list = value => Array.isArray(value) && value.length > 0
function check(ok, message) {
  if (!ok) throw new Error(message)
}
function strict(obj, keys, where) {
  check(obj && typeof obj === 'object' && !Array.isArray(obj), where + ' must be an object.')
  check(Object.keys(obj).every(k => keys.includes(k)), where + ' has an unknown field.')
}
function op(a) {
  return Object.keys(fields).find(k => Object.hasOwn(a, k))
}
function resolveURL(value, base) {
  let url
  try { url = new URL(value, base) } catch { throw new Error('Expected a valid HTTP(S) URL.') }
  check(['http:', 'https:'].includes(url.protocol) && !url.username && !url.password,
    'Use HTTP(S) with no credentials in the URL.')
  return url
}
function validate(plan) {
  strict(plan, ['name', 'baseURL', 'steps', 'mask', 'timeout', 'capture', 'session', 'freshMinutes', 'visual', 'visualThreshold'], 'Plan')
  check(str(plan.name) && str(plan.baseURL) && list(plan.steps), 'Supply a name, baseURL and at least one step.')
  const demo = plan.baseURL === '$DEMO'
  const base = demo ? 'http://localhost' : resolveURL(plan.baseURL).href
  if ('session' in plan) check(!demo && /^[A-Za-z0-9_-]{1,64}$/.test(plan.session) && str(plan.session), 'Use a simple session name with an external plan.')
  if ('visual' in plan) check(typeof plan.visual === 'boolean','visual must be boolean.')
  if ('visualThreshold' in plan) check(Number.isFinite(plan.visualThreshold) && plan.visualThreshold > 0 && plan.visualThreshold <= 100, 'Use a visualThreshold percentage above 0 and up to 100.')
  if ('mask' in plan) check(Array.isArray(plan.mask) && plan.mask.every(str), 'mask takes a list of selectors.')
  if ('capture' in plan) check(typeof plan.capture === 'boolean', 'capture must be boolean.')
  if ('timeout' in plan) check(Number.isInteger(plan.timeout) && plan.timeout >= 250 && plan.timeout <= 120000, 'Use a timeout of 250–120000 ms.')
  if ('freshMinutes' in plan) check(Number.isInteger(plan.freshMinutes) && plan.freshMinutes > 0 && plan.freshMinutes <= 1440, 'Use 1–1440 freshMinutes.')
  plan.steps.forEach((step, i) => {
    const label = 'Step ' + (i + 1)
    strict(step, ['name', 'kind', 'cue', 'fallback', 'actions'], label)
    check(str(step.name) && kinds.includes(step.kind) && list(step.actions), label + ' needs a name, kind and actions.')
    for (const k of ['cue', 'fallback']) if (k in step) check(str(step[k]), label + ' needs non-empty presenter notes.')
    step.actions.forEach((a, j) => {
      const where = label + ', action ' + (j + 1)
      const key = a && actionType(a)
      check(key && str(a[key]), where + ' needs a supported action and non-empty target.')
      strict(a, [key, ...fields[key]], where)
      if (key === 'goto' || key === 'response') {
        const target = resolveURL(a[key], base)
        if (demo || key === 'goto') check(target.origin === resolveURL(base).origin, where + ' must stay on the configured origin.')
        if (key === 'response') check(!target.search && !target.hash, where + ' matches a path without query or hash.')
      }
      if (key === 'response') {
        check(Number.isInteger(a.status) && a.status >= 100 && a.status <= 599 && str(a.click), where + ' requires a click and HTTP status.')
        check(!('method' in a) || (str(a.method) && /^[A-Z]+$/.test(a.method)), where + ' needs an uppercase HTTP method.')
      }
      if (key === 'fill') {
        check(('value' in a) !== ('env' in a), where + ' requires either value or env.')
        check('env' in a ? str(a.env) && /^[A-Z_][A-Z_0-9]*$/.test(a.env) : typeof a.value === 'string', where + ' has an invalid fill value or environment variable name.')
      }
      if (key === 'text') check(str(a.includes), where + ' needs text to look for in includes.')
      if (key === 'path') check(a.path.startsWith('/') && !/[?#]/.test(a.path), where + ' needs an absolute pathname.')
      if (key === 'count') check(Number.isInteger(a.min) && a.min >= 1, where + ' needs a positive minimum.')
      if (key === 'press') check(str(a.key), where + ' needs a key.')
    })
    check(['visible','text','response','path','count'].includes(actionType(step.actions.at(-1))),
      label + ' must end with an assertion. A click alone cannot prove a step worked.')
  })
  check(plan.steps[0].actions[0].goto, 'Start the first step with goto.')
  return plan
}
function actionType(action) {
  return Object.hasOwn(action, 'response') ? 'response' : op(action)
}
module.exports = { validate, actionType, resolveURL }
