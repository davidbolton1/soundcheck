'use strict'
const http = require('node:http')
const fs = require('node:fs')
const {randomBytes} = require('node:crypto')
const {pending} = require('./runner.cjs')
const {launch} = require('./launch.cjs')
const {documentFor} = require('./store.cjs')

async function desk(plan, store, {port=0,headed=false,execute=launch}={}) {
  const key = randomBytes(24).toString('hex')
  const demo = plan.baseURL === '$DEMO'
  const idle = {name:plan.name,status:'idle',steps:pending(plan)}
  let origin, active, timer, schedule, error
  function state() {
    return {active, schedule, error, history:store.history()}
  }
  async function start(fault) {
    if (active) return
    error = undefined
    active = {...idle,status:'running'}
    try {
      await execute(plan, store, {fault,headed,progress:run => {active=run}})
    } catch {
      error = 'Run could not finish. Check that Chromium is installed, your session exists and the report folder is writable.'
      console.error(error)
    } finally { active = undefined }
  }
  function cancel() {
    clearTimeout(timer)
    schedule = undefined
  }
  const server = http.createServer(async (req,res) => {
    function send(code, value, type='application/json') {
      res.writeHead(code, {'Content-Type':type + '; charset=utf-8','Cache-Control':'no-store',
        'X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'no-referrer',
        'Content-Security-Policy':"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"})
      res.end(type === 'application/json' ? JSON.stringify(value) : value)
    }
    try {
      if ('http://' + req.headers.host !== origin || (req.headers.origin && req.headers.origin !== origin)) return send(403,{})
      const url = new URL(req.url,origin)
      if (req.method === 'GET' && url.pathname === '/') {
        return send(200,documentFor({mode:'desk',demo,key,run:idle}),'text/html')
      }
      if (req.headers['x-soundcheck'] !== key) return send(403,{})
      if (req.method === 'GET' && url.pathname === '/state') return send(200,state())
      if (req.method === 'GET' && ['/run','/report'].includes(url.pathname)) {
        const run = store.load(url.searchParams.get('id'))
        if (!run) return send(404,{})
        if (url.pathname === '/report') return send(200, fs.readFileSync(store.file(run.id,'html')),'text/html')
        const backup = store.backupFor(run)
        return send(200,{run,backup:backup === run ? null : backup})
      }
      if (req.method !== 'POST' || req.headers.origin !== origin) return send(403,{})
      if (url.pathname === '/cancel') {cancel();return send(200,state())}
      const fault = url.searchParams.get('fault') || 'none'
      if (!(demo ? ['none','auth','data','integration'] : ['none']).includes(fault)) return send(400,{})
      if (active || schedule) return send(409,{})
      if (url.pathname === '/start') {
        void start(fault)
        return send(202,state())
      }
      if (url.pathname === '/schedule') {
        const at = Number(url.searchParams.get('at'))
        const delay = at - Date.now()
        if (!Number.isSafeInteger(at) || delay < 1000 || delay > 7*86400000) return send(400,{})
        schedule = {at,fault}
        error = undefined
        timer = setTimeout(() => {
          cancel()
          if (Date.now() - at > 60000) error = 'Missed the scheduled start. Run again when ready.'
          else void start(fault)
        },delay)
        return send(200,state())
      }
      return send(404,{})
    } catch { return send(500,{}) }
  })
  server.once('close',cancel)
  await new Promise((resolve,reject) => {
    server.once('error',reject)
    server.listen(port,'127.0.0.1',resolve)
  })
  origin = 'http://127.0.0.1:' + server.address().port
  return {server,origin}
}
module.exports = {desk}
