'use strict'
const fs = require('node:fs')
const path = require('node:path')
const {createHash, randomUUID} = require('node:crypto')
const {summary} = require('./runner.cjs')

const read = name => fs.readFileSync(path.join(__dirname, '..', 'ui', name), 'utf8')
function documentFor(data) {
  // Keep untrusted plan strings out of executable markup, including </script>.
  const payload = JSON.stringify(data).replaceAll('<', '\\u003c')
  return read('index.html')
    .replace('/*styles*/', () => read('desk.css'))
    .replace('/*script*/', () => read('desk.js'))
    .replace('/*payload*/', () => payload)
}
function writePrivate(file, data) {
  fs.mkdirSync(path.dirname(file), {recursive:true, mode:0o700})
  const tmp = file + '.' + randomUUID() + '.tmp'
  fs.writeFileSync(tmp, data, {mode:0o600, flag:'wx'})
  fs.renameSync(tmp, file)
}
function storage(plan, root=path.resolve('.soundcheck')) {
  const session = plan.session ? path.join(root,'sessions',plan.session + '.json') : undefined
  let epoch = null
  if (session && fs.existsSync(session)) {
    try { epoch = JSON.parse(fs.readFileSync(session,'utf8')).epoch }
    catch { throw Error('Saved session is unreadable. Remove it and sign in again.') }
  }
  // Use a new archive for every saved login and operator-selected account profile.
  const scope = JSON.stringify([plan,epoch,process.env.SOUNDCHECK_PROFILE || 'default'])
  const fingerprint = createHash('sha256').update(scope).digest('hex').slice(0,20)
  const dir = path.join(root,'runs',fingerprint)
  const file = (id, suffix='json') => path.join(dir, id + '.' + suffix)
  function ids() {
    return fs.existsSync(dir) ? fs.readdirSync(dir)
      .filter(n => /^\d{13}-[\da-f-]{36}\.json$/.test(n))
      .map(n => n.slice(0,-5)).sort().reverse() : []
  }
  function load(id) {
    if (!id || !ids().includes(id)) return null
    return JSON.parse(fs.readFileSync(file(id),'utf8'))
  }
  function backupFor(run) {
    if (!run || plan.capture === false) return null
    if (run.status === 'passed' && run.steps.every(s => s.image)) return run
    return load(run.backupId)
  }
  function save(run) {
    const id = Date.now() + '-' + randomUUID()
    run.id = id
    const last = load(ids()[0])
    const backup = last && backupFor(last)
    if (backup && (run.failed || run.steps.some(s => !s.image))) run.backupId = backup.id
    const previous = backupFor(run)
    const html = documentFor({mode:'offline',run,backup:previous === run ? null : previous})
    writePrivate(file(id,'html'), html)
    writePrivate(file(id,'summary.json'), JSON.stringify(summary(run),null,2))
    writePrivate(file(id),JSON.stringify(run))
    // Keep the last ten reports and the success they still rely on.
    const all = ids()
    const pinned = new Set(all.slice(0,10).map(n => load(n)?.backupId))
    for (const old of all.slice(10)) {
      if (!pinned.has(old)) for (const ext of ['json','summary.json','html']) fs.rmSync(file(old,ext),{force:true})
    }
    return {report:file(id,'html'),json:file(id,'summary.json')}
  }
  function history() {
    return ids().slice(0,10).map(n => {
      const {id, name, finished, status, ms, failed, fault} = JSON.parse(fs.readFileSync(file(n,'summary.json'),'utf8'))
      return {id,name,finished,status,ms,failed,fault}
    })
  }
  return {dir, save, load, history, backupFor, file, session, epoch}
}
module.exports = {storage, documentFor, writePrivate}
