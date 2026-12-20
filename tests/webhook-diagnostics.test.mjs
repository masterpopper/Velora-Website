import test from 'node:test';import assert from 'node:assert/strict';import {webhookStage,webhookDiagnostic,logWebhookFailure} from '../backend/webhook-diagnostics.mjs';import worker from '../backend/worker.mjs';
test('diagnostic logs only allowlisted labels, never raw error or buyer data',async()=>{
 const error=new TypeError('sk_live_PRIVATE pi_private buyer@example.com stack detail');
 await assert.rejects(webhookStage('invoice_payments',async()=>{throw error;}));
 assert.deepEqual(webhookDiagnostic(error),{stage:'invoice_payments',error:'type_error',type:'TypeError'});
 const lines=[],previous=console.error;console.error=x=>lines.push(x);try{logWebhookFailure(error);}finally{console.error=previous;}
 assert.equal(lines.length,1);assert.deepEqual(Object.keys(JSON.parse(lines[0])),['stage','error','type']);assert.doesNotMatch(lines[0],/PRIVATE|pi_private|buyer|stack detail/);
});
test('unknown stage and exception type are not emitted verbatim',async()=>{
 const error={type:'buyer@example.com',message:'raw private context'};try{await webhookStage('cus_private',()=>{throw error;});}catch{}
 assert.deepEqual(webhookDiagnostic(error),{stage:'request',error:'internal_error',type:'OtherError'});
});
test('D1 failure is classified while the public webhook response stays generic',async()=>{
 const lines=[],previous=console.error;console.error=x=>lines.push(x);
 try{
  const env={SITE_ORIGIN:'https://veloratv.app',DB:{prepare(){throw Error('D1_ERROR no such table private_customer_name');}}};
  const response=await worker.fetch(new Request(env.SITE_ORIGIN+'/api/stripe/webhook',{method:'POST',body:'not logged'}),env);
  assert.equal(response.status,503);assert.deepEqual(await response.json(),{error:'service_unavailable'});
  assert.deepEqual(JSON.parse(lines[0]),{stage:'schema',error:'database_error',type:'OtherError'});
 }finally{console.error=previous;}
});
test('the innermost known failing stage survives outer wrappers',async()=>{
 const error=Object.assign(new Error('restricted raw content'),{type:'StripePermissionError'});
 try{await webhookStage('event_validation',()=>webhookStage('refunds',()=>{throw error;}));}catch{}
 assert.deepEqual(webhookDiagnostic(error),{stage:'refunds',error:'stripe_permission_error',type:'StripePermissionError'});
});
