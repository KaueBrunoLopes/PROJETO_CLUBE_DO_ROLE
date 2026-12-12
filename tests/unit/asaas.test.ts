import {describe,it,expect,vi} from 'vitest';
import {parsePaymentEvent,fetchSandboxPayment,receiveAsaasWebhook} from '../../src/worker/asaas';
describe('Asaas foundation',()=>{
 it('parses a minimal event and drops private fields',()=>{const r=parsePaymentEvent({id:'evt_demo',event:'PAYMENT_RECEIVED',payment:{id:'pay_demo',name:'ignored'}});expect(r.success).toBe(true);if(r.success)expect(r.data.payment).toEqual({id:'pay_demo'});});
 it('rejects malformed event',()=>expect(parsePaymentEvent({event:'PAYMENT_RECEIVED'}).success).toBe(false));
 it('queries only fixed sandbox host',async()=>{const request=vi.fn(async()=>Response.json({id:'pay_demo',customer:'cus_demo',status:'RECEIVED',value:100}));await fetchSandboxPayment('pay_demo','test-key',request as typeof fetch);expect(request).toHaveBeenCalledWith('https://api-sandbox.asaas.com/v3/payments/pay_demo',expect.objectContaining({redirect:'error'}));});
 it('rejects unauthenticated webhook before touching DB',async()=>{const prepare=vi.fn();const r=await receiveAsaasWebhook(new Request('https://example.test',{method:'POST'}),{DB:{prepare} as unknown as D1Database,ASAAS_WEBHOOK_TOKEN:'x'.repeat(40)});expect(r.status).toBe(401);expect(prepare).not.toHaveBeenCalled();});
});
