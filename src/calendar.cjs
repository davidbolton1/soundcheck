'use strict'
const fs = require('node:fs')
const path = require('node:path')
const {Worker, workerData, parentPort, isMainThread} = require('node:worker_threads')

const minute = 60000
const day = minute * 1440
const limit = 5 * 1024 * 1024
const poll = 5 * minute

// ICAL.js resolves embedded VTIMEZONE components. Exports often include only
// a TZID, so resolve that wall time with the system's IANA time zone data.
function instant(t, tzid, zones) {
  if (t.zone.tzid !== 'floating') return t.toUnixTime() * 1000
  if (!tzid) return +new Date(t.year, t.month-1, t.day, t.hour, t.minute, t.second)
  if (!zones.has(tzid)) zones.set(tzid, new Intl.DateTimeFormat('en-US', {
    timeZone:tzid, hourCycle:'h23', year:'numeric', month:'numeric', day:'numeric',
    hour:'numeric', minute:'numeric', second:'numeric'
  }))
  const wall = Date.UTC(t.year, t.month-1, t.day, t.hour, t.minute, t.second)
  let utc = wall
  for (let i = 0; i < 4; i++) {
    const parts = zones.get(tzid).formatToParts(utc)
    const p = Object.fromEntries(parts.map(({type,value}) => [type,Number(value)]))
    const offset = wall - Date.UTC(p.year,p.month-1,p.day,p.hour,p.minute,p.second)
    if (!offset) return utc
    utc += offset
  }
  // A nonexistent local time during a daylight-saving jump is not a valid slot.
  return NaN
}

function meetings(text, keyword, now) {
  const ICAL = require('ical.js')
  const root = new ICAL.Component(ICAL.parse(text.trim()))
  if (root.name !== 'vcalendar') throw Error('Not a calendar')
  if (root.getFirstPropertyValue('method')?.toUpperCase() === 'CANCEL') return []
  const zones = new Map(), excluded = new Map(), starts = new Set()
  const events = root.getAllSubcomponents('vevent')
  const get = (event, key) => event.getFirstPropertyValue(key)
  const zone = prop => prop?.getParameter('tzid')
  const until = now + 14 * day
  // Process overrides by UID first. A moved/cancelled occurrence suppresses the
  // original slot even if its replacement no longer matches the title filter.
  const titles = new Map()
  for (const event of events) {
    const uid = get(event,'uid')
    const ref = event.getFirstProperty('recurrence-id')
    if (!ref) {
      if (uid) titles.set(uid, get(event,'summary'))
      continue
    }
    if (!excluded.has(uid)) excluded.set(uid, new Set())
    excluded.get(uid).add(instant(ref.getFirstValue(), zone(ref), zones))
  }
  for (const event of events) {
    const start = get(event,'dtstart')
    if (!start || start.isDate || get(event,'status')?.toUpperCase() === 'CANCELLED') continue
    const uid = get(event,'uid')
    const title = get(event,'summary') ?? titles.get(uid) ?? ''
    if (!title.toLowerCase().includes(keyword.toLowerCase())) continue
    const tzid = zone(event.getFirstProperty('dtstart'))
    const skip = event.hasProperty('recurrence-id') ? new Set() : (excluded.get(uid) || new Set())
    for (const p of event.getAllProperties('exdate')) {
      for (const d of p.getValues()) skip.add(instant(d, zone(p) || tzid, zones))
    }
    function include(time) {
      const value = instant(time,tzid,zones)
      if (value > now && value <= until && !skip.has(value)) starts.add(value)
      return value
    }
    const item = new ICAL.Event(event,{exceptions:[]})
    if (!item.isRecurring()) {
      include(start)
      continue
    }
    // A sub-hourly recurrence is unsuitable for triggering real browser actions.
    if (event.getAllProperties('rrule').some(p =>
      !['DAILY','WEEKLY','MONTHLY','YEARLY'].includes(p.getFirstValue().freq))) continue
    const iter = item.iterator()
    for (let i = 0; i < 20000; i++) {
      const value = iter.next()
      if (!value || include(value) > until) break
      if (i === 19999) throw Error('Calendar expansion exhausted')
    }
  }
  return [...starts].sort((a,b) => a-b)
}

