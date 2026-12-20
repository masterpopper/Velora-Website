import {assert,now} from './security.mjs';
export async function complimentary(env,owner,input){
 const admins=(env.ADMIN_GITHUB_IDS||'').split(',').map(x=>x.trim()).filter(Boolean);
 assert(owner.admin_authenticated===true||admins.includes(String(owner.github_id)),403,'admin_required');
 assert(typeof input.reason==='string'&&input.reason.trim().length>=5&&input.reason.length<=500,400,'reason_required');
 assert(['grant','revoke'].includes(input.action),400,'invalid_action');
 const dev=await env.DB.prepare('SELECT * FROM v5_devices WHERE installation_id=?').bind(input.device_number).first();
 assert(dev,404,'device_not_found');
 assert(['live','test'].includes(env.PAYMENTS_MODE),503,'payment_mode_not_configured');
 const existing=await env.DB.prepare("SELECT source_ref FROM v5_grants WHERE device_id=? AND mode=? AND kind='complimentary' LIMIT 1").bind(dev.id,env.PAYMENTS_MODE).first();
 const ref=existing?.source_ref||'complimentary:'+env.PAYMENTS_MODE+':'+dev.id,id=crypto.randomUUID();
 const mutation=input.action==='grant'?env.DB.prepare(`INSERT INTO v5_grants(id,device_id,mode,kind,sku,source_ref,created_at)
 VALUES(?,?,?,'complimentary','plus',?,?) ON CONFLICT(source_ref) DO UPDATE SET revoked_at=NULL`)
 .bind(id,dev.id,env.PAYMENTS_MODE,ref,now()):env.DB.prepare("UPDATE v5_grants SET revoked_at=? WHERE source_ref=? AND kind='complimentary'").bind(now(),ref);
 await env.DB.batch([mutation,env.DB.prepare('UPDATE v5_devices SET account_id=COALESCE(account_id,?) WHERE id=?').bind('device:'+dev.id,dev.id),env.DB.prepare('INSERT INTO v5_audit VALUES(?,?,?,?,?,?)').bind(crypto.randomUUID(),owner.id,input.action+'_complimentary',dev.id,input.reason.trim(),now())]);
 return {updated:true};
}
