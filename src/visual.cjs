'use strict'

// Runs in a separate blank browser context with no demo scripts or storage.
// Downsample only the heatmap grouping, keeping the actual pixel comparison
// at capture resolution so small text shifts remain measurable.
async function compareImages({before,after,threshold}) {
  async function decode(src) {
    if (!src.startsWith('data:image/jpeg;base64,')) throw Error('Invalid screenshot')
    const img = new Image()
    img.src = src
    await img.decode()
    return img
  }
  const [a,b] = await Promise.all([decode(before),decode(after)])
  const w=b.width,h=b.height
  if (a.width!==w || a.height!==h) return {changed:true,percent:100,resize:true}
  const canvas=document.createElement('canvas')
  canvas.width=w
  canvas.height=h
  const ctx=canvas.getContext('2d',{willReadFrequently:true})
  function pixels(img) {
    ctx.drawImage(img,0,0)
    return ctx.getImageData(0,0,w,h).data
  }
  const left=pixels(a),right=pixels(b)
  let diff=0
  const block=24, cols=Math.ceil(w/block), cells=new Uint16Array(cols*Math.ceil(h/block))
  for(let y=0,i=0;y<h;y++) for(let x=0;x<w;x++,i+=4) {
    if (Math.max(Math.abs(left[i]-right[i]),Math.abs(left[i+1]-right[i+1]),Math.abs(left[i+2]-right[i+2]))>42) {
      cells[Math.floor(y/block)*cols+Math.floor(x/block)]++
      diff++
    }
  }
  const ratio=diff*100/(w*h)
  const result={percent:Number(ratio.toFixed(2)),changed:ratio>=threshold}
  if (!result.changed) return result
  ctx.fillStyle='rgba(9,14,23,.53)'
  ctx.fillRect(0,0,w,h)
  for(let n=0;n<cells.length;n++) {
    if(cells[n]<5) continue
    const x=(n%cols)*block,y=Math.floor(n/cols)*block
    ctx.drawImage(b,x,y,block,block,x,y,block,block)
    ctx.fillStyle='rgba(255,109,54,.32)'
    ctx.fillRect(x,y,block,block)
    ctx.strokeStyle='#ffbd60'
    ctx.strokeRect(x+.5,y+.5,block-1,block-1)
  }
  result.overlay=canvas.toDataURL('image/jpeg',.86)
  return result
}
async function inspectVisuals(browser,run,reference,plan) {
  if (plan.visual === false || plan.capture === false || !reference) return
  let sandbox
  run.referenceId = reference.id
  run.changed = []
  try {
    for (const [i,step] of run.steps.entries()) {
      if (step.status !== 'passed') continue
      const before = reference.steps[i]?.image
      if (!before || !step.image) {
        step.visual={unavailable:true}
        run.visualIncomplete=true
      } else if (before===step.image) step.visual={percent:0,changed:false}
      else {
        sandbox ||= await browser.newPage()
        const {overlay,...visual} = await sandbox.evaluate(compareImages,{before,after:step.image,threshold:plan.visualThreshold ?? 1})
        step.visual=visual
        if (overlay) step.overlay=overlay
        if (visual.changed) run.changed.push(i+1)
      }
    }
  } catch { run.visualIncomplete=true }
  finally { await sandbox?.close().catch(()=>{}) }
  if (!run.failed && (run.changed.length || run.visualIncomplete)) run.status='review'
}
module.exports = {inspectVisuals,compareImages}
