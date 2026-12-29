'use strict'
const {randomUUID} = require('node:crypto')
const {chromium} = require('playwright')
const fs = require('node:fs')
const readline = require('node:readline/promises')
const {startDemo} = require('../demo/server.cjs')
const {inspectVisuals} = require('./visual.cjs')
const {rehearse} = require('./runner.cjs')
const {writePrivate} = require('./store.cjs')
const {resolveURL} = require('./plan.cjs')

function stateFor(plan, store) {
  if (!store.session) return undefined
  if (!fs.existsSync(store.session)) throw Error('No saved session. Run the login command first.')
  const saved = JSON.parse(fs.readFileSync(store.session, 'utf8'))
  if (!saved.epoch || saved.epoch !== store.epoch) throw Error('Session changed. Restart the desk before rehearsing.')
  if (saved.origin !== resolveURL(plan.baseURL).origin) throw Error('Session origin changed. Choose another session name or sign in again.')
  return saved.state
}
async function login(plan, store) {
  if (!store.session) throw Error('Set a session name on a non-sample plan first.')
  const browser = await chromium.launch({headless:false})
  const prompt = readline.createInterface({input:process.stdin,output:process.stdout})
  try {
    const context = await browser.newContext()
    const page = await context.newPage()
    await page.goto(plan.baseURL, {waitUntil:'domcontentloaded'})
    await prompt.question('Sign in with a demo account. Return to the demo, then press Enter to save this session. ')
    const origin = resolveURL(plan.baseURL).origin
    if (resolveURL(page.url()).origin !== origin) throw Error('Return to the demo before saving.')
    const state = await context.storageState({indexedDB:true})
    writePrivate(store.session, JSON.stringify({origin,state,epoch:randomUUID()}))
    console.log('Saved the session locally. Run your plan to verify access.')
  } finally {
    prompt.close()
    await browser.close()
  }
}
async function launch(plan, store, {fault='none', headed=false, progress}={}) {
  if (fault !== 'none' && plan.baseURL !== '$DEMO') throw Error('Failure drills only work with the sample.')
  if (fault==='layout' && !store.reference()) throw Error('Run the healthy demo first to save a visual reference.')
  const storageState = stateFor(plan,store)
  const demo = plan.baseURL === '$DEMO' ? await startDemo(fault) : null
  let browser
  try {
    browser = await chromium.launch({headless:!headed})
    const context = await browser.newContext({viewport:{width:1360,height:840},storageState,acceptDownloads:false})
    const page = await context.newPage()
    const run = await rehearse(page,plan,{base:demo?.url || plan.baseURL,progress})
    if (demo) run.fault = fault
    await inspectVisuals(browser,run,store.reference(),plan)
    const files = store.save(run)
    return {run,files}
  } finally {
    try { await browser?.close() } finally { await demo?.close() }
  }
}
module.exports = {launch,login,stateFor}
