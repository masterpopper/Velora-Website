import {generateKeyPair,exportJWK} from 'jose';
import {assert,now,hash} from './security.mjs';
const enc=new TextEncoder(),dec=new TextDecoder();
const b64=b=>btoa(String.fromCharCode(...new Uint8Array(b)));
const bytes=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
export async function signingMaterial(env){
 if(env.ENTITLEMENT_PRIVATE_JWK||env.ENTITLEMENT_PUBLIC_JWK){
  let privateKey,publicKey;try{privateKey=JSON.parse(env.ENTITLEMENT_PRIVATE_JWK);publicKey=JSON.parse(env.ENTITLEMENT_PUBLIC_JWK);}catch{assert(false,503,'signing_not_configured');}
  assert(privateKey.kty==='EC'&&privateKey.crv==='P-256'&&privateKey.d&&publicKey.x===privateKey.x&&publicKey.y===privateKey.y&&env.ENTITLEMENT_KEY_ID,503,'signing_key_mismatch');
  return {privateKey,publicKey,kid:env.ENTITLEMENT_KEY_ID};
 }
 // Reuse the existing host-only webhook secret as input to a domain-separated
 // wrapping key. Private signing material is never stored in plaintext in D1.
 assert(env.STRIPE_WEBHOOK_SECRET?.startsWith('whsec_'),503,'webhook_not_configured');
 assert(env.STRIPE_ACCOUNT_ID&&['test','live'].includes(env.PAYMENTS_MODE),503,'payment_mode_not_configured');
 const identity=env.STRIPE_ACCOUNT_ID+':'+env.PAYMENTS_MODE;
 const material=await crypto.subtle.importKey('raw',enc.encode(env.STRIPE_WEBHOOK_SECRET),'HKDF',false,['deriveKey']);
 const wrap=await crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:enc.encode(identity),info:enc.encode('velora-v5-entitlement-wrap')},material,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
 let row=await env.DB.prepare('SELECT * FROM v5_signing_keys WHERE id=?').bind(identity).first();
 if(!row){
  const keys=await generateKeyPair('ES256',{extractable:true}),priv=await exportJWK(keys.privateKey),pub=await exportJWK(keys.publicKey),iv=crypto.getRandomValues(new Uint8Array(12)),kid='velora-'+(await hash(JSON.stringify(pub))).slice(0,20);
  const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode(identity)},wrap,enc.encode(JSON.stringify(priv)));
  await env.DB.prepare('INSERT OR IGNORE INTO v5_signing_keys VALUES(?,?,?,?,?,?)').bind(identity,kid,JSON.stringify(pub),b64(cipher),b64(iv),now()).run();
  row=await env.DB.prepare('SELECT * FROM v5_signing_keys WHERE id=?').bind(identity).first();
 }
 let privateKey;try{privateKey=JSON.parse(dec.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes(row.iv),additionalData:enc.encode(identity)},wrap,bytes(row.private_cipher))));}catch{assert(false,503,'signing_secret_changed_contact_support');}
 return {privateKey,publicKey:JSON.parse(row.public_jwk),kid:row.kid};
}
