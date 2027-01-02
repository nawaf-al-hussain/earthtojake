// Deploy the pages build to Vercel through the v13 API. The token comes
// from VERCEL_TOKEN (env) — never written here. The project and team are
// pinned and verified before and after firing (the Stage 1 owner-ID lesson).
//
//   VERCEL_TOKEN=<token> node scripts/vercel-deploy-pages.mjs
//
// The deployment ships out/pages plus the owner-local SpiderFuser GLBs
// staged at out/pages/out/spidey (the front door fetches them at
// ?spideyglb=1). Large files go to /v2/files first; everything smaller is
// inlined. Files already in the team's store are matched by sha and skipped.
import {readFileSync,readdirSync,statSync,mkdirSync,writeFileSync} from 'node:fs'
import {join,relative,basename} from 'node:path'

const TOKEN=process.env.VERCEL_TOKEN
if(!TOKEN||!TOKEN.trim())throw Error('VERCEL_TOKEN missing')
const PROJECT=process.env.VERCEL_PROJECT||'prj_cqUjjxFwyubmRFfNoq5yjEzUxuY0'
const TEAM=process.env.VERCEL_TEAM||'team_fmCnzU59S2b12J5HkVU8HSKW'
const ROOT=join(process.cwd(),'out','pages')
const API='https://api.vercel.com'
const headers=()=>({Authorization:'Bearer '+TOKEN})

async function api(path,init={},base=API){
  const res=await fetch(base+path,{...init,headers:{...headers(),...(init.headers||{})}})
  const text=await res.text()
  if(!res.ok)throw Error(path+' -> '+res.status+' '+text.slice(0,300))
  return text?JSON.parse(text):null
}

async function main(){
  // whoami first: the token's own identity, before anything else.
  const me=await api('/v2/user')
  console.log('token user:',me.user?.username||me.user?.email||me.user?.id)
  const proj=await api('/v9/projects/'+PROJECT+'?teamId='+TEAM)
  console.log('project:',proj.name,'accountId:',proj.accountId,'latest:',proj.latestDeployments?.[0]?.uid||'none')
  if(proj.name!=='tasm2-swingverse')throw Error('project mismatch: '+proj.name)

  // walk out/pages
  const files=[]
  const walk=(dir)=>{
    for(const entry of readdirSync(dir,{withFileTypes:true})){
      const full=join(dir,entry.name)
      if(entry.isDirectory())walk(full)
      else{
        const rel=relative(ROOT,full).split('\\').join('/')
        files.push({rel,path:full,size:statSync(full).size})
      }
    }
  }
  walk(ROOT)
  const total=files.reduce((s,f)=>s+f.size,0)
  console.log('files:',files.length,'total',(total/1048576).toFixed(1),'MB')

  // sha1 each file
  const {createHash}=await import('node:crypto')
  for(const f of files){
    f.sha=createHash('sha1').update(readFileSync(f.path)).digest('hex')
  }

  // /v2/files for everything: the v13 create requires every sha in the
  // store (duplicates answer 409 and cost nothing).
  const need=files
  console.log('files to /v2/files:',need.length)
  let uploaded=0
  for(const f of need){
    const res=await fetch(API+'/v2/files?teamId='+TEAM,{
      method:'POST',
      headers:{...headers(),'Content-Type':'application/octet-stream',
        'x-vercel-digest':f.sha,'Content-Length':String(f.size)},
      body:readFileSync(f.path)})
    if(res.status===200){uploaded++}
    else{
      const t=await res.text()
      if(res.status===409){/* already in the store under this sha */}
      else throw Error('/v2/files '+f.rel+' -> '+res.status+' '+t.slice(0,200))
    }
  }
  console.log('uploaded to store:',uploaded)

  const payload={
    name:'tasm2-swingverse',
    target:process.env.VERCEL_TARGET||'production',
    meta:{},
    files:files.map(f=>({file:'/'+f.rel,sha:f.sha,size:f.size}))
  }
  const dep=await api('/v13/deployments?teamId='+TEAM,{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)})
  console.log('deployment created:',dep.id,'ready:',dep.readyState)
  // poll to READY
  for(let i=0;i<120;i++){
    await new Promise(r=>setTimeout(r,5000))
    const d=await api('/v13/deployments/'+dep.id+'?teamId='+TEAM)
    if(d.readyState==='READY'){
      console.log('READY:',d.url)
      const alias=await api('/v13/deployments/'+dep.id+'?teamId='+TEAM+'&populateTarget=1')
      console.log('alias target:',JSON.stringify(alias.target??null))
      return
    }
    if(d.readyState==='ERROR')throw Error('deployment ERROR: '+(d.errorMessage||''))
    process.stdout.write('.')
  }
  throw Error('deployment did not become READY in 10 minutes')
}
main().catch(e=>{console.error('DEPLOY FAILED:',e.message);process.exit(1)})
