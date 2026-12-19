// Only with ?crowdstats: what the crowd costs, for measuring it. GPU time
// of the crowd's own draws where the browser offers timer queries, the
// player's position, and a way to start a fresh window.
// `more()`, if given, lists meshes made later (the full characters, as
// they are built), timed from the first frame each is seen.
export function measure(ctx,game,stats,meshes,more=null){
  const gl=ctx.renderer.getContext()
  const ext=gl.getExtension('EXT_disjoint_timer_query_webgl2')
  stats.gpu=0;stats.gpuSamples=0;stats.gpuAvailable=!!ext;stats.gpuBy={}
  const pending=[]
  function hook(mesh){
    let open=null
    const before=mesh.onBeforeRender,after=mesh.onAfterRender
    mesh.onBeforeRender=function(...a){
      before.apply(this,a)
      if(pending.length<48){open=gl.createQuery();gl.beginQuery(ext.TIME_ELAPSED_EXT,open)}
    }
    mesh.onAfterRender=function(...a){
      after.apply(this,a)
      if(open){gl.endQuery(ext.TIME_ELAPSED_EXT);open.mesh=mesh.name;pending.push(open);open=null}
    }
  }
  if(ext)for(const mesh of meshes)hook(mesh)
  let hooked=0
  const zero=()=>{
    Object.assign(stats,{down:0,up:0,messages:0,decode:0,frames:0,work:0,long:0,gpu:0,gpuSamples:0,gpuBy:{},since:performance.now()})
  }
  stats.reset=zero
  ctx.tick(()=>{
    if(ext&&more){const list=more();while(hooked<list.length)hook(list[hooked++])}
    const p=game.motor.position
    stats.me=[p.x,p.y,p.z]
    while(pending.length&&gl.getQueryParameter(pending[0],gl.QUERY_RESULT_AVAILABLE)){
      const q=pending.shift()
      if(!gl.getParameter(ext.GPU_DISJOINT_EXT)){
        const ms=gl.getQueryParameter(q,gl.QUERY_RESULT)/1e6
        stats.gpu+=ms;stats.gpuSamples++
        const by=stats.gpuBy[q.mesh]??=[0,0]
        by[0]+=ms;by[1]++
      }
      gl.deleteQuery(q)
    }
  })
}