// Isolate parsing and expansion from the HTTP server. Only timestamps leave
// the worker, including when malformed input makes the parser throw.
if (!isMainThread && workerData?.soundcheckCalendar) {
  try { parentPort.postMessage(meetings(workerData.text,workerData.keyword,workerData.now)) }
  catch { parentPort.postMessage(null) }
}
function parse(text, keyword, now) {
  return new Promise((resolve,reject) => {
    const worker = new Worker(__filename, {
      workerData:{soundcheckCalendar:true,text,keyword,now},
      resourceLimits:{maxOldGenerationSizeMb:96}
    })
    const timer = setTimeout(() => { void worker.terminate(); reject(Error()) }, 5000)
    worker.once('exit', () => {clearTimeout(timer); reject(Error())})
    worker.once('error', () => reject(Error()))
    worker.once('message', result => result ? resolve(result) : reject(Error()))
  })
}

function reader(source) {
  if (typeof source !== 'string' || !source.trim()) throw Error('Supply an .ics file or env:NAME.')
  if (source === 'env' || source.startsWith('env:')) {
    const name = source === 'env' ? 'SOUNDCHECK_CALENDAR_URL' : source.slice(4)
    let url
    try { url = new URL(process.env[name]) } catch {}
    if (!url || url.protocol !== 'https:' || url.username || url.password) {
      throw Error('Set the calendar environment variable to a private HTTPS feed URL.')
    }
    return async signal => {
      const response = await fetch(url,{signal, redirect:'error',headers:{Accept:'text/calendar'}})
      if (!response.ok || !response.body) throw Error()
      let size = 0
      const chunks = []
      for await (const chunk of response.body) {
        size += chunk.length
        if (size > limit) throw Error()
        chunks.push(chunk)
      }
      return Buffer.concat(chunks).toString('utf8')
    }
  }
  if (/^[a-z]+:\/\//i.test(source) || !/\.ics$/i.test(source)) {
    throw Error('Use a local .ics file or env:NAME. Keep feed URLs out of command arguments.')
  }
  return async signal => {
    const stat = await fs.promises.stat(source)
    if (!stat.isFile() || stat.size > limit) throw Error()
    return fs.promises.readFile(source,{signal,encoding:'utf8'})
  }
}

function watchCalendar({source,keyword='demo',lead=15,dir,run,now=Date.now}) {
  if (typeof keyword !== 'string' || !keyword.trim()) throw Error('Supply a non-empty calendar keyword.')
  if (!Number.isInteger(lead) || lead < 1 || lead > 1440) throw Error('Use a calendar lead of 1–1440 minutes.')
  if (!dir || typeof run !== 'function') throw Error('A plan directory and run function are required.')
  const read = reader(source)
  const folder = path.join(dir,'calendar')
  const receipt = ms => path.join(folder, String(ms) + '.slot')
  const state = {next:null,checked:null,lead,error:null}
  const stop = new AbortController()
  let timer, active
  async function check() {
    clearTimeout(timer)
    try {
      const signal = AbortSignal.any([stop.signal,AbortSignal.timeout(12000)])
      const dates = await parse(await read(signal), keyword.trim(), now())
      if (stop.signal.aborted) return
      state.checked = now()
      state.next = null
      state.error = null
      fs.mkdirSync(folder, {recursive:true,mode:0o700})
      for (const name of fs.readdirSync(folder)) {
        if (/^\d{13}\.slot$/.test(name) && Number(name.split('.')[0]) < now() - day) {
          fs.rmSync(path.join(folder,name),{force:true})
        }
      }
      for (const date of dates) {
        if (stop.signal.aborted) return
        const at = date - lead * minute
        if (at < now() - minute || date <= now() || fs.existsSync(receipt(date))) continue
        if (at > now()) {
          state.next = at
          break
        }
        // Claim before launching. Concurrent desks and restarts share a single
        // empty receipt per plan and meeting start, even if the lead changes.
        try { fs.writeFileSync(receipt(date),'',{flag:'wx',mode:0o600}) }
        catch (e) { if (e.code === 'EEXIST') continue; throw e }
        try {
          if (await run() === false) state.error = 'Calendar check skipped. Another run is active.'
        } catch { state.error = 'Calendar check could not launch. Run manually.' }
      }
    } catch {
      state.next = null
      state.error = 'Calendar unavailable. Check the source, format and local storage. Retrying in five minutes.'
    } finally {
      if (!stop.signal.aborted) {
        const delay = state.next === null ? poll : Math.min(poll, Math.max(1,state.next - now()))
        timer = setTimeout(refresh,delay)
        timer.unref()
      }
    }
  }
  function refresh() {
    if (stop.signal.aborted) return Promise.resolve()
    if (!active) active = check().finally(() => {active = null})
    return active
  }
  void refresh()
  return {
    status:() => ({...state}), refresh,
    close() { stop.abort(); clearTimeout(timer) }
  }
}
module.exports = {watchCalendar, meetings}
