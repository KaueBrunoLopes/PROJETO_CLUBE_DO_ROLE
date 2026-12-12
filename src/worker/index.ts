import { receiveAsaasWebhook } from './asaas';
type Env={DB:D1Database;APP_ENV:string;ASAAS_WEBHOOK_TOKEN?:string;ASAAS_API_KEY?:string};
function secured(r:Response){const headers=new Headers(r.headers);headers.set('Cache-Control','no-store');headers.set('X-Content-Type-Options','nosniff');headers.set('Referrer-Policy','no-referrer');headers.set('X-Frame-Options','DENY');return new Response(r.body,{status:r.status,headers});}
export default {
  async fetch(request:Request,env:Env):Promise<Response>{
    try{
      const path=new URL(request.url).pathname;
      // Foundation is local only; all other environments fail closed.
      if(env.APP_ENV!=='local')return secured(Response.json({error:'NOT_ENABLED'},{status:503}));
      if(path==='/api/health'&&request.method==='GET')return secured(Response.json({status:'ok',stage:'foundation'}));
      if(path==='/api/webhooks/asaas')return secured(await receiveAsaasWebhook(request,env));
      return secured(Response.json({error:'NOT_FOUND'},{status:404}));
    }catch{return secured(Response.json({error:'INTERNAL'},{status:500}));}
  }
} satisfies ExportedHandler<Env>;
