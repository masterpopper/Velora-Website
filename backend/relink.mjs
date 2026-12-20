import {assert,hash,now} from './security.mjs';
import {claimPair} from './pairing.mjs';
export async function requestRelink(env,owner,input){
 assert(typeof input.reason==='string'&&input.reason.trim().length>=5&&input.reason.length<=500,400,'reason_required');
 const source=await env.DB.prepare('SELECT * FROM v5_devices WHERE installation_id=? AND account_id=? AND revoked_at IS NULL').bind(input.device_number,owner.id).first();assert(source,403,'ownership_required');
 const code=input.pair_code;assert(typeof code==='string'&&(/^[a-f0-9]{32}$/.test(code)||/^\d{8}$/.test(code)),400,'invalid_pair_code');
 const column=code.length===8?'manual_hash':'hash';const pairing=await env.DB.prepare(`SELECT * FROM v5_pairings WHERE ${column}=? AND expires_at>? AND consumed_at IS NULL`).bind(await hash(code),now()).first();assert(pairing&&pairing.device_id!==source.id,409,'replacement_pair_required');
 await claimPair(env,owner.id,code);
 await env.DB.prepare('DELETE FROM v5_relinks WHERE old_device_id=? AND approved_at IS NULL AND expires_at<=?').bind(source.id,now()).run();
 const id=crypto.randomUUID();await env.DB.prepare('INSERT INTO v5_relinks(id,account_id,old_device_id,new_device_id,expires_at,reason) VALUES(?,?,?,?,?,?)').bind(id,owner.id,source.id,pairing.device_id,now()+600,input.reason.trim()).run();return {request_id:id,expires_in:600};
}
export async function approveRelink(env,admin,input){
 assert(admin.admin_authenticated===true||(env.ADMIN_GITHUB_IDS||'').split(',').map(x=>x.trim()).includes(String(admin.github_id)),403,'admin_required');
 const r=await env.DB.prepare('SELECT * FROM v5_relinks WHERE id=? AND expires_at>? AND approved_at IS NULL').bind(input.request_id,now()).first();assert(r,409,'request_used_or_expired');
 const devices=(await env.DB.prepare('SELECT * FROM v5_devices WHERE id IN (?,?) AND account_id=? AND revoked_at IS NULL').bind(r.old_device_id,r.new_device_id,r.account_id).all()).results;assert(devices.length===2,409,'ownership_changed');
 assert(!await env.DB.prepare('SELECT id FROM v5_grants WHERE device_id=? AND revoked_at IS NULL LIMIT 1').bind(r.new_device_id).first(),409,'replacement_has_access');
 const stamp=now(),nonce=crypto.randomUUID();
 const gate=' EXISTS(SELECT 1 FROM v5_relinks WHERE id=? AND approval_token=?)';
 const result=await env.DB.batch([
 env.DB.prepare('UPDATE v5_relinks SET approved_at=?,approval_token=? WHERE id=? AND approved_at IS NULL AND expires_at>? RETURNING id').bind(stamp,nonce,r.id,stamp),
 env.DB.prepare('UPDATE v5_grants SET device_id=? WHERE device_id=? AND'+gate).bind(r.new_device_id,r.old_device_id,r.id,nonce),
 env.DB.prepare('UPDATE v5_checkout_attempts SET access_device_id=? WHERE COALESCE(access_device_id,device_id)=? AND'+gate).bind(r.new_device_id,r.old_device_id,r.id,nonce),
 env.DB.prepare('UPDATE v5_devices SET revoked_at=? WHERE id=? AND'+gate).bind(stamp,r.old_device_id,r.id,nonce),
 env.DB.prepare('INSERT INTO v5_audit SELECT ?,?,?,?,?,? WHERE'+gate).bind(crypto.randomUUID(),admin.id,'approve_relink',r.old_device_id,r.reason+' -> '+r.new_device_id,stamp,r.id,nonce)
 ]);assert(result[0].results.length===1,409,'request_used_or_expired');return {moved:true,device_id:r.new_device_id};
}
