import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import worker from '../backend/worker.mjs';import {database} from './helpers.mjs';
test('restore serves customer recovery UI and manage preserves QR codes without credentials in redirects',async()=>{
 const env={DB:database(),SITE_ORIGIN:'https://veloratv.app',PAYMENTS_MODE:'live',ASSETS:{async fetch(request){const path=new URL(request.url).pathname;assert.ok(['/restore','/restore/'].includes(path));return new Response(readFileSync(new URL('../dist/restore/index.html',import.meta.url)),{headers:{'Content-Type':'text/html'}});}}};
 for(const path of ['/restore','/restore/']){const r=await worker.fetch(new Request(env.SITE_ORIGIN+path),env);assert.equal(r.status,200);const html=await r.text();assert.match(html,/originally connected/);assert.match(html,/Approve this TV reinstall/);assert.match(html,/restore\/restore.js/);}
 for(const path of ['/manage','/manage/']){const r=await worker.fetch(new Request(env.SITE_ORIGIN+path+'?pair='+'a'.repeat(32)),env);assert.equal(r.status,302);assert.equal(r.headers.get('location'),'/buy?manage=1&pair='+'a'.repeat(32));assert.equal(r.headers.get('cache-control'),'no-store');}
});
