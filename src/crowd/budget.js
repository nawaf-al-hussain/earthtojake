// How much of the crowd is drawn, by how the frames are going: which step
// of the crowd's `tiers` (index.js) is in use.
//
// Every WINDOW frames, from WARM ms after the crowd arrives, it looks at
// three things.
//
// The crowd's own cost in a frame: over COST ms it steps down outright.
// The cost is the mean of all but the dearest few frames (SPARE of them),
// so a pause that happened to fall inside the crowd's work is not taken
// for it. Where the steps shed little of that cost (`tried`: a phone,
// whose others are light figures alone, and whose cost is mostly hearing
// them), it only tries the step, as below.
//
// The frames shown late. A display shows a frame that was not ready in
// time for twice as long, so the mean time of a frame over the usual one
// (the median) is the share of frames dropped, whatever the display's
// rate. While more than LATE of them are, the crowd may cost only TIGHT
// ms; under that, it tries the next lighter step.
//
// The usual frame itself against the quickest seen lately: a page that
// has slowed as a whole also tries a lighter step, and so does a step of
// the game's own quality governor (quality.js), which needs two slow
// seconds before it sheds detail, so the crowd usually goes first.
//
// A trial is TRIAL windows, alternately with and without the step, so a
// change in the scene weighs on both sides alike. The step is kept only if
// the frames with it are clearly quicker; otherwise the crowd was not the
// cause, and none is tried for HOLD ms.
//
// The crowd is a guest. At its lightest step, where the frames still say
// it costs too much, it tries drawing nothing at all (`none`), the same
// way; if the frames without it are quicker by more than GUEST, it goes
// (`gone`), for the rest of the page.
//
// It climbs back a step after CALM quiet windows. A climb that has to be
// undone doubles the wait before the next, so a crowd the device cannot
// hold is not tried over and over.
export const WINDOW=60, SPARE=.1, WARM=10000, COST=1.2, TIGHT=.5, LATE=.08, TRIAL=6, KEEP=.96, HOLD=30000, GUEST=.95, CALM=8, WAIT=20000, WAIT_MOST=320000
// A frame this many times the usual one is a stall (something loaded, the
// tab was away), not the rate: left out, as the governor leaves it out.
const STALL=2.5

// `lowest` is the last step it goes to on its own and `floor` the fullest
// it climbs to. `from` is the step it starts at, the floor unless lighter:
// a crowd that starts light climbs to the floor as the frames allow,
// rather than starting full and shedding while the game starts. `lighter(tier)` names the next step that would draw less
// than is drawn now, or -1. `pinned` holds one step whatever the frames
// do. `start` is when the crowd arrived, in the clock `frame` is given.
// `tried` makes a cost over the limit a trial, not a step. `none` is the
// step that draws nothing, and `gone` is called once the crowd should go.
export function budget({lowest,floor=0,from=floor,lighter=tier=>tier<lowest?tier+1:-1,pinned=null,start=0,tried=false,none=null,gone=null}){
  let tier=pinned??Math.min(Math.max(from,floor),lowest),left=false,best=Infinity,calm=0,slow=0,last=0,trial=null,hold=0,fell=-Infinity,wait=WAIT,rose=false
  const spans=[],works=[],notes=[]
  const note=(now,why)=>{notes.push(Math.round(now/100)/10+' '+why+' -> '+tier);if(notes.length>24)notes.shift()}
  // A step down that undoes a climb makes the next climb wait longer.
  function fall(now){
    fell=now;calm=0;slow=0
    if(rose){wait=Math.min(wait*2,WAIT_MOST);rose=false}
  }
  function begin(now,why){
    if(pinned!==null||trial)return
    let to=lighter(tier)
    if(to<0||to>lowest){
      if(none===null||tier!==lowest)return
      to=none
    }
    trial={from:tier,to,with:0,without:0,windows:0}
    tier=to;calm=0;note(now,why)
  }
  // A frame: when it began, and what the crowd cost in the one before.
  // Returns the step to draw it at.
  function frame(now,work){
    if(left)return tier
    const span=last?now-last:0
    last=now
    if(pinned!==null||now<start+WARM||!span||span>250)return tier
    spans.push(span);works.push(work)
    if(spans.length<WINDOW)return tier
    spans.sort((a,b)=>a-b)
    const median=spans[spans.length>>1]
    let sum=0,n=0
    for(const s of spans)if(s<=median*STALL){sum+=s;n++}
    const mean=sum/n,late=mean/median-1
    works.sort((a,b)=>a-b)
    const kept=Math.max(1,Math.round(works.length*(1-SPARE)))
    let cost=0
    for(let i=0;i<kept;i++)cost+=works[i]
    cost/=kept
    spans.length=0;works.length=0
    // The quickest recent window: forgets a percent a window, so a slower
    // part of the city becomes the new normal within half a minute.
    best=Math.min(best*1.01,median)
    if(trial){
      if(tier===trial.to)trial.with+=mean;else trial.without+=mean
      if(++trial.windows<TRIAL){tier=tier===trial.to?trial.from:trial.to;return tier}
      if(trial.to===none&&trial.with<trial.without*GUEST){
        tier=none;left=true;trial=null;note(now,'gone')
        gone?.()
        return tier
      }
      if(trial.to!==none&&trial.with<trial.without*KEEP){tier=trial.to;fall(now);note(now,'kept')}
      else{tier=trial.from;hold=now+HOLD;slow=0;note(now,'undone')}
      trial=null
      return tier
    }
    slow=late>LATE?slow+1:0
    const most=slow>=2?TIGHT:COST
    if(cost>most&&tier===lowest&&none!==null){
      if(now>hold)begin(now,'cost '+cost.toFixed(2))
      return tier
    }
    if(cost>most&&tier<lowest&&tried){
      if(now>hold){
        begin(now,(slow>=2?'late '+Math.round(late*100)+'% ':'')+'cost '+cost.toFixed(2))
        return tier
      }
    }else if(cost>most&&tier<lowest){
      const to=lighter(tier)
      if(to>=0&&to<=lowest){
        const why=(slow>=2?'late '+Math.round(late*100)+'% ':'')+'cost '+cost.toFixed(2)
        tier=to;fall(now);note(now,why)
        return tier
      }
    }
    if(median>best*1.2&&now>hold)begin(now,'slow '+median.toFixed(1)+'/'+best.toFixed(1))
    else if(slow>=2&&now>hold)begin(now,'late '+Math.round(late*100)+'%')
    else if(late<LATE/2&&median<best*1.08&&cost<.7&&now>hold&&now-fell>wait){
      if(++calm>=CALM&&tier>floor){tier--;calm=0;rose=true;note(now,'calm')}
    }else calm=0
    return tier
  }
  // The game shed detail of its own.
  function shed(now){
    fell=now
    if(now>start+WARM)begin(now,'governor')
  }
  return {frame,shed,notes,get tier(){return tier},get gone(){return left},get wait(){return wait},get trial(){return trial}}
}
