// A stand-in for a Cloudflare D1 binding on Node's SQLite, for the unit
// tests and for trying the leaderboard on a local preview.
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'

export function database(file=':memory:',schemas=['play','race','attempts','history','community']){
  const sql=new DatabaseSync(file)
  for(const schema of schemas)sql.exec(readFileSync(new URL('../worker/'+schema+'.sql',import.meta.url),'utf8'))
  const run=(query,args)=>({success:true,meta:{changes:Number(sql.prepare(query).run(...args).changes)}})
  const db={
    // As D1 does, bind gives a new statement: one prepared statement may be
    // bound to different values within a batch.
    prepare(query,args=[]){
      const statement={
        bind(...values){return db.prepare(query,values)},
        async run(){return run(query,args)},
        async all(){return {success:true,results:sql.prepare(query).all(...args)}},
        async first(){return sql.prepare(query).get(...args)??null},
        // For batch: the statement and its values.
        get sent(){return [query,args]}
      }
      return statement
    },
    // As D1 runs a batch: in order, in one transaction, all or nothing.
    async batch(statements){
      sql.exec('BEGIN')
      try{
        const results=statements.map(s=>run(...s.sent))
        sql.exec('COMMIT')
        return results
      }catch(error){
        sql.exec('ROLLBACK')
        throw error
      }
    }
  }
  return {db,sql}
}
