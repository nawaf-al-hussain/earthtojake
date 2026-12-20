// A browser test's own goto and close, and the failed requests they cause.
// When the test leaves a page, for another address or by closing it, the
// browser aborts what that page still had in flight (net::ERR_ABORTED):
// the game's board and player count are often on their way then. That is
// the test's doing, not the page's, so those aborts pass. Every other
// failed request is reported: one that fails another way, one aborted
// while the test is still on its page (by the page itself, or by a reload
// of its own), and one the next page made once it had replaced the old.
export function leaving(page,fail){
  // How many times the test has left the page, and whether it is on its
  // way to a new address the old page is still standing in for.
  let left=0,going=false
  const made=new WeakMap()
  // Each request is stamped with how many times the test had left when it
  // was made. Made while the test is on its way, it is the old page's.
  page.on('request',request=>made.set(request,going?left-1:left))
  page.on('framenavigated',frame=>{if(frame===page.mainFrame())going=false})
  page.on('requestfailed',request=>{
    const error=request.failure()?.errorText
    if(error==='net::ERR_ABORTED'&&made.get(request)<left)return
    fail(new URL(request.url()).pathname+' '+error)
  })
  return {
    async goto(url,options){
      left++
      going=true
      try{return await page.goto(url,options)}finally{going=false}
    },
    close(){
      left++
      return page.close()
    }
  }
}
