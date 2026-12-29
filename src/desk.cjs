'use strict'
const http = require('node:http')
const fs = require('node:fs')
const {randomBytes} = require('node:crypto')
const {pending} = require('./runner.cjs')
const {watchCalendar} = require('./calendar.cjs')
const {library} = require('./library.cjs')
const {storage,documentFor} = require('./store.cjs')
const {launch} = require('./launch.cjs')

async function desk(plan, store, {port=0,headed=false,execute=launch,calendar,libraryOptions,planFile}={}) {
  const originalStore=store
  const plans=library(plan,libraryOptions)
  let key, demo, idle, current, recording, watcher
  let origin, active, timer, schedule, error
  function select(id) {
    const entry=plans.get(id)
    if (!entry || (calendar && id!=='start')) return false
    const archive=id==='start' ? originalStore : storage(entry.plan,libraryOptions?.root)
    current=id
    store=archive
    plan=entry.plan
    demo=plan.baseURL==='$DEMO'
    idle={name:plan.name,status:'idle',steps:pending(plan)}
    key=randomBytes(24).toString('hex')
    error=undefined
    return true
  }
  select('start')
  async function begin(input) {
    const controller=recording=new AbortController()
    error=undefined
    try {
      const id=await plans.capture(input,controller.signal)
      if (id && !controller.signal.aborted) select(id)
    } catch {
      error='Recording could not start or save. Check your URL, Chromium installation and desktop display.'
    } finally { recording=undefined }
  }
  function state() {
    return {active,schedule,error,current,recording:!!recording,calendar:watcher?.status(),history:store.history(),hasReference:store.hasReference()}
  }
  async function start(fault) {
    if (active || recording) return false
    error = undefined
    active = {...idle,status:'running'}
    try {
      await execute(plan, store, {fault,headed,progress:run => {active=run}})
    } catch (e) {
      error = e?.message?.startsWith('No saved session') ? 'Sign in with the login command shown below, then restart the desk.' :
        'Run could not finish. Check that Chromium is installed, your session exists and the report folder is writable.'
      console.error(error)
    } finally { active = undefined }
    return true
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
        const entry=plans.get(current)
        return send(200,documentFor({mode:'desk',demo,key,run:idle,current,
          plans:calendar ? [] : plans.list(),file:entry.file || (current==='start'?planFile:undefined),session:plan.session,
          needsLogin:!!plan.session && !store.epoch,calendar:!!calendar}),'text/html')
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
      if (url.pathname==='/calendar' && watcher) {
        await watcher.refresh()
        return send(200,state())
      }
      if (url.pathname === '/abort') {
        recording?.abort()
        return send(200,state())
      }
      if (url.pathname === '/cancel') {cancel();return send(200,state())}
      if (active || schedule || recording) return send(409,{})
      if (url.pathname==='/approve') {
        if (!store.approve(url.searchParams.get('id'))) return send(409,{})
        return send(200,{...state(),reload:true})
      }
      if (url.pathname==='/select') {
        if(!select(url.searchParams.get('id'))) return send(400,{})
        return send(200,{...state(),reload:true})
      }
      if (url.pathname==='/record' && !calendar) {
        let body=''
        for await (const chunk of req) {
          body+=chunk
          if (body.length>4096) return send(413,{})
        }
        if (req.headers['x-soundcheck']!==key || active || schedule || recording) return send(409,{})
        let input
        try { input=JSON.parse(body) } catch { return send(400,{}) }
        void begin(input)
        return send(202,state())
      }
      const fault = url.searchParams.get('fault') || 'none'
      if (fault==='layout' && !store.hasReference()) return send(400,{})
      if (!(demo ? ['none','auth','data','integration','layout'] : ['none']).includes(fault)) return send(400,{})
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
  if (calendar) watcher=watchCalendar({...calendar,dir:store.dir,run:()=>{
    if (active || recording || schedule) return false
    void start('none')
    return true
  }})
  server.once('close',()=>{cancel();watcher?.close();recording?.abort()})
  await new Promise((resolve,reject) => {
    server.once('error',e=>{watcher?.close();reject(e)})
    server.listen(port,'127.0.0.1',resolve)
  })
  origin = 'http://127.0.0.1:' + server.address().port
  return {server,origin}
}
module.exports = {desk}
