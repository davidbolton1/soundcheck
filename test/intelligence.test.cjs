'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {launch} = require('../src/launch.cjs')
const {storage} = require('../src/store.cjs')
const {summary} = require('../src/runner.cjs')
const {diagnosis,explain} = require('../src/diagnosis.cjs')
const {inspectVisuals} = require('../src/visual.cjs')
const sample = require('../demo/plan.json')

function fixture(t,plan) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'soundcheck-intelligence-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  return storage(plan,dir)
}

test('a layout change stays under review across repeat runs and requires explicit approval',
  {timeout:90000}, async t=>{
    const store = fixture(t,sample)
    const {run:healthy} = await launch(sample,store)
    assert.equal(healthy.status,'passed')
    assert.equal(store.reference().id,healthy.id)
    assert.equal(store.approve(healthy.id),false)

    const layout = () => launch(sample,store,{fault:'layout'})
    const {run:first,files} = await layout()
    assert.equal(first.status,'review')
    assert.ok(first.steps.every(s=>s.status==='passed'))
    assert.deepEqual(first.changed,[3,4])
    for (const index of first.changed) {
      const step = first.steps[index-1]
      assert.ok(step.visual.changed && step.visual.percent > 0)
      assert.ok(step.overlay?.startsWith('data:image/jpeg;base64,'))
      assert.ok(step.overlay !== step.image)
    }
    if (process.env.SOUNDCHECK_SAMPLE_DIR) {
      const output=path.resolve(process.env.SOUNDCHECK_SAMPLE_DIR)
      fs.mkdirSync(output,{recursive:true})
      fs.copyFileSync(files.report,path.join(output,'Soundcheck-Layout-Shift.html'))
    }
    const report = fs.readFileSync(files.json,'utf8')
    assert.deepEqual(JSON.parse(report),summary(first))
    assert.doesNotMatch(report,/data:image|"overlay"|"image"|demo-only|rae@floe\.test/)
    assert.equal(store.backupFor(first).id,healthy.id)

    const {run:repeat,files:repeatFiles} = await layout()
    assert.equal(repeat.status,'review')
    assert.equal(repeat.referenceId,healthy.id)
    assert.deepEqual(repeat.changed,first.changed)
    assert.equal(store.approve(first.id),false,'stale review cannot replace the baseline')
    assert.equal(store.reference().id,healthy.id)
    assert.equal(store.approve(repeat.id),true)
    assert.equal(store.approve(repeat.id),false)
    const approved = store.reference()
    assert.equal(approved.id,repeat.id)
    assert.equal(approved.status,'passed')
    assert.ok(Date.parse(approved.approvedAt))
    assert.equal(JSON.parse(fs.readFileSync(repeatFiles.json,'utf8')).status,'passed')
    assert.equal(store.history()[0].status,'passed')

    const {run:accepted} = await layout()
    assert.equal(accepted.referenceId,repeat.id)
    assert.equal(accepted.status,'passed')
    assert.deepEqual(accepted.changed,[])

    // The outage also reverts the layout. A failed check outranks a visual diff.
    const {run:failure} = await launch(sample,store,{fault:'integration'})
    assert.equal(failure.status,'failed')
    assert.equal(failure.failed,4)
    assert.match(failure.steps[3].diagnosis,/503/)
    assert.equal(store.approve(failure.id),false)
    assert.equal(store.reference().id,repeat.id)
    assert.equal(store.backupFor(failure).id,accepted.id)
  })

test('incomplete visual evidence cannot be approved or displace a working backup', async t=>{
  const store = fixture(t,sample)
  const baseline = {status:'passed',steps:[{status:'passed',image:'original'}]}
  store.save(baseline)
  const run = {status:'passed',steps:[{status:'passed',capture:'missing'}]}
  await inspectVisuals(null,run,baseline,sample)
  assert.equal(run.status,'review')
  assert.equal(run.visualIncomplete,true)
  store.save(run)
  assert.equal(store.approve(run.id),false)
  assert.equal(store.reference().id,baseline.id)
  assert.equal(store.backupFor(run).id,baseline.id)
})

test('diagnosis distinguishes session, permission, data, selector and service failures',async ()=>{
  for (const [evidence,expected] of [
    [{status:403,login:true,saved:true},/access denied/i],
    [{status:401,saved:true},/saved session/i],
    [{status:401},/sign-in rejected/i],
    [{status:429},/rate limit/i],
    [{status:503},/service unavailable/i],
    [{kind:'data',count:0,timeout:true},/sample record/i],
    [{kind:'data',mismatch:true,count:1},/sample value/i],
    [{count:1,visible:false},/hidden/i],
    [{count:3},/ambiguous/i],
    [{kind:'integration',timeout:true},/response/i]
  ]) {
    const result = diagnosis(evidence)
    assert.match(result.diagnosis,expected)
    assert.ok(result.fix)
  }
  const error = Error('net::ERR_CONNECTION_REFUSED at https://internal.example/?token=private-value')
  const result = await explain({locator(){throw Error('page closed')}},{goto:'/'},
    {kind:'navigation',problem:'Navigation failed'},error,false)
  assert.match(result.diagnosis,/connect/i)
  assert.doesNotMatch(JSON.stringify(result),/internal\.example|private-value|token=/)
})

test('rejected credentials never enter progress, diagnosis, or the saved summary',
  {timeout:30000},async t=>{
    const plan = structuredClone(sample)
    const key = 'SOUNDCHECK_INTELLIGENCE_PASSWORD'
    const previous = process.env[key]
    t.after(()=>{if (previous === undefined) delete process.env[key]; else process.env[key] = previous})
    process.env[key] = 'invalid-private-password'
    plan.steps[1].actions[1] = {fill:'#pass',env:key}
    const progress = []
    const {run,files} = await launch(plan,fixture(t,plan),{progress:s=>progress.push(s)})
    assert.equal(run.failed,2)
    assert.match(run.steps[1].diagnosis,/401/)
    assert.match(run.steps[1].problem,/HTTP 401/)
    assert.equal(progress.length,2)
    const report = fs.readFileSync(files.json,'utf8')
    assert.deepEqual(JSON.parse(report),summary(run))
    assert.doesNotMatch(JSON.stringify(progress)+report,/invalid-private-password|rae@floe\.test|data:image|Set-Cookie|floe=/i)
  })
