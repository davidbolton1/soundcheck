'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const {pathToFileURL} = require('node:url')
const {chromium} = require('playwright')
const {launch} = require('../src/launch.cjs')
const {storage} = require('../src/store.cjs')
const {desk} = require('../src/desk.cjs')
const sample = require('../demo/plan.json')

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(),'soundcheck-browser-'))
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
  return storage(sample,root)
}

test('rehearse Floe, isolate failures and open a disconnected backup on a phone', {timeout:90000},async t=>{
  const store = fixture(t)
  const {run:pass} = await launch(sample,store)
  assert.equal(pass.status,'passed',JSON.stringify(pass.steps.find(s=>s.status==='failed')))
  assert.ok(pass.steps.every(s=>s.image?.startsWith('data:image/jpeg;base64,')))
  for(const [fault,number] of [['auth',2],['data',3],['integration',4]]) {
    const {run,files} = await launch(sample,store,{fault})
    assert.equal(run.failed,number)
    assert.equal(run.backupId,pass.id)
    assert.equal(run.steps[number-1].capture,'ok')
    assert.ok(run.steps.slice(number).every(s=>s.status==='skipped'))
    const json = fs.readFileSync(files.json,'utf8')
    assert.ok(!json.includes('demo-only') && !json.includes('image/jpeg'))
    if (fault==='integration') assert.match(run.steps[3].problem,/HTTP 503/)
  }
  const saved = store.history()[0]
  const browser = await chromium.launch()
  t.after(()=>browser.close())
  const page = await browser.newPage({viewport:{width:375,height:812}})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.context().setOffline(true)
  await page.goto(pathToFileURL(store.file(saved.id,'html')).href)
  assert.equal(await page.locator('.step').count(),5)
  assert.equal(await page.locator('#rescue').isVisible(),true)
  assert.equal(await page.evaluate(()=>document.body.scrollWidth<=innerWidth),true)
  const image=page.locator('#monitor img')
  const before=await image.getAttribute('src')
  await page.getByRole('button',{name:'Last pass'}).click()
  assert.notEqual(before,await image.getAttribute('src'))
  await page.locator('#present').click()
  await page.locator('#next').click()
  assert.match(await page.locator('#caption').innerText(),/^2 \/ 5/)
  await page.keyboard.press('ArrowLeft')
  assert.match(await page.locator('#caption').innerText(),/^1 \/ 5/)
  await page.keyboard.press('Escape')
  assert.deepEqual(errors,[])

  // Export only this test's disposable Floe fixture. Never read a user's archive.
  if (process.env.SOUNDCHECK_SAMPLE_DIR) {
    const output = path.resolve(process.env.SOUNDCHECK_SAMPLE_DIR)
    fs.mkdirSync(output,{recursive:true})
    fs.copyFileSync(store.file(saved.id,'html'),path.join(output,'Soundcheck-Finance-Outage.html'))
    await page.reload()
    await page.locator('#monitor img').evaluate(img=>img.decode())
    await page.screenshot({path:path.join(output,'Phone.png'),fullPage:true})
    await page.setViewportSize({width:1440,height:1000})
    await page.screenshot({path:path.join(output,'Desktop.png'),fullPage:true})
  }
})

test('local desk restricts writes, cancels a timer and starts an actual run', {timeout:60000},async t=>{
  const store=fixture(t)
  const {server,origin}=await desk(sample,store)
  t.after(()=>{server.close();server.closeAllConnections()})
  assert.equal((await fetch(origin+'/start',{method:'POST'})).status,403)
  const browser=await chromium.launch()
  t.after(()=>browser.close())
  const page=await browser.newPage()
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.goto(origin)
  await page.locator('#scheduleBtn').click()
  await page.locator('#scheduleForm .primary').click()
  await page.locator('#scheduled').waitFor()
  await page.locator('#cancel').click()
  await page.locator('#scheduled').waitFor({state:'hidden'})
  await page.locator('#go').click()
  await page.locator('#present').waitFor()
  assert.equal(await page.locator('#headline').innerText(),'Ready to present')
  assert.equal(store.history().length,1)
  assert.deepEqual(errors,[])
})

test('saved session resumes the correct seller and isolates renewed logins',{timeout:30000},async t=>{
  const {startDemo}=require('../demo/server.cjs')
  const {writePrivate}=require('../src/store.cjs')
  const demo=await startDemo()
  t.after(()=>demo.close())
  const browser=await chromium.launch()
  t.after(()=>browser.close())
  const page=await browser.newPage()
  await page.goto(demo.url)
  await page.fill('#email','rae@floe.test')
  await page.fill('#pass','demo-only')
  await page.click('#signin')
  await page.locator('#seller').waitFor()
  const state=await page.context().storageState()
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'soundcheck-session-'))
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
  const plan={name:'Resume a renewal',baseURL:demo.url,session:'seller',steps:[
    {kind:'auth',name:'Verify seller',actions:[{goto:'/deals'},{text:'#seller',includes:'Rae Park'}]},
    ...sample.steps.slice(2)
  ]}
  const file=storage(plan,root).session
  writePrivate(file,JSON.stringify({origin:demo.url,state,epoch:'session-1'}))
  const store=storage(plan,root)
  const {run}=await launch(plan,store)
  assert.equal(run.status,'passed')
  writePrivate(file,JSON.stringify({origin:demo.url,state,epoch:'session-2'}))
  await assert.rejects(launch(plan,store),/Session changed/)
  assert.equal(storage(plan,root).history().length,0)
})

test('a scheduled run starts once and blocks duplicate starts',{timeout:15000},async t=>{
  const store=fixture(t)
  const calls=[]
  const execute=async (_plan,_store,opts)=>{calls.push(opts.fault)}
  const {server,origin}=await desk(sample,store,{execute})
  t.after(()=>{server.close();server.closeAllConnections()})
  const html=await (await fetch(origin)).text()
  const key=JSON.parse(html.split('id="data">')[1].split('</script>')[0]).key
  const post=path=>fetch(origin+path,{method:'POST',headers:{Origin:origin,'x-soundcheck':key}})
  const at=Date.now()+1800
  assert.equal((await post('/schedule?fault=data&at='+at)).status,200)
  assert.equal((await post('/start')).status,409)
  await new Promise(resolve=>setTimeout(resolve,2200))
  assert.deepEqual(calls,['data'])
})
