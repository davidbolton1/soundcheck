'use strict'
const http = require('node:http')
const {randomBytes} = require('node:crypto')

const style = `
*{box-sizing:border-box}
body{margin:0;background:#eff5fa;color:#122a46;font:16px/1.5 system-ui,sans-serif}
header,main,footer{width:min(1080px,91%);margin:auto}
header,footer,.row{display:flex;align-items:center;justify-content:space-between;gap:16px}
header{padding:28px 0 35px}
.brand{font-size:25px;font-weight:750;letter-spacing:-1px;display:flex;align-items:center;gap:10px}
small,.muted,footer{color:#526980;font-size:14px}
main{display:grid;grid-template-columns:42% 58%;border-radius:24px;overflow:hidden;background:white;box-shadow:0 20px 65px #173e6513}
aside{position:relative;min-height:530px;background:#c9e2fa;padding:42px 36px;isolation:isolate}
aside svg{position:absolute;z-index:-1;inset:auto 0 0;width:100%}
article{padding:clamp(28px,5vw,66px);align-self:center}
h1,h2,p{margin:0 0 16px}
h2{font-weight:550;line-height:1.05;letter-spacing:-1.6px;font-size:clamp(30px,3vw,41px)}
h1{font:normal clamp(38px,4vw,55px)/1.03 Georgia,serif;letter-spacing:-2.1px}
.kicker{font-size:11px;color:#315a84;letter-spacing:2px;font-weight:750;text-transform:uppercase}
label{display:block;font-size:14px;font-weight:600;margin-top:18px}
input,button{padding:14px 16px;display:block;width:100%;font:inherit;border-radius:10px}
input{margin-top:5px;border:1px solid #bacde0;color:#132b45;background:#fbfdff}
button{background:#14355e;color:white;border:0;font-weight:600;cursor:pointer;margin-top:22px}
button:hover{background:#214f87}
button:disabled{opacity:.65}
.row{border-bottom:1px solid #e0ebf5;padding:13px 0;font-size:15px}
#amount{font-size:26px;letter-spacing:-1px}
.error,.success{font-size:15px;padding:13px 16px;border-radius:10px;margin:16px 0 0}
.error{background:#fff0e7;color:#913513}
.success{background:#ddf6ee;color:#11604f}
footer{padding:24px 0;font-size:12px}
@media(max-width:760px){main{grid-template-columns:1fr}aside{min-height:0;padding:24px}aside svg{width:46%}aside h1{font-size:30px}header{padding:18px 0}article{padding:28px 24px}}
`
function page(body, user = false) {
  return `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Floe · Deal desk</title><style>${style}</style>
<header><div class="brand"><svg width="31" height="31" viewBox="0 0 32 32" aria-hidden="true">
<path fill="#21588b" d="M0 19 12 1h13L13 19z"/><path fill="#6ca9d6" d="M7 31 19 13h13L20 31z"/></svg>Floe</div>
${user ? '<small id="seller">Rae Park · Sales</small>' : '<small>Sales workspace</small>'}</header>
<main><aside><p class="kicker">Deal desk &nbsp; / &nbsp; 01</p><h1>From quote<br>to close.</h1>
<svg viewBox="0 0 450 340" aria-hidden="true">
<circle cx="316" cy="108" r="86" fill="#f1f8ff"/>
<path d="M0 183 80 132 152 163 263 112 450 187V340H0" fill="#8ebcdd"/>
<path d="M0 216 162 174 341 197 450 173V340H0" fill="#5186b3"/>
<path d="M0 248 225 224 450 236V340H0" fill="#305880"/>
<path d="m65 216 77-113 35 16 49-76 64 109 32 10 35 54-158 26z" fill="#f8fcff"/>
<path d="m65 216 77-113 8 73 76-133-27 199z" fill="#b0d8f7"/>
<path d="m199 242 27-199 64 109 32 10 35 54z" fill="#76afdb"/>
<path d="m199 242 83-84-56-115z" fill="#4c8bbe"/>
<path d="m65 216 134 26 158-26-129 101z" fill="#699ccb" opacity=".6"/>
<path d="m199 242 158-26-129 101z" fill="#14375a" opacity=".7"/>
<path d="M12 231h95m191 12h121M23 274h126m181 26h120" stroke="#c6e6ff" stroke-width="2"/>
</svg></aside><article>${body}</article></main>
<footer><span>Floe &nbsp; / &nbsp; Demo workspace</span><span>No emails sent</span></footer></html>`
}
function login(error = false) {
  return page(`<h2>Welcome back</h2><p class="muted">Sign in to review your deals.</p>
    ${error ? '<p class="error" role="alert">Sign-in failed. Check your demo account.</p>' : ''}
    <form method="post" action="/login">
      <label>Work email<input id="email" type="email" name="email" required></label>
      <label>Password<input id="pass" type="password" name="password" required></label>
      <button id="signin">Sign in →</button>
    </form>`)
}
function quote(ready = false) {
  return page(`<p class="kicker" id="receipt">Renewal &nbsp; / &nbsp; Q-1084</p>
    <h2 id="account">Pacific Labs</h2><p class="muted">Enterprise plan · 120 seats · Annual</p>
    <div class="row">List price <b>$96,000</b></div>
    <div class="row">Discount · 12.5% <b>−$12,000</b></div>
    <div class="row">Annual total <strong id="amount">$84,000</strong></div>
    ${ready ? '<p class="success" id="outcome">Ready to send · Finance approved</p>' : `
      <p class="muted" style="margin-top:15px">Discounts over 10% require finance approval.</p>
      <div id="decision" aria-live="polite"></div>
      <button id="review">Request finance approval →</button>
      <form action="/prepare" method="post" hidden id="next"><button id="prepare">Prepare quote →</button></form>
      <script>
        const button = document.querySelector('#review')
        const decision = document.querySelector('#decision')
        button.onclick = async () => {
          button.disabled = true
          try {
            const result = await fetch('/api/review', {method:'POST'})
            if (!result.ok || !(await result.json()).approved) throw Error()
            decision.className = 'success'
            decision.textContent = 'Approved by Finance'
            button.remove()
            document.querySelector('#next').hidden = false
          } catch {
            decision.className = 'error'
            decision.textContent = 'Finance is unavailable. Your draft is saved.'
            button.disabled = false
          }
        }
      </script>`}`, true)
}

