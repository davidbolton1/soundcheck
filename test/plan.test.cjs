'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const {validate} = require('../src/plan.cjs')
const {storage,writePrivate,documentFor} = require('../src/store.cjs')
const {rehearse,pending} = require('../src/runner.cjs')
const sample = require('../demo/plan.json')

test('sample validates, mistakes are caught before a browser launches',()=>{
  assert.equal(validate(sample),sample)
  for (const patch of [
    {click:'#submit'}, {text:'#price'}, {response:'/quote',status:200},
    {visible:'#seller',typo:2}, {count:'tr',min:-1}, {path:'https://bad.example/'}
  ]) {
    const p = structuredClone(sample)
    p.steps[0].actions[1] = patch
    assert.throws(()=>validate(p))
  }
  assert.throws(()=>validate({...sample,steps:[]}))
  assert.throws(()=>validate({...sample,baseURL:'file:///tmp/foo'}))
  assert.throws(()=>validate({...sample,baseURL:'https://u:p@example.org'}))
  assert.throws(()=>validate({...sample,session:'../escape',baseURL:'https://test.example'}))
})

test('a failed capture never retries with the privacy masks removed',async()=>{
  const p={...sample,steps:[sample.steps[0]],mask:['.private']}
  let count=0,masked=false
  const page = {
    goto:async()=>null,locator:s=>({s,waitFor:async()=>{}}),
    screenshot:async options=>{
      count++
      masked=options.mask.some(loc=>loc.s==='.private')
      throw Error('simulated capture error')
    }
  }
  const r=await rehearse(page,p,{base:'http://127.0.0.1'})
  assert.equal(count,1)
  assert.equal(masked,true)
  assert.equal(r.steps[0].capture,'missing')
  assert.equal(r.steps[0].image,undefined)
})

test('secrets and raw browser exceptions stay out of the record',async()=>{
  const secret='private-not-for-report'
  const plan={name:'Login',baseURL:'https://example.test',capture:false,steps:[
    {name:'Sign in',kind:'auth',actions:[{goto:'/'},{fill:'input',env:'DEMO_VALUE'},{visible:'#profile'}]}
  ]}
  let called=false
  const page={goto:async()=>null,url:()=>plan.baseURL,waitForTimeout:async()=>{},
    locator:()=>({fill:async v=>{called=true;throw Error(v)}})}
  const run=await rehearse(page,plan,{env:{DEMO_VALUE:secret}})
  assert.equal(called,true)
  assert.equal(run.failed,1)
  assert.equal(run.steps[0].action,2)
  assert.ok(!JSON.stringify(run).includes(secret))
  called=false
  page.url=()=> 'https://elsewhere.test'
  const blocked=await rehearse(page,plan,{env:{DEMO_VALUE:secret}})
  assert.equal(called,false)
  assert.match(blocked.steps[0].problem,/Refused/)
})

test('script-like data is inert and session changes isolate backups',t=>{
  const root = fs.mkdtempSync(path.join(os.tmpdir(),'soundcheck-'))
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
  const p={...sample,baseURL:'https://example.test',session:'dev'}
  const store=storage(p,root)
  writePrivate(store.session,JSON.stringify({epoch:'one'}))
  const first=storage(p,root)
  writePrivate(store.session,JSON.stringify({epoch:'two'}))
  assert.notEqual(first.dir,storage(p,root).dir)
  const name='</script><script>oops()</script>/*script*/'
  const html=documentFor({mode:'offline',run:{name,steps:pending(sample)}})
  assert.ok(!html.includes('oops()</script>'))
  const data=html.split('id="data">')[1].split('</script>')[0]
  assert.equal(JSON.parse(data).run.name,name)
})
