// Fixed-label internal diagnostics. Never emit exception messages, identifiers,
// request data, Stripe objects, credentials or stacks.
const stages=new Set(['request','schema','stripe_client','raw_body','signature','event_validation','duplicate_receipt','stripe_account','event_lookup','attempt_lookup','legacy_fulfillment','acquire_lock','session','subscription','invoices','invoice_lines','invoice_payments','payment_intent','charges','refunds','disputes','fulfillment','release_lock']);
const tagged=new WeakMap();
export async function webhookStage(stage,operation){
 try{return await operation();}catch(error){if(error&&typeof error==='object'&&!tagged.has(error))tagged.set(error,stages.has(stage)?stage:'request');throw error;}
}
const types=new Set(['HttpError','TypeError','ReferenceError','RangeError','SyntaxError','StripeAuthenticationError','StripePermissionError','StripeInvalidRequestError','StripeRateLimitError','StripeConnectionError','StripeAPIError','StripeSignatureVerificationError']);
export function webhookDiagnostic(error){
 const type=types.has(error?.type)?error.type:types.has(error?.constructor?.name)?error.constructor.name:'OtherError';
 let category='internal_error';
 if(type==='HttpError')category=error.status>=500?'service_check_failed':'request_rejected';
 else if(type==='StripePermissionError')category='stripe_permission_error';
 else if(type==='StripeAuthenticationError')category='stripe_authentication_error';
 else if(type.startsWith('Stripe'))category='stripe_api_error';
 else if(type==='TypeError')category='type_error';
 else if(type==='ReferenceError')category='reference_error';
 else if(/D1_ERROR|SQLITE_|no such table|no such column|constraint failed|too many SQL queries/i.test(String(error?.message||'')))category='database_error';
 return {stage:tagged.get(error)||'request',error:category,type};
}
export function logWebhookFailure(error){console.error(JSON.stringify(webhookDiagnostic(error)));}
