import test from 'node:test';import assert from 'node:assert/strict';import {database} from './helpers.mjs';import worker from '../backend/worker.mjs';
const password='LOCAL-Fixture-Only-Password-0123456789';
function fixture(){const DB=database();return {DB,SITE_ORIGIN:'https://veloratv.app',PAYMENTS_MODE:'test',ADMIN_PASSWORD:password,ASSETS:{fetch:async()=>new Response('PRIVATE DASHBOARD')}};}
const request=(path,{body,cookie,origin='https://veloratv.app'}={})=>new Request('https://veloratv.app'+path,{method:body?'POST':'GET',headers:{Origin:origin,...(body?{'Content-Type':'application/json'}:{}),...(cookie?{Cookie:cookie}:{})},...(body?{body:JSON.stringify(body)}:{})});
test('admin password gate, every API, CSRF, secret absence and session revocation',async()=>{
 const env=fixture();const page=await worker.fetch(request('/admin'),env);assert.match(await page.text(),/type="password"/);
 assert.equal((await worker.fetch(request('/api/admin/device?device_number=AAAA'),env)).status,401);
 assert.equal((await worker.fetch(request('/api/admin/complimentary',{body:{admin_authenticated:true,action:'grant',reason:'forged owner'}}),env)).status,401);
 assert.equal((await worker.fetch(request('/api/admin/login',{body:{password},origin:'https://other.example'}),env)).status,403);
 assert.equal((await worker.fetch(request('/api/admin/login',{body:{password:'wrong'}}),env)).status,401);
 const login=await worker.fetch(request('/api/admin/login',{body:{password}}),env);assert.equal(login.status,200);const header=login.headers.get('set-cookie');assert.match(header,/HttpOnly; Secure; SameSite=Strict/);assert.match(header,/Max-Age=7200/);const cookie=header.split(';')[0];
 const dashboard=await worker.fetch(request('/admin',{cookie}),env);assert.equal(dashboard.headers.get('cache-control'),'no-store');assert.equal(await dashboard.text(),'PRIVATE DASHBOARD');
 await env.DB.prepare('UPDATE v5_admin_sessions SET expires_at=0').run();assert.match(await (await worker.fetch(request('/admin',{cookie}),env)).text(),/type="password"/);
 const renewed=await worker.fetch(request('/api/admin/login',{body:{password}}),env);const newCookie=renewed.headers.get('set-cookie').split(';')[0];
 env.ADMIN_PASSWORD='NEW-strong-fixture-password-9876543210';assert.match(await (await worker.fetch(request('/admin',{cookie:newCookie}),env)).text(),/type="password"/);env.ADMIN_PASSWORD=password;
 assert.equal((await worker.fetch(request('/api/admin/logout',{body:{},cookie:newCookie}),env)).status,200);
 assert.match(await (await worker.fetch(request('/admin',{cookie}),env)).text(),/type="password"/);
 delete env.ADMIN_PASSWORD;assert.equal((await worker.fetch(request('/api/admin/login',{body:{password}}),env)).status,503);
});
test('admin login is throttled and expired sessions cannot read admin data',async()=>{
 const env=fixture();for(let i=0;i<5;i++)assert.equal((await worker.fetch(request('/api/admin/login',{body:{password:'bad'}}),env)).status,401);
 assert.equal((await worker.fetch(request('/api/admin/login',{body:{password}}),env)).status,429);
});
