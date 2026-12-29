#!/usr/bin/env node
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const {parseArgs} = require('node:util')
const {validate, resolveURL} = require('../src/plan.cjs')
const {launch,login} = require('../src/launch.cjs')
const {desk} = require('../src/desk.cjs')
const {storage} = require('../src/store.cjs')
const {summary} = require('../src/runner.cjs')

const help = `Soundcheck   |   Rehearse before you share your screen

node bin/soundcheck.cjs desk [plan.json] [--port 4321] [--headed] [--calendar meetings.ics|env --keyword demo --lead 15]
node bin/soundcheck.cjs record https://demo.example [--name "My demo"] [--output demo.local.json] [--session seller]
node bin/soundcheck.cjs run [plan.json] [--headed] [--json] [--fault auth|data|integration|layout]
node bin/soundcheck.cjs init https://demo.example "Visible text"
node bin/soundcheck.cjs validate [plan.json]
node bin/soundcheck.cjs login plan.json

Omit the plan to use Floe, the built-in practice demo.
Run exits with 0 for a pass, 1 for a broken step, 2 for setup errors and 3 for visual review.`

async function main() {
  const {values,positionals:[cmd='desk',target,expected,...extra]} = parseArgs({allowPositionals:true,
    options:{headed:{type:'boolean'},json:{type:'boolean'},help:{type:'boolean',short:'h'},port:{type:'string'},
      calendar:{type:'string'},keyword:{type:'string'},lead:{type:'string'},
      output:{type:'string'},name:{type:'string'},session:{type:'string'},fault:{type:'string'}}})
  if (values.help || cmd === 'help') return console.log(help)
  if (extra.length || (expected && cmd !== 'init') || !['run','desk','record','init','login','validate'].includes(cmd)) throw Error(help)
  if (cmd !== 'desk' && values.calendar || !values.calendar && (values.keyword || values.lead)) throw Error(help)
  if (cmd === 'record') {
    if (!target) throw Error(help)
    const {record}=require('../src/record.cjs')
    const result=await record(target,values)
    if (result) {
      console.log('Saved '+result.plan.steps.length+' steps in '+result.output)
      if (values.session) console.log('Save the login first with npm run check -- login "' + result.output + '"')
      console.log('Open with npm start -- "' + result.output + '"')
    } else console.log('Recording cancelled.')
    return
  }
  if (cmd === 'init') {
    if (!target || !expected) throw Error(help)
    const url = resolveURL(target)
    if (url.search || url.hash) throw Error('Use a start URL without a query or fragment.')
    const plan = validate({name:url.hostname + ' walkthrough',baseURL:url.origin,steps:[
      {name:'Confirm the opening screen',kind:'navigation',actions:[{goto:url.pathname},{text:'body',includes:expected}],
       cue:'Open with the customer’s goal.',fallback:'Use the saved opening screen or a slide of the customer workflow.'}
    ]})
    fs.writeFileSync('demo.local.json',JSON.stringify(plan,null,2) + '\n',{flag:'wx',mode:0o600})
    console.log('Created demo.local.json. Add the next steps, then run npm start -- demo.local.json')
    return
  }
  if (values.fault && (cmd !== 'run' || !['none','auth','data','integration','layout'].includes(values.fault))) throw Error(help)
  const file = target || path.join(__dirname,'../demo/plan.json')
  let source
  try { source = JSON.parse(fs.readFileSync(file,'utf8')) } catch { throw Error('Could not read the plan. Check its path and JSON syntax.') }
  const plan = validate(source)
  const store = storage(plan)
  if (cmd === 'validate') return console.log('Valid plan · ' + plan.steps.length + ' steps')
  if (cmd === 'login') return login(plan,store)
  if (cmd === 'desk') {
    const port = Number(values.port || 0)
    if (!Number.isInteger(port) || port < 0 || port > 65535) throw Error('Invalid port.')
    const calendar=values.calendar ? {source:values.calendar,keyword:values.keyword,lead:values.lead===undefined?15:Number(values.lead)} : undefined
    const {origin} = await desk(plan,store,{port,headed:values.headed,calendar,planFile:target})
    console.log('Soundcheck · Open ' + origin + ' in your browser. Press Ctrl+C to stop.')
    return
  }
  const {run,files} = await launch(plan,store,{...values,progress:r => {
    const i = r.steps.findIndex(s => s.status === 'running')
    if (!values.json) console.log((i+1) + '/' + r.steps.length + '  ' + r.steps[i].name)
  }})
  if (values.json) console.log(JSON.stringify({...summary(run),files}))
  else {
    if (run.failed) {
      const step = run.steps[run.failed-1]
      console.log('\nSTOP · Step ' + run.failed + ' · ' + step.name + ' · Action ' + step.action)
      console.log(step.expected + ' — ' + step.problem)
      if (step.diagnosis) console.log(step.diagnosis)
      console.log(step.fix + '\nFallback · ' + step.fallback)
      console.log((run.steps.length - run.failed) + ' later steps unchecked.')
    } else if (run.status==='review') {
      console.log(run.visualIncomplete ? 'REVIEW · Visual comparison incomplete.' :
        'REVIEW · Screen changed at step(s) '+run.changed.join(', ')+'. Compare with the saved reference before presenting.')
    } else console.log('\nPASS · All ' + run.steps.length + ' steps passed.')
    if (run.steps.some(s=>s.capture === 'missing')) console.warn('Some screenshots could not be saved.')
    console.log('Report · ' + files.report)
  }
  if (run.failed) process.exitCode = 1
  else if (run.status==='review') process.exitCode = 3
}
main().catch(error => {
  const message = error.message || ''
  if (message.includes('Executable doesn')) console.error('Install Chromium with npm run browser.')
  else if (error.code === 'EEXIST') console.error('demo.local.json already exists. No changes made.')
  else if (/Call log:|browserType\.|page\.|context\.|JSON|storageState/i.test(message) && !message.startsWith('Could not read the plan') && !message.startsWith('Soundcheck   |')) console.error('Check Chromium, the plan and your saved session.')
  else console.error(message.split('\n').slice(0,message === help ? 20 : 1).join('\n'))
  process.exitCode = 2
})
