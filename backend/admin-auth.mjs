import {assert,hash,token,now,cookie,json,rate,sameOrigin,body} from './security.mjs';
function configured(env){assert(typeof env.ADMIN_PASSWORD==='string'&&env.ADMIN_PASSWORD.length>=24&&env.ADMIN_PASSWORD.length<=256,503,'admin_password_not_configured');}
async function version(env){return hash('velora-admin-password-v1:'+env.ADMIN_PASSWORD);}
function equal(a,b){let difference=0;for(let i=0;i<64;i++)difference|=a.charCodeAt(i)^b.charCodeAt(i);return difference===0;}
const sessionCookie=(value,ttl)=>`__Host-velora_admin=${value}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${ttl}`;
export async function adminLogin(request,env,ip){
 sameOrigin(request,env);configured(env);await rate(env,'admin-password-ip:'+ip,5,900);await rate(env,'admin-password-global',30,900);
 const input=await body(request,4096);assert(typeof input.password==='string'&&input.password.length<=256,401,'invalid_admin_password');
 const expected=await version(env),actual=await hash('velora-admin-password-v1:'+input.password);assert(equal(expected,actual),401,'invalid_admin_password');
 const raw=token();await env.DB.prepare('INSERT INTO v5_admin_sessions VALUES(?,?,?)').bind(await hash(env.PAYMENTS_MODE+':'+raw),expected,now()+7200).run();
 return json({authenticated:true,expires_in:7200},200,{'Set-Cookie':sessionCookie(raw,7200)});
}
export async function requireAdmin(request,env){
 configured(env);const raw=cookie(request,'__Host-velora_admin');assert(/^[a-f0-9]{64}$/.test(raw),401,'admin_sign_in_required');
 const session=await env.DB.prepare('SELECT * FROM v5_admin_sessions WHERE hash=? AND expires_at>?').bind(await hash(env.PAYMENTS_MODE+':'+raw),now()).first();
 assert(session&&equal(session.password_version,await version(env)),401,'admin_sign_in_required');
 return {id:'owner-password',admin_authenticated:true};
}
export async function adminLogout(request,env){sameOrigin(request,env);await requireAdmin(request,env);await env.DB.prepare('DELETE FROM v5_admin_sessions WHERE hash=?').bind(await hash(env.PAYMENTS_MODE+':'+cookie(request,'__Host-velora_admin'))).run();return json({logged_out:true},200,{'Set-Cookie':sessionCookie('',0)});}
export const loginPage=`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Velora admin sign-in</title><style>body{background:#101114;color:#f6f3ef;font:16px/1.6 system-ui;display:grid;place-items:center;min-height:95vh;margin:0}main{width:min(380px,85vw);padding:30px;border:1px solid #62513d;border-radius:16px;background:#1c1b1d}h1{font-size:28px}label,input,button{display:block;width:100%;box-sizing:border-box}input{margin:10px 0 20px;padding:14px;font:inherit;background:#101114;color:white;border:1px solid #62513d;border-radius:8px}button{padding:14px;background:#e5c18d;border:0;border-radius:8px;font:inherit;font-weight:650}p{color:#b8b0aa;font-size:14px}</style></head><body><main><h1>Velora administration</h1><p>Owner access only.</p><form><label for="password">Admin password</label><input id="password" type="password" autocomplete="current-password" required maxlength="256"><button>Sign in</button></form><p id="status" role="status"></p></main><script>document.querySelector('form').onsubmit=async e=>{e.preventDefault();const button=document.querySelector('button');button.disabled=true;try{const r=await fetch('/api/admin/login',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({password:document.querySelector('input').value})});document.querySelector('input').value='';const d=await r.json();if(!r.ok)throw Error(r.status===429?'Too many attempts. Try again later.':d.error==='admin_password_not_configured'?'Admin login has not been configured.':'Unable to sign in. Check your password.');location.replace('/admin');}catch(x){document.querySelector('#status').textContent=x.message;button.disabled=false;}};</script></body></html>`;
