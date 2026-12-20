import {signingMaterial} from './signing.mjs';
import {SignJWT,importJWK} from 'jose';
import {assert,hash,now} from './security.mjs';
export async function authenticatedDevice(env,bearer){
 assert(/^[a-f0-9]{64}$/.test(bearer||''),401,'invalid_device');
 const dev=await env.DB.prepare('SELECT * FROM v5_devices WHERE token_hash=?').bind(await hash(bearer)).first();
 assert(dev,401,'invalid_device');assert(!dev.revoked_at,401,'device_revoked');return dev;
}
export async function deviceGrants(env,dev){
 assert(['live','test'].includes(env.PAYMENTS_MODE),503,'payment_mode_not_configured');
 const rows=(await env.DB.prepare('SELECT * FROM v5_grants WHERE device_id=? AND mode=? AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at>?)')
  .bind(dev.id,env.PAYMENTS_MODE,now()).all()).results;
 // Existing authenticated lifetime records remain independent of subscriptions.
 if(dev.account_id&&env.PAYMENTS_MODE==='live'){
  const tables=(await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table'").all()).results.map(x=>x.name);
  if(tables.includes('legacy_grants')){const old=(await env.DB.prepare('SELECT sku FROM legacy_grants WHERE account_id=? AND revoked_at IS NULL').bind(dev.account_id).all()).results;rows.push(...old.map(x=>({...x,kind:'lifetime',expires_at:null})));}
  if(tables.includes('orders')){const columns=(await env.DB.prepare('PRAGMA table_info(orders)').all()).results;
   if(columns.some(x=>x.name==='account_id')){const old=(await env.DB.prepare("SELECT sku FROM orders WHERE account_id=? AND mode='live' AND state='active'").bind(dev.account_id).all()).results;rows.push(...old.map(x=>({...x,kind:'lifetime',expires_at:null})));}
  }
 }
 const grants={plus:rows.some(x=>x.sku==='plus'),theme_pack:rows.some(x=>x.sku==='theme_pack')};
 const coverage=sku=>{const matching=rows.filter(x=>x.sku===sku);return !matching.length||matching.some(x=>x.expires_at===null)?null:Math.max(...matching.map(x=>x.expires_at));};
 const expiring=['plus','theme_pack'].filter(sku=>grants[sku]).map(coverage).filter(x=>x!==null);
 return {grants,rows,expires:expiring.length?Math.min(...expiring):null,plus_expires_at:coverage('plus')};
}
export async function publicKeys(env){
 const {publicKey,kid}=await signingMaterial(env);
 return {keys:[{kty:'EC',crv:'P-256',x:publicKey.x,y:publicKey.y,kid,alg:'ES256',use:'sig'}]};
}
export async function signedEntitlements(env,dev){

 assert(env.SITE_ORIGIN==='https://veloratv.app',503,'invalid_issuer');
 const {grants,expires,rows}=await deviceGrants(env,dev);
 // A persisted support grant establishes a device-scoped subject without a phone account.
 // Keep false proofs available after revocation so the app can clear cached access.
 const supportHistory=await env.DB.prepare("SELECT id FROM v5_grants WHERE device_id=? AND mode=? AND kind='complimentary' LIMIT 1").bind(dev.id,env.PAYMENTS_MODE).first();
 assert(dev.account_id || supportHistory,409,'pairing_pending');
 const {privateKey,publicKey,kid}=await signingMaterial(env);
 assert(privateKey.kty==='EC'&&privateKey.crv==='P-256'&&privateKey.d&&privateKey.x===publicKey.x&&privateKey.y===publicKey.y,503,'signing_key_mismatch');
 const issued=now(),end=Math.min(issued+3600,expires??issued+3600);
 const jwt=await new SignJWT({schema:1,mode:env.PAYMENTS_MODE,package:'app.velora.tv',device_id:dev.id,entitlements:grants})
  .setProtectedHeader({alg:'ES256',kid,typ:'JWT'}).setSubject(dev.account_id||'device:'+dev.id)
  .setIssuer('https://veloratv.app').setAudience(env.PAYMENTS_MODE==='live'?'app.velora.tv':'app.velora.tv.test')
  .setIssuedAt(issued).setExpirationTime(end).setJti(crypto.randomUUID()).sign(await importJWK(privateKey,'ES256'));
 return {token:jwt,expires_in:end-issued,access_expires_at:expires,refresh_after:issued+Math.max(1,Math.floor((end-issued)*0.8)),entitlements:grants,mode:env.PAYMENTS_MODE};
}
