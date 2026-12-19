// A small WebSocket server side (RFC 6455) for the crowd's binary messages,
// with no dependencies: the handshake, masked client frames in, unmasked
// frames out, ping and close. Text and fragmented messages are refused, as
// is any message longer than `most` bytes.
import {createHash} from 'node:crypto'

const GUID='258EAFA5-E914-47DA-95CA-C5AB0DC85B11'

// Answer an HTTP upgrade. Returns a connection {send, close, onMessage,
// onClose, written, read} or null when the request was refused.
export function upgrade(req,socket,{most=64,backlog=256*1024}={}){
  const key=req.headers['sec-websocket-key']
  if(req.headers.upgrade?.toLowerCase()!=='websocket'||!key||!/^[A-Za-z0-9+/=]{16,40}$/.test(key)){
    socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n')
    return null
  }
  const accept=createHash('sha1').update(key+GUID).digest('base64')
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n'+
    'Sec-WebSocket-Accept: '+accept+'\r\n\r\n')
  socket.setNoDelay(true)
  let buffer=Buffer.alloc(0),open=true
  const conn={written:0,read:0,dropped:0,onMessage:null,onClose:null,
    send(data){
      if(!open)return
      // A page that cannot keep up misses frames rather than queueing them.
      if(socket.writableLength>backlog){conn.dropped++;return}
      const body=Buffer.from(data instanceof ArrayBuffer?new Uint8Array(data):data)
      const n=body.length
      const head=n<126?Buffer.from([0x82,n]):n<65536?Buffer.from([0x82,126,n>>8,n&255]):null
      if(!head)return
      conn.written+=head.length+n
      socket.write(Buffer.concat([head,body]))
    },
    close(code=1000,reason=''){
      if(!open)return
      open=false
      const words=Buffer.from(reason.slice(0,120))
      socket.end(Buffer.concat([Buffer.from([0x88,2+words.length,code>>8,code&255]),words]))
      conn.onClose?.()
    }
  }
  function fail(code){conn.close(code)}
  socket.on('data',chunk=>{
    if(!open)return
    buffer=buffer.length?Buffer.concat([buffer,chunk]):chunk
    while(buffer.length>=2){
      const fin=buffer[0]&0x80,op=buffer[0]&15,masked=buffer[1]&0x80
      let n=buffer[1]&127,at=2
      if(!masked)return fail(1002)
      if(n===126){if(buffer.length<4)return;n=buffer.readUInt16BE(2);at=4}
      else if(n===127)return fail(1009)
      if(n>most)return fail(1009)
      if(buffer.length<at+4+n)return
      const mask=buffer.subarray(at,at+4),body=Buffer.alloc(n)
      for(let i=0;i<n;i++)body[i]=buffer[at+4+i]^mask[i&3]
      buffer=buffer.subarray(at+4+n)
      conn.read+=at+4+n
      if(!fin||op===0)return fail(1003)
      if(op===2)conn.onMessage?.(new Uint8Array(body.buffer,body.byteOffset,body.length))
      else if(op===8)return conn.close(1000)
      else if(op===9){
        if(n<=125)socket.write(Buffer.concat([Buffer.from([0x8a,n]),body]))
      }else if(op!==10)return fail(1003)
    }
  })
  const end=()=>{if(open){open=false;conn.onClose?.()}}
  socket.on('close',end)
  socket.on('error',end)
  return conn
}
