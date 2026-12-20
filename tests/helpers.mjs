import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
export function database(){
  const db=new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../migrations/0000_auth.sql',import.meta.url),'utf8'));

  function prepare(sql){
    const statement={
      args:[],bind(...args){this.args=args;return this;},
      async first(){return db.prepare(sql).get(...this.args)||null;},
      async all(){return {results:db.prepare(sql).all(...this.args)};},
      async run(){const r=db.prepare(sql).run(...this.args);return {meta:{changes:Number(r.changes)}};},
      execute(){const s=db.prepare(sql);if(s.columns().length)return {results:s.all(...this.args)};const r=s.run(...this.args);return {results:[],meta:{changes:Number(r.changes)}};}
    };return statement;
  }
  return {raw:db,prepare,async batch(statements){db.exec('BEGIN');try{const result=statements.map(s=>s.execute());db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}},withSession(){return this;}};
}
