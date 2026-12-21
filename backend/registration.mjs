import {assert,hash,now,token} from './security.mjs';
const numberPattern=/^[0-9A-HJKMNP-TV-Z]{4}(?:-[0-9A-HJKMNP-TV-Z]{4}){3}$/;
const hex64=/^[a-f0-9]{64}$/;
function deviceNumber(){const alphabet='0123456789ABCDEFGHJKMNPQRSTVWXYZ';const bytes=crypto.getRandomValues(new Uint8Array(16));return Array.from(bytes,b=>alphabet[b&31]).join('').match(/.{4}/g).join('-');}
async function recoveryCodes(bearer,id,expiry){
 const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(bearer),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const bytes=new Uint8Array(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode('velora-recovery-v1:'+id+':'+expiry)));
 return {recovery_code:Array.from(bytes.slice(0,16),b=>b.toString(16).padStart(2,'0')).join(''),manual_code:String(new DataView(bytes.buffer).getUint32(16)%100000000).padStart(8,'0')};
}
const registered=dev=>({device_id:dev.id,device_number:dev.installation_id,status:'registered'});
export async function registerDevice(env,input,bearer){
 assert(input&&input.package==='app.velora.tv'&&hex64.test(bearer),400,'invalid_registration_request');
 assert(input.device_hint==null||typeof input.device_hint==='string'&&hex64.test(input.device_hint),400,'invalid_device_hint');
 const digest=await hash(bearer),hint=input.device_hint?await hash('velora-device-hint-v1:'+input.device_hint):null;
 let dev=await env.DB.prepare('SELECT * FROM v5_devices WHERE token_hash=?').bind(digest).first();
 if(input.installation_id!==undefined){
  assert(numberPattern.test(input.installation_id),400,'invalid_device_request');
  assert(dev&&dev.installation_id===input.installation_id,401,'invalid_device');
 }
 if(dev){
  assert(!dev.revoked_at,401,'device_revoked');
  if(hint){
   await env.DB.prepare('INSERT OR IGNORE INTO v5_device_hints(hint_hash,device_id) VALUES(?,?)').bind(hint,dev.id).run();
   const saved=await env.DB.prepare('SELECT * FROM v5_device_hints WHERE hint_hash=?').bind(hint).first();
   assert(saved?.device_id===dev.id,409,'device_hint_conflict');
  }
  return registered(dev);
 }
 // Both conditional inserts run in one D1 transaction. A racing request for
 // the same hint cannot allocate a second device or acquire its credential.
 for(let tries=0;tries<8;tries++){
  const candidate=crypto.randomUUID();
  await env.DB.batch([
   env.DB.prepare('INSERT OR IGNORE INTO v5_devices(id,installation_id,token_hash,created_at) SELECT ?,?,?,? WHERE ? IS NULL OR NOT EXISTS(SELECT 1 FROM v5_device_hints WHERE hint_hash=?)').bind(candidate,deviceNumber(),digest,now(),hint,hint),
   env.DB.prepare('INSERT OR IGNORE INTO v5_device_hints(hint_hash,device_id) SELECT ?,id FROM v5_devices WHERE token_hash=? AND ? IS NOT NULL').bind(hint,digest,hint)
  ]);
  dev=await env.DB.prepare('SELECT * FROM v5_devices WHERE token_hash=?').bind(digest).first();
  if(dev)return registered(dev);
  if(hint){dev=await env.DB.prepare('SELECT d.* FROM v5_device_hints h JOIN v5_devices d ON d.id=h.device_id WHERE h.hint_hash=?').bind(hint).first();if(dev)break;}
 }
 assert(dev,503,'registration_retry');assert(!dev.revoked_at,401,'device_revoked');
 const existing=await env.DB.prepare('SELECT * FROM v5_device_recoveries WHERE requester_hash=?').bind(digest).first();
 if(!existing||existing.expires_at<=now()){
  const id=crypto.randomUUID(),expiry=now()+600,codes=await recoveryCodes(bearer,id,expiry);
  await env.DB.prepare(`INSERT INTO v5_device_recoveries(id,device_id,requester_hash,previous_hash,code_hash,manual_hash,expires_at)
   VALUES(?,?,?,?,?,?,?) ON CONFLICT(requester_hash) DO UPDATE SET id=excluded.id,device_id=excluded.device_id,previous_hash=excluded.previous_hash,code_hash=excluded.code_hash,manual_hash=excluded.manual_hash,expires_at=excluded.expires_at,approved_at=NULL,approval_token=NULL WHERE v5_device_recoveries.expires_at<=?`).bind(id,dev.id,digest,dev.token_hash,await hash(codes.recovery_code),await hash(codes.manual_code),expiry,now()).run();
 }
 const recovery=await env.DB.prepare('SELECT * FROM v5_device_recoveries WHERE requester_hash=?').bind(digest).first();
 assert(recovery&&recovery.device_id===dev.id&&recovery.previous_hash===dev.token_hash&&!recovery.approved_at,409,'recovery_superseded');
 const codes=await recoveryCodes(bearer,recovery.id,recovery.expires_at);
 return {status:'recovery_required',device_number:dev.installation_id,...codes,expires_in:Math.max(0,recovery.expires_at-now())};
}
async function recoveryRecord(env,code){
 assert(typeof code==='string'&&(/^[a-f0-9]{32}$/.test(code)||/^\d{8}$/.test(code)),400,'invalid_recovery_code');
 const column=code.length===8?'manual_hash':'code_hash';
 const r=await env.DB.prepare(`SELECT r.*,d.installation_id,d.token_hash,d.revoked_at FROM v5_device_recoveries r JOIN v5_devices d ON d.id=r.device_id WHERE r.${column}=? AND r.expires_at>? AND r.approved_at IS NULL`).bind(await hash(code),now()).first();
 assert(r&&!r.revoked_at&&r.previous_hash===r.token_hash,409,'recovery_used_or_expired');return r;
}
export async function recoveryContext(env,code,actor){const r=await recoveryRecord(env,code);assert(actor?.admin_authenticated===true||actor?.id===r.device_id,403,'original_phone_required');return {device_number:r.installation_id,expires_at:r.expires_at};}
export async function approveRecovery(env,input,actor){
 const r=await recoveryRecord(env,input.recovery_code);assert(actor?.admin_authenticated===true||actor?.id===r.device_id,403,'original_phone_required');
 if(actor?.admin_authenticated)assert(input.device_number===r.installation_id,409,'recovery_device_mismatch');
 assert(typeof input.reason==='string'&&input.reason.trim().length>=5&&input.reason.length<=500,400,'reason_required');
 const stamp=now(),nonce=token(),gate=' EXISTS(SELECT 1 FROM v5_device_recoveries WHERE id=? AND approval_token=?)';
 const results=await env.DB.batch([
  env.DB.prepare('UPDATE v5_device_recoveries SET approved_at=?,approval_token=? WHERE id=? AND approved_at IS NULL AND expires_at>? AND EXISTS(SELECT 1 FROM v5_devices WHERE id=? AND token_hash=? AND revoked_at IS NULL) RETURNING id').bind(stamp,nonce,r.id,stamp,r.device_id,r.previous_hash),
  env.DB.prepare('UPDATE v5_devices SET token_hash=?,canceled_at=NULL,pair_generation=pair_generation+1 WHERE id=? AND token_hash=? AND'+gate).bind(r.requester_hash,r.device_id,r.previous_hash,r.id,nonce),
  env.DB.prepare('UPDATE v5_pairings SET expires_at=0,consumed_at=? WHERE device_id=? AND'+gate).bind(stamp,r.device_id,r.id,nonce),
  env.DB.prepare('INSERT INTO v5_audit SELECT ?,?,?,?,?,? WHERE'+gate).bind(crypto.randomUUID(),actor.admin_authenticated?'owner-password':'original-phone','approve_reinstall',r.device_id,input.reason.trim(),stamp,r.id,nonce)
 ]);
 assert(results[0].results.length===1,409,'recovery_used_or_expired');return {status:'registered',device_number:r.installation_id};
}
