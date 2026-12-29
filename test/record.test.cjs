'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const http = require('node:http')
const {chromium} = require('playwright')
const {record} = require('../src/record.cjs')
const {rehearse} = require('../src/runner.cjs')

async function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'soundcheck-recorder-'))
  const output = path.join(dir,'tour.json')
  const server = http.createServer((req,res)=>{
    res.setHeader('Content-Type','text/html')
    res.end(req.url === '/start' ? `
      <h1 id="title">Start</h1>
      <input type=password id="password">
      <input type=email id="contact">
      <button id="secret" data-soundcheck-private>Private</button>
      <button id="dismiss">Skip</button>
      <a href="/product?code=secret" id="catalog">See products</a>
    ` : `
      <h2 data-testid="products">Catalog</h2>
      <input type=search id="search">
      <button id="order" onclick="if(document.querySelector('#search').value==='Desk') document.querySelector('#result').hidden=false">Order</button>
      <p id="result" hidden>Order submitted</p>
    `)
  })
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  t.after(()=>{
    server.close()
    server.closeAllConnections()
    fs.rmSync(dir,{recursive:true,force:true})
  })
  return {output,url:'http://127.0.0.1:'+server.address().port+'/start'}
}

test('record a multi-page demo, keep values out and replay it', {timeout:45000},async t=>{
  const {output,url} = await fixture(t)
  const {plan} = await record(url,{output,headless:true,onReady:async page=>{
    page.setDefaultTimeout(4000)
    const bar = page.locator('soundcheck-controls')
    const press = label => bar.getByRole('button',{name:label,exact:true}).click()
    const check = async (target,name,expected) => {
      await press('Check')
      await page.locator(target).click()
      await bar.locator('#name').fill(name)
      if (expected) await bar.locator('#expected').fill(expected)
      await bar.locator('#fallback').fill('Show the previous run.')
      await press('Save step')
      await bar.locator('form').waitFor({state:'hidden'})
    }
    await page.click('#dismiss') // paused
    await press('Record')
    await page.fill('#password','SENSITIVE')
    await page.fill('#contact','private@example.test')
    await page.click('#secret')
    await page.evaluate(()=>document.querySelector('#dismiss').click())
    await check('#title','Open')
    await page.click('#dismiss')
    await bar.getByText(/1 pending/).waitFor()
    await press('Undo')
    await bar.getByText(/0 pending/).waitFor()
    await page.click('#catalog')
    await page.waitForURL('**/product?*')
    await check('[data-testid="products"]','Catalog')
    await press('Add input')
    await page.click('#search')
    await bar.locator('#env').fill('DEMO_QUERY')
    await press('Save input')
    await bar.getByText(/Input saved/).waitFor()
    await page.fill('#search','Desk')
    await page.click('#order')
    assert.ok(await bar.locator('#finish').isDisabled())
    await check('#result','Place order','Order submitted')
    await press('Finish')
  }})
  const saved = fs.readFileSync(output,'utf8')
  assert.deepEqual(plan,JSON.parse(saved))
  assert.doesNotMatch(saved,/password|SENSITIVE|private|contact|secret|dismiss|Desk/)
  assert.deepEqual(plan.steps.map(s=>s.actions),[
    [{goto:'/start'},{visible:'#title'}],
    [{click:'#catalog'},{visible:'[data-testid="products"]'}],
    [{fill:'#search',env:'DEMO_QUERY'},{click:'#order'},{text:'#result',includes:'Order submitted'}]
  ])
  const browser = await chromium.launch()
  t.after(()=>browser.close())
  const page = await browser.newPage()
  const run = await rehearse(page,plan,{env:{DEMO_QUERY:'Desk'}})
  assert.equal(run.status,'passed')
})

test('reject unsafe URLs, refuse overwrite and cancel without creating files',{timeout:20000},async t=>{
  const {output,url}=await fixture(t)
  await assert.rejects(record(url+'?code=sensitive',{output}), /query/)
  await assert.rejects(record('https://user:pass@example.test',{output}), /credentials/)
  const result = await record(url,{output,headless:true,onReady:async page=>{
    await page.getByRole('button',{name:'Cancel'}).click({timeout:4000})
  }})
  assert.equal(result,null)
  assert.ok(!fs.existsSync(output))
  fs.writeFileSync(output,'keep')
  await assert.rejects(record(url,{output}),/already exists/)
  assert.equal(fs.readFileSync(output,'utf8'),'keep')
})


test('hide the recorder on another origin and discard an aborted recording', {timeout:20000},async t=>{
  const {output,url}=await fixture(t)
  const external=await fixture(t)
  const abort = new AbortController()
  const result = await record(url,{output,headless:true,signal:abort.signal,onReady:async page=>{
    page.setDefaultTimeout(4000)
    await page.getByRole('button',{name:'Record',exact:true}).click()
    await page.getByRole('button',{name:'Pause'}).waitFor()
    await page.goto(external.url)
    assert.equal(await page.locator('soundcheck-controls').count(),0)
    await page.click('#dismiss')
    await page.goto(url)
    await page.getByRole('button',{name:'Pause'}).waitFor()
    assert.equal(await page.locator('soundcheck-controls output').innerText(),'0 steps · 0 pending')
    await page.getByRole('button',{name:'Add input'}).click()
    await page.click('#password')
    assert.match(await page.getByRole('status').filter({hasText:/non-private/}).innerText(),/non-private/)
    abort.abort()
  }})
  assert.equal(result,null)
  assert.ok(!fs.existsSync(output))
})
