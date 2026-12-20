import {assert} from './security.mjs';
import {purchaseStatus,processEvent} from './legacy-payments.mjs';
export function legacyEnvironment(env,order){
 const field=order.sku==='plus'?'PLUS':'THEME';
 return {...env,[field+'_PRICE_ID']:order.price_id,[field+'_PRODUCT_ID']:order.product_id};
}
export async function legacyReceipt(env,sessionId){
 assert(/^cs_(test|live)_[A-Za-z0-9_]+$/.test(sessionId||''),400,'invalid_checkout_session');
 const exists=await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='orders'").first();
 if(!exists)return {status:'pending'};
 const order=await env.DB.prepare('SELECT * FROM orders WHERE session_id=?').bind(sessionId).first();
 if(!order||order.mode!==env.PAYMENTS_MODE)return {status:'pending'};
 return purchaseStatus(legacyEnvironment(env,order),sessionId);
}
export async function legacyEvent(env,stripe,event){
 const exists=await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='orders'").first();if(!exists)return {ignored:true};
 const object=event.data.object;let orderId=object.metadata?.order_id;
 if(!orderId){let pi=object.object==='payment_intent'?object.id:typeof object.payment_intent==='string'?object.payment_intent:object.payment_intent?.id;
  if(!pi&&object.charge)pi=(await stripe.charges.retrieve(typeof object.charge==='string'?object.charge:object.charge.id)).payment_intent;
  if(pi){const intent=await stripe.paymentIntents.retrieve(typeof pi==='string'?pi:pi.id);orderId=intent.metadata?.order_id;}
 }
 if(!orderId)return {ignored:true};
 const order=await env.DB.prepare('SELECT * FROM orders WHERE id=?').bind(orderId).first();if(!order)return {ignored:true};
 return processEvent(legacyEnvironment(env,order),stripe,event);
}
