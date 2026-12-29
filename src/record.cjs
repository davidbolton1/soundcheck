'use strict'
const fs = require('node:fs')
const {randomUUID} = require('node:crypto')
const {chromium} = require('playwright')
const {validate, resolveURL} = require('./plan.cjs')
const {storage} = require('./store.cjs')
const {stateFor} = require('./launch.cjs')

async function record(url, {
  output='demo.local.json', name='My demo', session, headless=false,
  onReady, signal, executablePath
}={}) {
  const start = resolveURL(url)
  if (start.href.includes('?') || start.href.includes('#'))
    throw Error('Use a stable start URL without a query or fragment.')
  if (!output || typeof output !== 'string' || !output.endsWith('.json'))
    throw Error('Choose a new .json file for your plan.')
  if (fs.existsSync(output)) throw Error('Plan already exists. Choose another output file.')
  const plan = {name,baseURL:start.origin,steps:[]}
  if (session !== undefined) plan.session = session
  const first = {goto:start.pathname.startsWith('//') ? start.href : start.pathname}
  validate({...plan,steps:[{name:'Open',kind:'navigation',actions:[first,{visible:'body'}]}]})
  const store = storage(plan)
  const storageState = store.epoch ? stateFor(plan,store) : undefined
  if (signal?.aborted) return null
  const browser = await chromium.launch({headless,executablePath})
  let cancel
  try {
    const page = await browser.newPage({viewport:{width:1360,height:840},acceptDownloads:false,storageState})
    const {promise,resolve,reject} = Promise.withResolvers()
    let done = false
    cancel = () => { done = true; resolve(null) }
    page.once('close', cancel)
    browser.once('disconnected', cancel)
    signal?.addEventListener('abort', cancel, {once:true})
    if (signal?.aborted) return null
    const binding = '__sc_' + randomUUID().replaceAll('-','')
    const nonce = randomUUID()
    let pending = [], recording = false
    const steps = plan.steps
    await page.exposeBinding(binding, ({frame}, token, data) => {
      if (done || frame !== page.mainFrame() || token !== nonce ||
          new URL(frame.url()).origin !== start.origin) return
      if (data.type === 'cancel') return cancel()
      if (data.type === 'toggle') recording = !recording
      if (recording && data.type === 'action') pending.push(data.action)
      if (recording && data.type === 'check') {
        const actions = [...(steps.length ? [] : [first]), ...pending, data.assertion]
        steps.push({...data.step,actions})
        pending = []
      }
      if (data.type === 'undo') {
        if (pending.length) pending.pop()
        else if (steps.length) {
          const removed = steps.pop()
          pending = removed.actions.slice(steps.length ? 0 : 1,-1)
        }
      }
      if (data.type === 'finish' && steps.length && !pending.length) {
        done = true
        try {
          validate(plan)
          fs.writeFileSync(output,JSON.stringify(plan,null,2)+'\n',{mode:0o600,flag:'wx'})
          resolve({plan,output})
        } catch (err) { reject(err) }
        return
      }
      const last = pending.at(-1)
      return {count:steps.length,pending:pending.length,recording,
        last:last ? (last.click ? 'Click '+last.click : 'Fill '+last.fill) : steps.at(-1)?.name}
    })
    await page.addInitScript(recorderBar,{origin:start.origin,binding,nonce})
    const begin = async () => {
      await page.goto(start.href,{waitUntil:'domcontentloaded'})
      await onReady?.(page)
      return promise
    }
    return await Promise.race([promise,begin()])
  } finally {
    if (cancel) signal?.removeEventListener('abort',cancel)
    await browser.close()
  }
}
module.exports = {record}

