'use strict'

// Limit evidence to categorical signals. URLs, HTML, cookies and network
// payloads must never become part of the presenter report.
function diagnosis({status, login, saved, count, visible, kind, timeout, network, mismatch}) {
  const hint = (title,fix) => ({diagnosis:title,fix})
  if (status === 403) return hint('Access denied · 403','Confirm the selected tenant, role and API permissions. Renewing the session alone may not help.')
  if (status === 401 || (!status && login)) {
    if (saved) return hint('Saved session needs attention','The demo asked for sign-in again. Renew the saved login and restart the desk.')
    if (status === 401) return hint('Sign-in rejected · 401','Confirm the demo account or token and sign in again. Check whether MFA is required.')
    return hint('Sign-in screen detected','Finish signing in with the correct test account. For SSO, use a saved session.')
  }
  if (status === 429) return hint('Rate limit reached · 429','Wait for the service’s retry window before another rehearsal. Use the saved handoff in the meantime.')
  if (status === 404) return hint('Resource not found · 404','Check the demo route, deployment and record identifier in the selected tenant.')
  if (status >= 500) return hint('Service unavailable · ' + status,'Check the service and its upstream dependencies. Verify the last operation before sending it again.')
  if (network) return hint('Could not connect','Check the host, VPN, DNS and TLS configuration. The browser could not load the intended page.')
  if (count > 1) return hint('Ambiguous target','Multiple elements matched this step. Select a unique control or re-record it.')
  if (count === 1 && visible === false) return hint('Hidden element','The target exists but is hidden. Check the selected tab, permissions and responsive layout.')
  if (kind === 'data' && mismatch) return hint('Unexpected sample value','Check the tenant, filters and seeded values. The record appeared with different text.')
  if (kind === 'data' && count === 0) return hint('Sample record or control missing','Check that the sample exists in this tenant, then verify the selector against the current page.')
  if (count === 0 && timeout) return hint('Expected element missing','Check for a changed selector or an unexpected page. Re-record this step if the control moved.')
  if (timeout && kind === 'integration') return hint('No matching response in time','Confirm the request fires, then check its method, route and response time.')
  if (mismatch) return hint('Unexpected page content','The visible result differs from the expected text. Check the selected record and recent UI changes.')
  return {}
}
async function explain(page,action,step,error,saved) {
  const evidence = {kind:step.kind, saved, status:error.httpStatus, timeout:error.name==='TimeoutError',
    network:/net::ERR_/.test(error.message), mismatch:step.problem.includes('visible text did not match')}
  const selector = action.visible || action.text || action.click || action.fill || action.press || action.count
  try {
    if (selector) {
      const loc = page.locator(selector)
      evidence.count = await loc.count()
      if (evidence.count === 1) evidence.visible = await loc.isVisible()
    }
    if (step.kind !== 'auth' || saved) evidence.login = await page.locator('input[type=password]:visible').count() > 0
  } catch { /* Page closed, inaccessible or selector invalid. */ }
  return diagnosis(evidence)
}
module.exports = {diagnosis,explain}
