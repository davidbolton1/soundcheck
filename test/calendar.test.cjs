'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {watchCalendar,meetings} = require('../src/calendar.cjs')

const day = Date.parse('2026-03-06T00:00:00Z')
const calendar = (...events) => ['BEGIN:VCALENDAR','VERSION:2.0',...events,'END:VCALENDAR'].join('\r\n')
const event = (...fields) => ['BEGIN:VEVENT',...fields,'END:VEVENT'].join('\r\n')
const sample = calendar(event('UID:customer','DTSTART:20260306T150000Z','SUMMARY:Private demo with client'))
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'soundcheck-calendar-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const source = path.join(dir,'events.ics')
  fs.writeFileSync(source,sample)
  return {source,dir}
}
test('calendar matches folded titles only, excluding all-day, cancelled and past events', () => {
  const text = calendar(
    event('UID:a','DTSTART:20260306T150000Z','SUMMARY:Customer DE',' MO'),
    event('UID:b','DTSTART:20260308T170000Z','DESCRIPTION:Demo','SUMMARY:Quarterly review'),
    event('UID:c','DTSTART;VALUE=DATE:20260307','SUMMARY:Demo'),
    event('UID:d','DTSTART:20260307T150000Z','SUMMARY:Demo','STATUS:CANCELLED'),
    event('UID:e','DTSTART:20260301T010000Z','SUMMARY:Demo'))
  assert.deepEqual(meetings(text,'demo',day),[Date.parse('2026-03-06T15:00:00Z')])
})
test('calendar applies daylight saving changes, exclusions and moved occurrences', () => {
  const text = calendar(
    event('UID:series','SUMMARY:Demo','DTSTART;TZID=America/New_York:20260307T090000',
      'RRULE:FREQ=DAILY;COUNT=5','EXDATE;TZID=America/New_York:20260308T090000'),
    event('UID:series','RECURRENCE-ID:20260310T130000Z','DTSTART:20260310T140000Z'),
    event('UID:series','RECURRENCE-ID:20260311T130000Z','STATUS:CANCELLED'))
  assert.deepEqual(meetings(text,'demo',day),[
    '2026-03-07T14:00:00Z','2026-03-09T13:00:00Z','2026-03-10T14:00:00Z'
  ].map(Date.parse))
})
test('calendar timer launches once, even across desk restarts, without persisting titles', async t => {
  const {dir,source} = fixture(t)
  const due = Date.parse('2026-03-06T14:45:00Z')
  let clock = due - 100, runs = 0, done
  const fired = new Promise(resolve=>{done=resolve})
  const args = {dir,source,now:()=>clock,run:()=>{runs++;done();return true}}
  const watcher = watchCalendar(args)
  t.after(()=>watcher.close())
  await watcher.refresh()
  assert.deepEqual(watcher.status(), {next:due,checked:clock,lead:15,error:null})
  clock = due
  let timer
  try {
    await Promise.race([fired,new Promise((_,reject)=>{
      timer = setTimeout(()=>reject(Error('calendar did not launch')),4000)
    })])
  } finally { clearTimeout(timer) }
  watcher.close()
  const again = watchCalendar(args)
  t.after(()=>again.close())
  await again.refresh()
  assert.equal(again.status().next,null)
  assert.equal(runs,1)
  const receipts = fs.readdirSync(path.join(dir,'calendar'))
  assert.equal(receipts.length,1)
  assert.match(receipts[0],/^\d+\.slot$/)
  assert.equal(fs.statSync(path.join(dir,'calendar',receipts[0])).size,0)
})
test('calendar refresh removes cancelled appointments and refuses to use a stale schedule',async t=>{
  const {dir,source} = fixture(t)
  let clock = day, runs = 0
  const watcher = watchCalendar({dir,source,now:()=>clock,run:()=>runs++})
  t.after(()=>watcher.close())
  await watcher.refresh()
  assert.ok(watcher.status().next)
  clock = watcher.status().next
  fs.writeFileSync(source,calendar())
  await watcher.refresh()
  assert.equal(watcher.status().next,null)
  assert.equal(runs,0)
  fs.writeFileSync(source,'Private data')
  await watcher.refresh()
  assert.match(watcher.status().error,/unavailable/)
  assert.doesNotMatch(JSON.stringify(watcher.status()),/Private|events\.ics/)
  assert.equal(runs,0)
})
test('calendar rejects inline feeds and insecure URLs and never discloses a private URL',async t=>{
  const {dir} = fixture(t)
  const options={dir,run:()=>true,source:'env:SOUNDCHECK_CALENDAR_TEST'}
  assert.throws(()=>watchCalendar({...options,source:'https://private.example/secret.ics'}),/env:NAME/)
  t.after(()=>{delete process.env.SOUNDCHECK_CALENDAR_TEST})
  process.env.SOUNDCHECK_CALENDAR_TEST = 'http://private.example/secret'
  assert.throws(()=>watchCalendar(options),/HTTPS/)
  process.env.SOUNDCHECK_CALENDAR_TEST = 'https://private.example/secret'
  t.mock.method(globalThis,'fetch',async (url,config)=>{
    assert.equal(config.redirect,'error')
    throw Error(String(url))
  })
  const watcher = watchCalendar(options)
  t.after(()=>watcher.close())
  await watcher.refresh()
  assert.match(watcher.status().error,/unavailable/)
  assert.doesNotMatch(JSON.stringify(watcher.status()),/private|secret/)
})
test('calendar accepts private HTTPS feeds without forwarding event details', async t => {
  const {dir} = fixture(t)
  const name = 'SOUNDCHECK_CALENDAR_FEED_TEST'
  const previous = process.env[name]
  t.after(()=>{if (previous === undefined) delete process.env[name]; else process.env[name] = previous})
  process.env[name] = 'https://private.example/calendar.ics?secret=123'
  const request = t.mock.method(globalThis,'fetch',async ()=>new Response(sample))
  const watcher = watchCalendar({source:'env:'+name, dir, run:()=>true, now:()=>day})
  t.after(()=>watcher.close())
  await watcher.refresh()
  assert.equal(request.mock.callCount(),1)
  assert.equal(watcher.status().next, Date.parse('2026-03-06T14:45:00Z'))
  assert.doesNotMatch(JSON.stringify(watcher.status()),/Private|secret|customer|example/)
})
test('calendar honors embedded custom time zones', () => {
  const zone = ['BEGIN:VTIMEZONE','TZID:Custom/Test','BEGIN:STANDARD','DTSTART:19700101T000000',
    'TZOFFSETFROM:+0430','TZOFFSETTO:+0430','TZNAME:Example','END:STANDARD','END:VTIMEZONE'].join('\r\n')
  const text = calendar(zone,event('UID:x','SUMMARY:Demo','DTSTART;TZID=Custom/Test:20260306T150000'))
  assert.deepEqual(meetings(text,'demo',day),[Date.parse('2026-03-06T10:30:00Z')])
})
