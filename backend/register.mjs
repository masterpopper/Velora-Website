import {assert,hash,now} from './security.mjs';
export async function registerDevice(env,input,bearer){
 assert(input?.package==='app.velora.tv'&&/^[0-9A-HJKMNP-TV-Z]{4}(?:-[0-9A-HJKMNP-TV-Z]{4}){3}$/.test(input.installation_id||''),400,'invalid_device_request');
 assert(/^[a-f0-9]{64}$/.test(bearer||''),401,'invalid_device');
 const digest=await hash(bearer);
 await env.DB.prepare('INSERT OR IGNORE INTO v5_devices(id,installation_id,token_hash,created_at) VALUES(?,?,?,?)').bind(crypto.randomUUID(),input.installation_id,digest,now()).run();
 const device=await env.DB.prepare('SELECT id,installation_id,token_hash,revoked_at FROM v5_devices WHERE installation_id=?').bind(input.installation_id).first();
 assert(device&&device.token_hash===digest,401,'invalid_device');assert(!device.revoked_at,401,'device_revoked');
 return {device_id:device.id,device_number:device.installation_id};
}