async function startDemo(fault = 'none') {
  if (!['none','auth','data','integration','layout'].includes(fault)) throw Error('Unknown demo fault')
  const sessions = new Map()
  const server = http.createServer(async (req, res) => {
    const send = (status, body, headers = {}) => {
      res.writeHead(status, {'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store',...headers})
      res.end(body)
    }
    try {
      if (req.headers.host !== '127.0.0.1:' + server.address().port) return send(403, '')
      const route = req.method + ' ' + req.url
      if (route === 'GET /') return send(200, login())
      if (route === 'GET /favicon.ico') return send(204, '')
      if (route === 'POST /login') {
        let body = ''
        for await (const chunk of req) {
          body += chunk
          if (body.length > 4096) return send(413, '')
        }
        const form = new URLSearchParams(body)
        if (fault === 'auth' || form.get('email') !== 'rae@floe.test' ||
            form.get('password') !== 'demo-only') return send(401, login(true))
        const token = randomBytes(24).toString('hex')
        sessions.set(token, {approved:false})
        return send(303, '', {Location:'/deals','Set-Cookie':'floe=' + token + '; HttpOnly; SameSite=Strict; Path=/'})
      }
      const token = /(?:^|;\s*)floe=([a-f0-9]+)/.exec(req.headers.cookie || '')?.[1]
      const session = sessions.get(token)
      if (!session) return send(401, login(true))
      if (route === 'GET /deals') return send(200, page(fault === 'data'
        ? '<h2>No renewals</h2><p>Sync your deals to start quoting.</p>'
        : '<p class="kicker">My deals / 01</p><h2>Renewals</h2><div class="row">Pacific Labs <b>Q-1084</b></div><button id="deal" onclick="location.href=\'/quote\'">Open draft →</button>', true))
      if (route === 'GET /quote' && fault !== 'data') return send(200, fault === 'layout' ? quote().replace('</style>','main{grid-template-columns:24% 76%}aside{background:#ffd1ac}article{padding:28px}</style>') : quote())
      if (route === 'POST /api/review' && fault !== 'data') {
        session.approved = fault !== 'integration'
        return send(session.approved ? 200 : 503, JSON.stringify(session), {'Content-Type':'application/json'})
      }
      if (route === 'POST /prepare') return session.approved ? send(200, quote(true)) : send(403, 'Approval required')
      return send(404, '')
    } catch { if (!res.headersSent) send(500, 'Demo request failed') }
  })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  return {
    url: 'http://127.0.0.1:' + server.address().port,
    close: () => new Promise(resolve => {
      server.close(resolve)
      server.closeAllConnections()
    })
  }
}
module.exports = {startDemo}
