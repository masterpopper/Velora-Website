import {assert,hash,token,now,HttpError} from './security.mjs';
const validId=/^[0-9A-HJKMNP-TV-Z]{4}(?:-[0-9A-HJKMNP-TV-Z]{4}){3}$/;
async function codes(env,id,expiry,bearer){
 assert(/^[a-f0-9]{64}$/.test(bearer||''),401,'invalid_device');
 const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(bearer),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const bytes=new Uint8Array(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode('velora-pair-v2:'+id+':'+expiry)));
 const pair=Array.from(bytes.slice(0,16),x=>x.toString(16).padStart(2,'0')).join('');
 const manual=String(new DataView(bytes.buffer).getUint32(16)%100000000).padStart(8,'0');
 return {pair,manual};
}
export async function pairDevice(env,input,bearer='') {
 assert(input.package==='app.velora.tv' && validId.test(input.installation_id||''),400,'invalid_device_request');
 assert(/^[a-f0-9]{64}$/.test(bearer),401,'invalid_device');
 // Unique installation identity makes retries and simultaneous requests converge.
 const digest=await hash(bearer),candidate=crypto.randomUUID();
 await env.DB.prepare('INSERT OR IGNORE INTO v5_devices(id,installation_id,token_hash,created_at) VALUES(?,?,?,?)')
  .bind(candidate,input.installation_id,digest,now()).run();
 const dev=await env.DB.prepare('SELECT * FROM v5_devices WHERE installation_id=?').bind(input.installation_id).first();
 assert(dev && dev.token_hash===digest,401,'invalid_device');
 assert(!dev.revoked_at,401,'device_revoked');
 if(dev.account_id){
  const grants=await env.DB.prepare('SELECT id FROM v5_grants WHERE device_id=? AND mode=? AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at>?) LIMIT 1').bind(dev.id,env.PAYMENTS_MODE,now()).first();
  const previous=await env.DB.prepare('SELECT * FROM v5_pairings WHERE device_id=?').bind(dev.id).first();
  assert(grants || dev.canceled_at || previous?.expires_at<=now() || previous && !previous.consumed_at,409,'already_paired');
 }
 for(let attempt=0;attempt<8;attempt++){
  const current=await env.DB.prepare('SELECT * FROM v5_pairings WHERE device_id=?').bind(dev.id).first();
  if(current && current.expires_at>now() && !current.consumed_at){
   const c=await codes(env,dev.id+':'+dev.pair_generation,current.expires_at,bearer);
   assert(await hash(c.pair)===current.hash,503,'pairing_key_changed');
   await env.DB.prepare('UPDATE v5_devices SET canceled_at=NULL WHERE id=?').bind(dev.id).run();
   return {device_id:dev.id,pair_code:c.pair,manual_code:c.manual,expires_in:Math.max(0,current.expires_at-now()),
    verification_uri_complete:'https://veloratv.app/buy?pair='+c.pair,poll_interval:2};
  }
  const expiry=now()+600+attempt,c=await codes(env,dev.id+':'+dev.pair_generation,expiry,bearer);
  try{
   await env.DB.prepare(`INSERT INTO v5_pairings(device_id,hash,manual_hash,expires_at)
    SELECT id,?,?,? FROM v5_devices WHERE id=? AND revoked_at IS NULL
    ON CONFLICT(device_id) DO UPDATE SET hash=excluded.hash,manual_hash=excluded.manual_hash,
    expires_at=excluded.expires_at,consumed_at=NULL WHERE (v5_pairings.expires_at<=? OR v5_pairings.consumed_at IS NOT NULL)`)
    .bind(await hash(c.pair),await hash(c.manual),expiry,dev.id,now()).run();
  }catch(error){if(!String(error.message).includes('UNIQUE constraint failed: v5_pairings.'))throw error;}
 }
 throw new HttpError(503,'pairing_capacity_retry');
}
export async function deviceStatus(env,bearer){
 assert(/^[a-f0-9]{64}$/.test(bearer||''),401,'invalid_device');
 const dev=await env.DB.prepare('SELECT * FROM v5_devices WHERE token_hash=?').bind(await hash(bearer)).first();
 assert(dev,401,'invalid_device');assert(!dev.revoked_at,401,'device_revoked');
 const pair=await env.DB.prepare('SELECT * FROM v5_pairings WHERE device_id=?').bind(dev.id).first();
 return {device_id:dev.id,device_number:dev.installation_id,status:dev.canceled_at?'canceled':pair&&!pair.consumed_at?(pair.expires_at>now()?'waiting_for_connection':'expired'):dev.account_id?'connected_waiting_for_purchase':'expired',
  access_type:'none',access_expires_at:null,pair_expires_at:pair?.expires_at||null,poll_interval:2,refresh_after:now()+2};
}
export async function claimPair(env,accountId,code){
 assert(typeof code==='string' && (/^[a-f0-9]{32}$/.test(code)||/^\d{8}$/.test(code)),400,'invalid_pair_code');
 const column=code.length===8?'manual_hash':'hash',digest=await hash(code);
 const results=await env.DB.batch([
  env.DB.prepare(`UPDATE v5_devices SET account_id=? WHERE (account_id IS NULL OR account_id=?) AND revoked_at IS NULL AND id IN
   (SELECT device_id FROM v5_pairings WHERE ${column}=? AND expires_at>? AND consumed_at IS NULL) AND canceled_at IS NULL RETURNING id`)
   .bind(accountId,accountId,digest,now()),
  env.DB.prepare(`UPDATE v5_pairings SET consumed_at=? WHERE ${column}=? AND consumed_at IS NULL AND
   device_id IN(SELECT id FROM v5_devices WHERE account_id=?)`).bind(now(),digest,accountId)
 ]);
 assert(results[0].results.length===1,409,'pair_code_used_or_expired');
 return {paired:true,device_id:results[0].results[0].id};
}