// Runs in the demo's top-level page. The bar is absent during third-party sign-in.
function recorderBar({origin, binding, nonce}) {
  if (window !== window.top || location.origin !== origin) return
  const send = update => window[binding](nonce, update)
  // A page navigation can destroy the old JS realm while an action is in flight.
  const initial = send({type:'read'})
  async function mount() {
    const host = document.createElement('soundcheck-controls')
    const root = host.attachShadow({mode:'open'})
    document.documentElement.append(host)
    root.innerHTML = `
      <style>
        :host{all:initial!important;position:fixed!important;inset:auto 10px 16px auto!important;
          width:min(590px,calc(100vw - 20px))!important;z-index:2147483647!important}
        :host([above]){inset:16px 10px auto auto!important}
        *{box-sizing:border-box}
        section{background:#121a24;color:#f2f7ff;font:14px/1.45 system-ui,sans-serif;border:1px solid #475064;
          border-radius:16px;padding:14px;box-shadow:0 12px 55px #0004;max-height:80vh;overflow:auto}
        .row{display:flex;gap:7px;align-items:center;flex-wrap:wrap}
        b{letter-spacing:-.4px;font-size:16px;margin-right:auto}
        b:before{content:'▂▆█▄';font-size:13px;color:#86f5c6;letter-spacing:1px;margin-right:9px}
        button,input,select{font:inherit;color:inherit;border:1px solid #405068;border-radius:8px;
          background:#243247;padding:8px 11px}
        button{cursor:pointer;font-weight:600}
        button:enabled:hover{border-color:#a7ffdf}
        button:disabled{opacity:.43;cursor:default}
        button.primary{color:#11231d;background:#86f5c6}
        p{color:#c4d1e1;margin:8px 0 11px;overflow-wrap:anywhere}
        label{display:block;margin:9px 0;color:#c4d1e1}
        input,select{width:100%;margin-top:3px;background:#0d141d;color:white}
        output{display:block;max-width:100%;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
        [hidden]{display:none!important}
      </style>
      <section aria-label="Soundcheck recorder">
        <div class="row"><b>Soundcheck</b><output></output><button id="move">Move</button></div>
        <p role="status"></p>
        <div id="controls" class="row">
          <button id="toggle">Record</button><button id="check">Check</button><button id="input">Add input</button>
          <button id="undo">Undo</button><button id="cancel">Cancel</button><button class="primary" id="finish">Finish</button>
        </div>
        <form hidden autocomplete="off">
          <div id="notes">
            <label>Step name<input id="name" maxlength="100" placeholder="Confirm approval"></label>
            <label>Check type<select id="kind">
              <option>navigation</option><option>auth</option><option>data</option><option>integration</option><option>outcome</option>
            </select></label>
            <label>Expected text (optional, saved in plain text)<input id="expected" maxlength="180" placeholder="Leave blank to check visibility only"></label>
            <label>Presenter cue (optional)<input id="cue" maxlength="240"></label>
            <label>Fallback (optional)<input id="fallback" maxlength="240"></label>
          </div>
          <label id="variable">Environment variable name only<input id="env" maxlength="80" placeholder="DEMO_PRODUCT"></label>
          <div class="row"><button class="primary" id="save">Save step</button>
            <button id="back" type="button">Back</button></div>
        </form>
      </section>`
    root.addEventListener('click', e => { if (!e.isTrusted) e.stopImmediatePropagation() }, true)
    root.addEventListener('click', e => e.stopPropagation())
    const $ = selector => root.querySelector(selector)
    const field = key => $('#' + key).value.trim()
    const message = text => { $('p').textContent = text }
    let state = await initial
    let picking, picked
    function reset(next = state) {
      state = next
      picking = picked = null
      const {count, pending, last, recording} = state
      $('form').hidden = true
      $('#controls').hidden = false
      $('#toggle').textContent = recording ? 'Pause' : 'Record'
      $('#check').disabled = $('#input').disabled = !recording
      $('#finish').disabled = !count || !!pending
      $('#undo').disabled = !count && !pending
      $('output').textContent = `${count} step${count===1?'':'s'} · ${pending} pending`
      message(!recording ? 'Paused. Sign in manually if needed. Record starts tracking button and link clicks.' :
        `${last || 'Recording'} · Select Check and pick a visible result to finish a step.`)
    }
    const update = async data => reset(await send(data))
    reset()
    $('#move').onclick = () => host.toggleAttribute('above')
    $('#toggle').onclick = () => update({type:'toggle'})
    $('#undo').onclick = () => update({type:'undo'})
    $('#cancel').onclick = () => send({type:'cancel'})
    $('#finish').onclick = () => send({type:'finish'})
    $('#back').onclick = () => reset()
    function choose(mode) {
      if (mode === picking) return reset()
      picking = mode
      $('#finish').disabled = true
      message(mode === 'check' ? 'Pick a visible result. Choose Check again to cancel.' :
        'Pick a plain demo text or search box. Choose Add input again to cancel.')
    }
    $('#check').onclick = () => choose('check')
    $('#input').onclick = () => choose('input')
    // Never use labels, page copy, field values, URLs or accessibility names as selectors.
    // Prefer short, static hooks. Avoid dynamic numeric IDs or mixed opaque identifiers.
    function selector(el) {
      const parts = []
      for (let node = el; node; node = node.parentElement) {
        for (const attr of ['data-testid','id']) {
          const value = node.getAttribute(attr)
          if (!/^[a-z][a-z_-]{0,39}$/i.test(value || '')) continue
          const key = attr === 'id' ? '#' + value : `[data-testid="${value}"]`
          if (document.querySelectorAll(key).length === 1) return [key, ...parts].join(' > ')
        }
        const tag = node.localName
        if (!/^[a-z][a-z0-9-]*$/.test(tag)) return
        const peers = [...(node.parentElement?.children || [node])].filter(n => n.localName === tag)
        parts.unshift(peers.length > 1 ? `${tag}:nth-of-type(${peers.indexOf(node)+1})` : tag)
      }
      return parts.join(' > ')
    }
    window.addEventListener('click', e => {
      if (!e.isTrusted || !state.recording || e.composedPath().includes(host)) return
      const el = e.target
      if (!(el instanceof Element)) return
      const privateArea = el.closest('[data-soundcheck-private], [contenteditable], iframe')
      if (!picking) {
        if (privateArea || el.closest('input, textarea, select, option, label')) return
        const button = el.closest('button, a[href], [role=button], [role=link]')
        if (!button || button.matches('[target=_blank],[download]') || e.ctrlKey || e.metaKey || e.shiftKey) return
        const click = selector(button)
        if (click) update({type:'action', action:{click}}).catch(()=>{})
        return
      }
      e.preventDefault()
      e.stopImmediatePropagation()
      if (picked) return
      const input = picking === 'input'
      const personal = /password|passcode|token|credit|card|cvv|cvc|otp|secret|ssn|address|phone|name|mail|birth/i
      if (privateArea || (input
        ? personal.test(el.id + ' ' + el.getAttribute('name')) ||
          !el.matches('input:is(:not([type]),[type=text],[type=search]):enabled:not([readonly]):is(:not([autocomplete]),[autocomplete=off])')
        : el.closest('input,textarea,select,option,label'))) {
        return message('Choose a non-private demo element. Use a saved session for sign-in.')
      }
      const target = selector(el)
      if (!target || document.querySelector(target) !== el) return message('No stable selector. Choose another element.')
      picked = {target, el}
      message(`Selected ${target}. Only enter demo-safe notes.`)
      $('#controls').hidden = true
      $('form').hidden = false
      $('form').reset()
      $('#notes').hidden = input
      $('#variable').hidden = !input
      $('#kind').value = state.count ? 'outcome' : 'navigation'
      $('#save').textContent = input ? 'Save input' : 'Save step'
      $(input ? '#env' : '#name').focus()
    }, true)
    $('form').onsubmit = e => {
      e.preventDefault()
      e.stopPropagation()
      if (!picked) return
      const {target, el} = picked
      if (!el.isConnected || !el.getClientRects().length || getComputedStyle(el).visibility !== 'visible')
        return message('This element changed. Go back and pick it again.')
      if (picking === 'input') {
        const env = field('env')
        if (!/^[A-Z_][A-Z_0-9]*$/.test(env)) return message('Use an environment variable name like DEMO_PRODUCT.')
        update({type:'action',action:{fill:target,env}}).then(()=>message('Input saved. Type your test value into the page now.'))
        return
      }
      const name = field('name'), includes = field('expected')
      if (!name) return message('Name the result so you can find it during the meeting.')
      if (includes && !el.innerText?.includes(includes)) return message('That text is not visible in this element.')
      const step = {name, kind:field('kind')}
      for (const key of ['cue','fallback']) if (field(key)) step[key] = field(key)
      update({type:'check',step,assertion:includes ? {text:target, includes} : {visible:target}})
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, {once:true})
  else mount()
}
