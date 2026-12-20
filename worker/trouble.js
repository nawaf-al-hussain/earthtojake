// A request the database could not answer gets 503, and the page asks again
// later. Why it could not (overloaded, restarted, a table missing) goes in
// the Worker's log: the database's own words, which name no player, address
// or value sent.
export function trouble(where,error){
  console.error('database',where,String(error?.message??error).slice(0,160))
}
