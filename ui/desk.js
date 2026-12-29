'use strict'
;(() => {
  const $ = id => document.getElementById(id)
  const config = JSON.parse($('data').textContent)
  const online = config.mode === 'desk'
  let run = config.run, backup = config.backup, selected = 0, compare = false
  let setupError = false, latest, historyKey, watch, busy = false, generation = 0, paused = false
  const fmt = ms => ms < 1000 ? ms + ' ms' : (ms/1000).toFixed(1) + ' s'
  const date = value => new Date(value).toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit',second:'2-digit',year:'numeric'})
  const label = {auth:'Authentication',data:'Sample data',navigation:'Navigation',integration:'Integration',outcome:'Outcome'}
  const icon = {failed:'!',passed:'✓',skipped:'–',running:'•'}
  const scenario = {none:'Healthy demo',auth:'Rejected login',data:'Missing renewal',integration:'Finance outage'}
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
    $('verdict').textContent = {idle:'Standby',running:'In progress',failed:'Use a fallback',
      passed:old ? 'Past result' : stale ? 'Time to recheck' : 'Checks passed'}[run.status]
    $('headline').textContent = run.failed ? 'Step ' + run.failed + ' · ' + run.steps[run.failed-1].name :
      run.status === 'passed' ? (old || stale ? 'All steps passed then' : 'Ready to present') :
      run.status === 'idle' ? 'Ready for rehearsal' : (run.steps.find(s => s.status === 'running')?.name || 'Starting Chromium…')
    if (setupError && run.status !== 'running') {
      $('verdict').textContent = 'Rehearsal incomplete'
      $('headline').textContent = run.id ? 'Showing a previous run' : 'No current result'
    }
    $('detail').textContent = run.finished ? good + ' of ' + n + ' passed  ·  ' +
      (run.failed ? (n-run.failed) + ' unchecked  ·  ' : '') + fmt(run.ms) + '  ·  ' + date(run.finished) :
      run.status === 'idle' ? (config.demo ? 'Run the healthy demo first to save a backup. Then try a finance outage.' :
      'Run the plan in a fresh browser or schedule a check before the meeting.') : good + ' of ' + n + ' complete'
    $('tally').textContent = good + ' / ' + n + ' passed'
    $('wave').replaceChildren()
    // Distribute the meter across steps. Color shows their recorded status.
    for (let i=0;i<84;i++) {
      const j = Math.floor(i/84*n)
      const s = run.steps[j]
      const bar = node('i')
      const y = Math.abs(Math.sin(i*.21)*Math.cos(i*.083))
      const h = 8 + 87*(.15+y*.84)*(.45+Math.abs(Math.sin(i*7.31))*.55)
      bar.style.height = (s.status==='skipped'?5:h) + '%'
      bar.style.background = {passed:'var(--pass)',failed:'var(--fail)',running:'var(--gold)',skipped:'#667079',pending:'#65727c'}[s.status]
      bar.style.animationDelay = (-i*.047) + 's'
      $('wave').append(bar)
    }
  }
  function show(next, saved) {
    run = next
    backup = run.status==='passed' && run.steps.every(s => s.image) ? run : saved
    selected = run.failed ? run.failed - 1 : run.status === 'running' ?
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
      rescue.replaceChildren(node('div','Action ' + s.action + '  /  ' + s.expected,'label'),
        node('p',s.problem + ' ' + s.fix), node('p','If the call starts now — ' + s.fallback))
    }
    $('present').hidden = !backup
    $('captured').textContent = backup ? 'Saved ' + date(backup.finished) + ' · Review images before presenting.' :
      run.finished ? (run.steps.some(s => s.capture==='off') ? 'Screenshots turned off.' : 'No complete saved walkthrough for this plan yet.') : ''
    if (run.steps.some(s => s.capture === 'missing')) {
      $('captured').textContent = 'Some screenshots could not be saved. ' + $('captured').textContent
    }
    $('steps').replaceChildren()
    run.steps.forEach((step,i)=>{
      const el = button(null, () => {
        selected = i
        compare = false
        preview()
        if (window.matchMedia('(max-width:730px)').matches) $('previewTitle').scrollIntoView({block:'start'})
      })
      el.className = 'step ' + step.status
      const name = node('span')
      name.append(node('b',step.name),node('span',label[step.kind] + ' · ' + step.status,'label'))
      el.append(node('span',icon[step.status] || String(i+1).padStart(2,'0'),'num'), name,
        node('span',step.ms == null ? '' : fmt(step.ms),'time'))
      $('steps').append(el)
    })
    preview()
  }
  function preview() {
    Array.from($('steps').children).forEach((b,i)=>b.setAttribute('aria-pressed',String(i===selected)))
    const step = run.steps[selected]
    const prior = backup && backup !== run && backup.steps[selected]
    const shown = compare && prior ? prior : step
    $('previewTitle').textContent = 'Step ' + (selected+1) + ' · ' + label[step.kind]
    $('compare').replaceChildren()
    if (prior) for (const [title,value] of [['This run',false],['Last pass',true]]) {
      $('compare').append(button(title,()=>{compare=value;preview();$('compare').children[+value].focus()},compare===value))
    }
    const monitor = $('monitor')
    monitor.replaceChildren()
    if (shown.image) {
      const img = node('img')
      img.src = shown.image
      img.alt = shown.name + ' · ' + shown.status
      const zoom = button(null,()=>play(compare ? backup : run,selected,true))
      zoom.append(img,node('span',compare ? 'Saved · Enlarge ↗' : 'Enlarge ↗'))
      monitor.append(zoom)
    } else {
      const blank = node('div',null,'blank')
      const help = {pending:'A screenshot will appear after this step.',running:'The browser is working through this step.',
        skipped:'This step depends on an earlier check that failed.'}
      blank.append(node('strong',step.name),node('p',help[step.status] || (step.capture==='off' ?
        'Screenshots are disabled for this plan.' : 'No screenshot available. Check the page and mask selectors.')))
      monitor.append(blank)
    }
    const notes = $('notes')
    notes.replaceChildren()
    if (compare) notes.append(node('p','Earlier successful run · ' + date(backup.finished)))
    if (step.cue) notes.append(node('div','Presenter cue','label'),node('p',step.cue))
    const detail = node('details'), list = node('ol')
    detail.open = step.status === 'failed'
    step.checks.forEach((c,i) => list.append(node('li',c + (i+1 === step.action ? ' · Failed' : i+1 > step.action ? ' · Unchecked' : ''),i+1===step.action?'bad':'')))
    detail.append(node('summary','Actions and checks (' + step.checks.length + ')'),list)
    notes.append(detail)
  }
  let deck, slideIndex, single
  function move(by) {
    if (!deck || (single && by)) return
    slideIndex = Math.max(0,Math.min(deck.steps.length-1,slideIndex+by))
    const s = deck.steps[slideIndex]
    $('slide').src = s.image
    $('slide').alt = s.name
    $('caption').textContent = (slideIndex+1) + ' / ' + deck.steps.length + ' · ' + s.name
    $('prev').disabled = slideIndex === 0
    $('next').disabled = slideIndex === deck.steps.length-1
  }
  function play(record, i, only) {
    deck = record
    slideIndex = i
    single = only
    $('stageNav').hidden = !!only
    $('stageLabel').textContent = (only ? 'Captured step' : 'Saved walkthrough') + ' · ' + date(deck.finished)
    move(0)
    $('stage').showModal()
  }
  $('stage').onkeydown = e => {
    if (['ArrowRight','ArrowLeft'].includes(e.key)) {e.preventDefault();move(e.key === 'ArrowRight' ? 1 : -1)}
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

  async function api(path,post=false) {
    const response = await fetch(path,{method:post?'POST':'GET',headers:{'x-soundcheck':config.key}})
    if (!response.ok) throw Error(response.status === 409 ? 'A run is active or scheduled.' :
      response.status === 400 ? 'Choose a future time within the next seven days.' : 'Could not reach this rehearsal. Refresh the desk.')
    return path.startsWith('/report') ? response.blob() : response.json()
  }
  function controls(disabled) {
    for (const id of ['go','scheduleBtn','fault']) $(id).disabled = disabled
  }
  function highlight() {
    Array.from($('runs').children).forEach(b => b.setAttribute('aria-pressed',String(run.id===b.dataset.id)))
  }
  async function select(id) {
    const token = ++generation
    const data = await api('/run?id='+id)
    if (token !== generation) return
    show(data.run,data.backup)
    highlight()
  }
  async function update(state) {
    busy = Boolean(state.active || state.schedule)
    controls(busy)
    setupError = !!state.error
    notice(state.error)
    signal()
    $('scheduled').hidden = !state.schedule
    if (state.schedule) $('when').textContent = 'Rehearsal set for ' + date(state.schedule.at) +
      (config.demo ? ' · ' + scenario[state.schedule.fault] : '') + '. Keep the computer awake and the server running.'
    const recent = state.history[0]?.id
    const changed = recent !== latest
    latest = recent
    const nextKey = JSON.stringify([state.history,Boolean(state.active)])
    if (nextKey !== historyKey) {
      historyKey = nextKey
      $('history').hidden = !recent
      $('runs').replaceChildren()
      for (const r of state.history) {
        const b = button(null,()=>select(r.id).catch(e=>notice(e.message)),run.id===r.id)
        b.disabled = !!state.active
        b.dataset.id = r.id
        b.className = r.status
        b.append(node('span',date(r.finished) + (r.fault ? ' · ' + scenario[r.fault] : '')),
          node('span',(r.failed?'Step '+r.failed+' failed':'Passed')+' · '+fmt(r.ms),'time'))
        $('runs').append(b)
      }
    }
    if (state.active) {
      generation++
      const key = JSON.stringify(state.active)
      if (watch !== key) show(state.active)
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
  async function command(path) {
    paused = true
    revision++
    controls(true)
    try {await update(await api(path,true))}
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
