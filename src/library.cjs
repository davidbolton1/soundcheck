'use strict'
const fs = require('node:fs')
const path = require('node:path')
const {randomUUID} = require('node:crypto')
const {record} = require('./record.cjs')
const {validate,resolveURL} = require('./plan.cjs')

function library(initial, {dir=path.resolve('.soundcheck/plans'),recorder=record}={}) {
  const plans=new Map([['start',{plan:initial}]])
  if (initial.baseURL==='$DEMO') {
    for (const key of ['agentic-checkout','auth0-concierge']) {
      const file='examples/'+key+'.json'
      plans.set(key,{plan:validate(require('../'+file)),file})
    }
  }
  if (fs.existsSync(dir)) {
    for (const entry of fs.readdirSync(dir,{withFileTypes:true})) {
      if (!entry.isFile() || !/^[a-f0-9-]{36}\.json$/.test(entry.name)) continue
      const file=path.join(dir,entry.name)
      try {
        const plan=validate(JSON.parse(fs.readFileSync(file,'utf8')))
        plans.set(entry.name,{plan,file:path.relative(process.cwd(),file)})
      } catch { /* Ignore damaged local recordings. */ }
    }
  }
  async function capture(input,signal) {
    const {url,name,session}=input
    if (typeof name!=='string' || !name.trim() || name.length>100 ||
        typeof url!=='string' || url.length>2048 || resolveURL(url).origin==='null' ||
        (session && !/^[a-zA-Z0-9_-]{1,64}$/.test(session))) throw Error('Invalid recording')
    const id=randomUUID()+'.json'
    fs.mkdirSync(dir,{recursive:true,mode:0o700})
    const output=path.join(dir,id)
    const result=await recorder(url,{name,session:session||undefined,output,signal})
    if (!result || signal.aborted) return
    plans.set(id,{plan:validate(result.plan),file:path.relative(process.cwd(),output)})
    return id
  }
  return {
    capture, get:id=>plans.get(id),
    list:()=>Array.from(plans,([id,{plan}])=>({id,name:plan.name}))
  }
}
module.exports={library}
