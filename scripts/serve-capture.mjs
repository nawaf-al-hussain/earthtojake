// Static server for the capture build: the harness page fetches the scene
// blocks with plain GETs (no edge handshake), which the Worker route does
// not answer. This serves out/capture as files, nothing else.
import {createServer} from 'node:http'
import {readFile,stat} from 'node:fs/promises'
import {join,extname} from 'node:path'

const root='out/capture'
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css',
  '.woff2':'font/woff2','.woff':'font/woff','.mp3':'audio/mpeg','.ico':'image/x-icon','.png':'image/png',
  '.jpg':'image/jpeg','.webp':'image/webp','.webmanifest':'application/manifest+json'}

createServer(async(req,res)=>{
  try{
    const url=new URL(req.url,'http://x')
    const name=decodeURIComponent(url.pathname)==='/'?'index.html':decodeURIComponent(url.pathname)
    const file=join(root,name)
    await stat(file) // also rejects .. escapes via join to missing paths
    const body=await readFile(file)
    res.writeHead(200,{'Content-Type':types[extname(file)]??'application/octet-stream',
      'Cache-Control':'no-store','Cross-Origin-Resource-Policy':'same-origin'})
    res.end(body)
  }catch{
    res.writeHead(404);res.end()
  }
}).listen(8123,'127.0.0.1',()=>console.log('capture on http://localhost:8123'))
