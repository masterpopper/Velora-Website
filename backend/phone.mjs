import {assert,hash,now,token,cookie,sessionCookie} from './security.mjs';
import {claimPair} from './pairing.mjs';
export async function phoneSession(request,env){
 const raw=cookie(request,'__Host-velora_phone');if(!/^[a-f0-9]{64}$/.test(raw))return null;
 return env.DB.prepare('SELECT d.id,d.account_id FROM v5_phone_sessions s JOIN v5_devices d ON d.id=s.device_id WHERE s.hash=? AND s.expires_at>? AND d.revoked_at IS NULL').bind(await hash(env.PAYMENTS_MODE+':'+raw),now()).first();
}
export async function authorizePhone(request,env,code){
 assert(typeof code==='string'&&(/^[a-f0-9]{32}$/.test(code)||/^\d{8}$/.test(code)),400,'invalid_pair_code');
 const column=code.length===8?'manual_hash':'hash';
 const pairing=await env.DB.prepare(`SELECT p.*,d.account_id,d.canceled_at,d.revoked_at FROM v5_pairings p JOIN v5_devices d ON d.id=p.device_id WHERE p.${column}=? AND p.expires_at>?`).bind(await hash(code),now()).first();
 assert(pairing&&!pairing.canceled_at&&!pairing.revoked_at,409,'pair_code_used_or_expired');
 if(pairing.consumed_at)assert((await phoneSession(request,env))?.id===pairing.device_id,409,'pair_code_used_or_expired');
 const owner={id:pairing.account_id||'device:'+pairing.device_id};
 if(!pairing.consumed_at)await claimPair(env,owner.id,code);
 const raw=token(),lifetime=365*86400;
 await env.DB.prepare('INSERT INTO v5_phone_sessions(hash,device_id,expires_at) VALUES(?,?,?)').bind(await hash(env.PAYMENTS_MODE+':'+raw),pairing.device_id,now()+lifetime).run();
 return {owner,deviceId:pairing.device_id,cookie:sessionCookie('__Host-velora_phone',raw,lifetime)};
}
