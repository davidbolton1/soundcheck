'use strict'
;(() => {
  const $ = id => document.getElementById(id)
  const config = JSON.parse($('data').textContent)
  const online = config.mode === 'desk'
  let run = config.run, backup = config.backup, selected = 0, compare = false
  let overlay=false, replayTimer, lastWave, reviewId
  let setupError = false, latest, historyKey, watch, busy = false, generation = 0, paused = false
  const fmt = ms => ms < 1000 ? ms + ' ms' : (ms/1000).toFixed(1) + ' s'
  const date = value => new Date(value).toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit',second:'2-digit',year:'numeric'})
  const label = {auth:'Authentication',data:'Sample data',navigation:'Navigation',integration:'Integration',outcome:'Outcome'}
  const icon = {failed:'!',passed:'✓',skipped:'–',running:'•'}
  const scenario = {none:'Healthy demo',auth:'Rejected login',data:'Missing renewal',integration:'Finance outage',layout:'Layout shift'}
  function node(tag, value, cls) {
    const el = document.createElement(tag)
    if (cls) el.className = cls
    if (value != null) el.textContent = value
    return el
  }
  function button(name, fn, pressed) {
    const el = node('button',name)
    el.onclick = fn
    if (pressed !== undefined) el.setAttribute('aria-pressed', String(pressed))
    return el
  }
  function notice(value) {
    $('notice').hidden = !value
    $('notice').textContent = value || ''
  }
  function signal() {
    const n = run.steps.length, good = run.steps.filter(s => s.status === 'passed').length
    const stale = run.finished && Date.now() - Date.parse(run.finished) > run.freshMinutes * 60000
    const old = online && run.id && (setupError || (latest && run.id !== latest))
    const test = run.fault && run.fault !== 'none'
    const badge = test ? 'Drill · ' + scenario[run.fault] : run.fault || config.demo ? 'Practice demo' : 'Demo rehearsal'
    $('eyebrow').textContent = (old ? 'Past run  /  ' : '') + badge
    document.body.dataset.status = (stale || old) && !run.failed ? 'idle' : run.status
    $('verdict').textContent = {idle:'Standby',running:'In progress',failed:'No-go · Use a fallback',review:'Hold · Review screens',
      passed:old ? 'Past result' : stale ? 'Time to recheck' : 'Go · Checks passed'}[run.status]
    $('headline').textContent = run.failed ? 'Step ' + run.failed + ' · ' + run.steps[run.failed-1].name :
      run.status === 'review' ? (run.visualIncomplete ? 'Visual check incomplete' : 'The demo looks different') :
      run.status === 'passed' ? (old || stale ? 'All steps passed then' : 'Ready to present') :
      run.status === 'idle' ? 'Ready for rehearsal' : (run.steps.find(s => s.status === 'running')?.name || 'Starting Chromium…')
    if (setupError && run.status !== 'running') {
      $('verdict').textContent = 'Rehearsal incomplete'
      $('headline').textContent = run.id ? 'Showing a previous run' : 'No current result'
    }
    $('detail').textContent = run.finished ? good + ' of ' + n + ' passed  ·  ' +
      (run.failed ? (n-run.failed) + ' unchecked  ·  ' : '') + fmt(run.ms) + '  ·  ' + date(run.finished).replace(/ (AM|PM)$/,'\u00a0$1') :
      run.status === 'idle' ? (config.demo ? 'Run the healthy demo first to save a backup. Then try a finance outage.' :
      'Run the plan in a fresh browser or schedule a check before the meeting.') : good + ' of ' + n + ' complete'
    $('tally').textContent = good + ' / ' + n + ' checks'
    const signature=[run.status,run.steps.map(s=>s.status).join(),run.changed?.join()].join('/')
    if (lastWave===signature) return
    lastWave=signature
    $('wave').replaceChildren()
    // Distribute the meter across steps. Color shows their recorded status.
    for (let i=0;i<84;i++) {
      const j = Math.floor(i/84*n)
      const s = run.steps[j]
      const bar = node('i')
      const y = Math.abs(Math.sin(i*.21)*Math.cos(i*.083))
      const h = 8 + 87*(.15+y*.84)*(.45+Math.abs(Math.sin(i*7.31))*.55)
      bar.style.height = (s.status==='skipped'?5:h) + '%'
      bar.style.background = s.visual?.changed && !run.approvedAt ? 'var(--gold)' : {passed:'var(--pass)',failed:'var(--fail)',running:'var(--gold)',skipped:'#667079',pending:'#65727c'}[s.status]
      bar.style.animationDelay = (-i*.047) + 's'
      $('wave').append(bar)
    }
  }
  function show(next, saved) {
    stopReplay()
    run = next
    overlay=false
    backup = run.status==='passed' && run.steps.every(s => s.image) ? run : saved
    selected = run.failed ? run.failed - 1 : run.status==='review' && run.changed?.length ? run.changed[0]-1 : run.status === 'running' ?
      Math.max(0,run.steps.findIndex(s=>s.status==='running')) : run.status==='passed' ? run.steps.length - 1 : 0
    compare = false
    $('title').textContent = run.name
    document.title = run.name + ' · Soundcheck'
    $('download').hidden = !online || !run.id
    signal()
    const rescue = $('rescue')
    rescue.hidden = !run.failed
    if (run.failed) {
      const s = run.steps[run.failed-1]
      const cause=node('div'), planB=node('div')
      cause.append(node('div','Action '+s.action+' · '+s.expected,'label'),
        node('h3',s.diagnosis || 'Check failed'),node('p',s.problem+' '+s.fix))
      planB.append(node('div','If the call starts now','label'),node('p',s.fallback))
      rescue.replaceChildren(cause,planB)
    }
    $('review').hidden=run.status!=='review'
    if (run.status==='review') {
      $('reviewTitle').textContent=run.visualIncomplete ? 'Some images could not be compared.' :
        'Visual changes in '+run.changed.length+(run.changed.length===1?' step':' steps')
      $('reviewInfo').textContent='All functional checks passed. Inspect the highlighted areas before you go live. The saved backup is unchanged.'
      $('changes').replaceChildren(...run.changed.map(i=>button('Step '+i,()=>choose(i-1,true))))
      $('approve').hidden=!online || run.visualIncomplete || run.id!==latest
    }
    $('switch').hidden=!backup
    $('strip').hidden=!backup && (!online || !$('spark').children.length)
    $('switch').firstChild.textContent=(run.status==='passed' ? 'Present saved run ' : 'Switch to backup ')
    $('present').hidden = !backup
    $('captured').textContent = backup ? 'Saved ' + date(backup.finished) + ' · Review images before presenting.' :
      run.finished ? (run.steps.some(s => s.capture==='off') ? 'Screenshots turned off.' : 'No complete saved walkthrough for this plan yet.') : ''
    if (run.steps.some(s => s.capture === 'missing')) {
      $('captured').textContent = 'Some screenshots could not be saved. ' + $('captured').textContent
    }
    $('steps').replaceChildren()
    run.steps.forEach((step,i)=>{
      const el = button(null, () => choose(i))
      el.className = 'step ' + step.status
      const changed=step.visual?.changed && !run.approvedAt
      if (changed) el.classList.add('changed')
      const name = node('span')
      name.append(node('b',step.name),node('span',label[step.kind] + ' · ' + (changed?'visual review':step.status),'label'))
      el.append(node('span',icon[step.status] || String(i+1).padStart(2,'0'),'num'), name,
        node('span',step.ms == null ? '' : fmt(step.ms),'time'))
      $('steps').append(el)
    })
    if (run.status==='review') overlay=!!run.steps[selected].overlay
    if (config.demo && run.id===latest && run.fault && !$('fault').matches(':focus')) $('fault').value=run.fault
    preview()
  }
  function choose(i,highlight=false) {
    stopReplay()
    selected=i
    compare=false
    overlay=highlight && !!run.steps[i].overlay
    preview()
    if (window.matchMedia('(max-width:730px)').matches) $('previewTitle').scrollIntoView({block:'start'})
  }
  function preview() {
    Array.from($('steps').children).forEach((b,i)=>b.setAttribute('aria-pressed',String(i===selected)))
    const step = run.steps[selected]
    const prior = backup && backup !== run && backup.steps[selected]
    const shown = compare && prior ? prior : step
    const limit = run.failed || run.steps.length
    $('transport').hidden=!run.finished || !run.steps.some(s=>s.image)
    $('scrub').max=limit
    $('scrub').value=Math.min(limit,selected+1)
    $('position').textContent=(selected+1)+' / '+run.steps.length
    $('previewTitle').textContent = 'Step ' + (selected+1) + ' · ' + label[step.kind]
    $('compare').replaceChildren()
    const tabs=['This run']
    if (prior) tabs.push(run.status==='review'?'Reference':'Last pass')
    if (step.overlay) tabs.push('Changes')
    if (tabs.length>1) tabs.forEach((title,index)=>{
      $('compare').append(button(title,()=>{
        stopReplay()
        overlay=title==='Changes'
        compare=!overlay && index===1
        preview()
        $('compare').children[index].focus()
      },overlay ? title==='Changes' : compare ? index===1 : index===0))
    })
    const monitor = $('monitor')
    monitor.replaceChildren()
    if (shown.image) {
      const img = node('img')
      img.src = overlay ? step.overlay : shown.image
      img.alt = shown.name + ' · ' + shown.status
      const zoom = button(null,()=>play(compare ? backup : run,selected,true,overlay))
      zoom.setAttribute('aria-label','Enlarge '+step.name)
      zoom.append(img,node('span',overlay?'Changed areas':compare?'Saved image':'Enlarge'))
      monitor.append(zoom)
    } else if (run.status==='idle' && config.demo) {
      const card=$('poster').content.cloneNode(true)
      card.querySelector('#sceneName').textContent=String(selected+1).padStart(2,'0')+'  /  '+step.name
      monitor.append(card)
    } else {
      const blank = node('div',null,'blank')
      const help = {pending:'A screenshot will appear after this step.',running:'The browser is working through this step.',
        skipped:'This step depends on an earlier check that failed.'}
      if (run.status==='idle') {
        blank.append(node('span','Expected result','label'),node('strong',step.checks.at(-1)),node('p',step.fallback))
      } else blank.append(node('strong',step.name),node('p',help[step.status] || (step.capture==='off' ?
        'Screenshots are disabled for this plan.' : 'No screenshot available. Check the page and mask selectors.')))
      monitor.append(blank)
    }
    const notes = $('notes')
    notes.replaceChildren()
    if (compare) notes.append(node('p','Earlier successful run · ' + date(backup.finished)))
    if (step.visual?.changed) notes.append(node('p',step.visual.percent+'% of pixels changed · '+(run.approvedAt?'Accepted':overlay?'Highlighted in amber':step.overlay?'Choose Changes to highlight the affected regions.':'Viewport dimensions changed.'),'delta'))
    if (step.cue && step.status!=='failed' && step.status!=='skipped') notes.append(node('div','Presenter cue','label'),node('p',step.cue))
    const detail = node('details'), list = node('ol')
    detail.open = step.status === 'failed'
    step.checks.forEach((c,i) => list.append(node('li',c + (i+1 === step.action ? ' · Failed' : i+1 > step.action ? ' · Unchecked' : ''),i+1===step.action?'bad':'')))
    detail.append(node('summary','Actions and checks (' + step.checks.length + ')'),list)
    notes.append(detail)
  }
  function stopReplay() {
    clearInterval(replayTimer)
    replayTimer=null
    $('replay').textContent='Play rehearsal'
  }
  $('scrub').oninput=()=>{stopReplay();selected=Number($('scrub').value)-1;compare=overlay=false;preview()}
  $('replay').onclick=()=>{
    if (replayTimer) return stopReplay()
    compare=overlay=false
    selected=0
    preview()
    $('replay').textContent='Pause'
    replayTimer=setInterval(()=>{
      if (selected+1 >= (run.failed || run.steps.length)) return stopReplay()
      selected++
      preview()
    },2200)
  }
  let deck, slideIndex, single, showingOverlay, startX
  function move(by) {
    if (!deck || (single && by)) return
    slideIndex = Math.max(0,Math.min(deck.steps.length-1,slideIndex+by))
    const s = deck.steps[slideIndex]
    $('slide').src = showingOverlay ? s.overlay : s.image
    $('slide').alt = s.name
    $('caption').textContent = (slideIndex+1) + ' / ' + deck.steps.length + ' · ' + s.name
    $('prev').disabled = slideIndex === 0
    $('next').disabled = slideIndex === deck.steps.length-1
  }
  function play(record, i, only, highlights=false) {
    stopReplay()
    showingOverlay=highlights
    deck = record
    slideIndex = i
    single = only
    $('stageNav').hidden = !!only
    $('stageLabel').textContent = (only ? 'Captured step' : 'Saved walkthrough') + ' · ' + date(deck.finished)
    move(0)
    $('expand').hidden=!document.fullscreenEnabled
    $('stage').showModal()
    $('stage').focus()
  }
  $('stage').onkeydown = e => {
    if (['ArrowRight','ArrowLeft'].includes(e.key)) {e.preventDefault();move(e.key === 'ArrowRight' ? 1 : -1)}
  }
  function switchNow() {
    if (backup) play(backup,selected,false)
  }
  $('switch').onclick=switchNow
  document.addEventListener('keydown',e=>{
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.repeat || e.target.closest('input,textarea,select,dialog,[contenteditable]') || document.querySelector('dialog[open]')) return
    if (e.key.toLowerCase()==='b' && backup) {e.preventDefault();switchNow()}
  })
  $('expand').onclick=async()=>{
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
    } catch { $('expand').hidden=true }
  }
  document.addEventListener('fullscreenchange',()=>{ $('expand').textContent=document.fullscreenElement?'Exit full screen':'Full screen' })
  $('stage').addEventListener('close',()=>{if(document.fullscreenElement) document.exitFullscreen().catch(()=>{})})
  $('slide').ontouchstart=e=>{startX=e.touches.length===1 ? e.touches[0].clientX : null}
  $('slide').ontouchend=e=>{
    if(startX==null || e.touches.length) return
    const delta=e.changedTouches[0].clientX-startX
    if(Math.abs(delta)>55) move(delta>0?-1:1)
    startX=null
  }
  $('prev').onclick = ()=>move(-1)
  $('next').onclick = ()=>move(1)
  $('present').onclick = ()=>play(backup,0,false)
  $('close').onclick = ()=>$('stage').close()
  $('mode').textContent = online ? 'Local desk' : 'Offline report'
  $('controls').hidden = !online
  $('fault').hidden = !config.demo
  show(run,backup)
  setInterval(signal,60000)
  if (!online) return

  $('plans').hidden=config.plans.length<2
  for (const {id,name} of config.plans) {
    const option=node('option',name)
    option.value=id
    if (id===config.current) {option.textContent='✓ '+name;option.disabled=true}
    $('plans').append(option)
  }
  $('plans').value=''
  $('plans').onchange=()=>{
    const id=$('plans').value
    $('plans').value=''
    if(id) command('/select?id='+encodeURIComponent(id))
  }
  $('record').hidden=config.calendar
  $('record').onclick=()=>{$('recError').textContent='';$('recorder').showModal()}
  $('recClose').onclick=()=>$('recorder').close()
  $('abort').onclick=()=>command('/abort')
  $('recordForm').onsubmit=e=>{
    e.preventDefault()
    const url=$('recUrl').value.trim(),session=$('recSession').value.trim(),name=$('recName').value.trim()
    try {
      const start=new URL(url)
      if (!['http:','https:'].includes(start.protocol) || start.username || start.password || /[?#]/.test(url)) throw Error()
    } catch { $('recError').textContent='Enter an HTTP(S) address without sign-in details, a query or a fragment.';return }
    if (!name || (session && !/^[a-z0-9_-]{1,64}$/i.test(session))) {
      $('recError').textContent='Enter a name. For saved logins use letters, numbers, underscores or hyphens.'
      return
    }
    $('recorder').close()
    command('/record',{url,name,session})
  }
  $('approve').onclick=()=>{reviewId=run.id;$('confirm').showModal()}
  $('keep').onclick=()=>$('confirm').close()
  $('accept').onclick=()=>{$('confirm').close();command('/approve?id='+reviewId)}
  const rawPath=config.file || (config.demo?'':'YOUR-PLAN.json')
  const planPath=/^[a-z0-9_./-]*$/i.test(rawPath) ? rawPath : "'"+rawPath.replaceAll("'","'\\''")+"'"

  if (config.needsLogin || config.file?.startsWith('.soundcheck/')) {
    $('loginHint').hidden=false
    $('loginHint').append(node('strong',config.needsLogin?'Sign in before rehearsal':'Recording saved locally'))
    $('loginHint').append(node('p',config.needsLogin?'Run this in a second terminal from the project folder. Restart the desk after signing in.':'Review the steps and selectors before you rehearse. Your local plan is saved here.'))
    $('loginHint').append(node('code',(config.needsLogin?'npm run check -- login ':'')+planPath))
  }
  $('calCmd').textContent='npm start -- '+(planPath ? planPath+' ' : '')+'--calendar meetings.ics --keyword demo --lead 15'
  $('calRefresh').onclick=()=>command('/calendar')
  async function api(path,post=false,body) {
    const response = await fetch(path,{method:post?'POST':'GET',headers:{'x-soundcheck':config.key},body:body?JSON.stringify(body):undefined})
    if (response.status===403 && path==='/state') return {reload:true}
    if (!response.ok) throw Error(response.status === 409 ? 'A run is active or scheduled.' :
      response.status === 400 ? 'Choose a future time within the next seven days.' : 'Could not reach this rehearsal. Refresh the desk.')
    return path.startsWith('/report') ? response.blob() : response.json()
  }
  function controls(disabled) {
    for (const id of ['go','scheduleBtn','fault','record','plans','approve']) $(id).disabled = disabled
    if(config.needsLogin) $('go').disabled=$('scheduleBtn').disabled=true
  }
  function highlight() {
    [...$('runs').children,...$('spark').children].forEach(b => b.setAttribute('aria-pressed',String(run.id===b.dataset.id)))
  }
  async function select(id) {
    const token = ++generation
    const data = await api('/run?id='+id)
    if (token !== generation) return
    show(data.run,data.backup)
    highlight()
  }
  async function update(state) {
    if (state.reload || state.current!==config.current) {location.reload();return}
    busy = Boolean(state.active || state.schedule || state.recording)
    $('recording').hidden=!state.recording
    const cal=state.calendar
    $('calendar').hidden=!cal
    if (cal) {
      $('calText').textContent=cal.error || (cal.next?'Next automatic rehearsal · '+date(cal.next)+' · '+cal.lead+' min before the meeting':cal.checked?'Calendar connected · No matching meetings in the next 14 days':'Checking the calendar…')
      $('calendar').classList.toggle('error',!!cal.error)
    }
    controls(busy)
    setupError = !!state.error
    notice(state.error)
    signal()
    $('scheduled').hidden = !state.schedule
    if (state.schedule) $('when').textContent = 'Rehearsal set for ' + date(state.schedule.at) +
      (config.demo ? ' · ' + scenario[state.schedule.fault] : '') + '. Keep the computer awake and the server running.'
    const recent = state.history[0]?.id
    const layout=$('fault').querySelector('option[value=layout]')
    layout.disabled=!state.hasReference
    layout.textContent=state.hasReference ? 'Layout shift':'Layout shift · Run healthy first'
    const changed = recent !== latest
    latest = recent
    const nextKey = JSON.stringify([state.history,Boolean(state.active)])
    if (nextKey !== historyKey) {
      historyKey = nextKey
      $('history').hidden = !recent
      $('runs').replaceChildren()
      $('spark').replaceChildren()
      const history=state.history
      const passed=history.filter(h=>h.status==='passed').length
      $('trendLabel').textContent=history.length ? passed+' / '+history.length+' runs passed' : ''
      $('strip').hidden=!recent && !backup
      const highest=Math.max(1,...history.map(h=>h.ms))
      for (const h of [...history].reverse()) {
        const tick=button(null,()=>select(h.id).catch(e=>notice(e.message)),run.id===h.id)
        tick.disabled=!!state.active
        tick.className=h.status
        tick.dataset.id=h.id
        tick.title=date(h.finished)+' · '+h.status+' · '+fmt(h.ms)
        tick.setAttribute('aria-label',tick.title)
        const mark=node('span')
        mark.style.height=(7+Math.round(h.ms/highest*18))+'px'
        tick.append(mark)
        $('spark').append(tick)
      }
      for (const r of state.history) {
        const b = button(null,()=>select(r.id).catch(e=>notice(e.message)),run.id===r.id)
        b.disabled = !!state.active
        b.dataset.id = r.id
        b.className = r.status
        b.append(node('span',date(r.finished) + (r.fault ? ' · ' + scenario[r.fault] : '')),
          node('span',(r.failed?'Step '+r.failed+' failed':r.status==='review'?'Review':'Passed')+' · '+fmt(r.ms),'time'))
        $('runs').append(b)
      }
    }
    if (state.active) {
      generation++
      const key = JSON.stringify(state.active)
      if (watch !== key) show(state.active,backup)
      watch = key
    } else {
      if (recent && (changed || watch || !run.id)) await select(recent)
      else if (!recent && watch) show(config.run)
      watch = null
    }
  }
  let polling = false, revision = 0
  async function refresh() {
    if (polling || paused) return
    polling = true
    const token = revision
    try {
      const state = await api('/state')
      if (token === revision) await update(state)
    } catch {setupError = true;signal();notice('Desk disconnected. Check the terminal and reopen the local address.');controls(true)}
    finally {polling = false}
  }
  async function command(path,body) {
    paused = true
    revision++
    controls(true)
    try {await update(await api(path,true,body))}
    catch (e) {notice(e.message);controls(busy)}
    finally {paused=false}
  }
  $('go').onclick = ()=>command('/start?fault='+$('fault').value)
  $('cancel').onclick = ()=>command('/cancel')
  $('download').onclick = async () => {
    try {
      const id = run.id
      const blob = await api('/report?id='+id)
      const link = node('a')
      link.href = URL.createObjectURL(blob)
      link.download = 'Soundcheck-' + id.slice(0,13) + '.html'
      document.body.append(link)
      link.click()
      link.remove()
      setTimeout(()=>URL.revokeObjectURL(link.href),30000)
    } catch(e) {notice(e.message)}
  }
  $('scheduleBtn').onclick = () => {
    const now = new Date(Date.now()+1800000)
    $('meeting').value = new Date(+now - now.getTimezoneOffset()*60000).toISOString().slice(0,16)
    $('warning').textContent = ''
    $('timing').showModal()
  }
  $('dismiss').onclick = ()=>$('timing').close()
  $('scheduleForm').onsubmit = e => {
    e.preventDefault()
    const at = Date.parse($('meeting').value) - 60000 * Number($('lead').value)
    if (!Number.isFinite(at) || at < Date.now()+2000 || at > Date.now()+7*86400000) {
      $('warning').textContent = 'The rehearsal must start in the next seven days. Check the meeting time and lead time.'
      return
    }
    $('timing').close()
    command('/schedule?fault='+$('fault').value+'&at='+at)
  }
  controls(true)
  async function poll(){await refresh();setTimeout(poll,busy?400:1800)}
  poll()
})()
