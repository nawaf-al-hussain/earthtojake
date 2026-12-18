// Serve the Spider-Man animation preview: node tools/spider/preview.mjs
// then http://localhost:8123/ — development only, nothing in the game build.
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {extname,join,normalize} from 'node:path'

const root=new URL('../../',import.meta.url).pathname
const types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript',
  '.bin':'application/octet-stream','.css':'text/css','.map':'application/json'}

createServer(async(req,res)=>{
  try{
    const url=new URL(req.url,'http://x')
    let path=url.pathname
    if(path==='/')path='/tools/spider/preview.html'
    else if(path==='/spider.bin')path='/out/people/spider.bin'
    else if(path.startsWith('/three/'))path='/node_modules'+path
    else if(path.startsWith('/node_modules/')||path.startsWith('/src/')||path.startsWith('/out/'))path='/'+path
    else path='/tools/spider'+path
    const file=normalize(join(root,path))
    if(!file.startsWith(root))throw Error('outside')
    const data=await readFile(file)
    res.writeHead(200,{'content-type':types[extname(file)]??'application/octet-stream',
      'cache-control':'no-store'})
    res.end(data)
  }catch{
    res.writeHead(404);res.end('not found')
  }
}).listen(process.env.PORT||8123,()=>console.log('Spider-Man preview on http://localhost:'+(process.env.PORT||8123)+'/'))
