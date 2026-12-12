// Ensaio limitado, somente GET, no ambiente homologado. Não usa cookies/credenciais.
const BASE = 'https://clube-role-homolog.kbl-empresas.workers.dev';
const stages = [10, 30, 100];
const quantile = (a, q) => a.length ? [...a].sort((x,y)=>x-y)[Math.ceil(q*a.length)-1] : null;
const round = n => n == null ? null : Math.round(n);
let samples = [];
async function request(path, name, status, validate) {
  const start = performance.now();
  let code = 0, bytes = 0, valid = false;
  try {
    const res = await fetch(BASE + path, { redirect: 'error', signal: AbortSignal.timeout(10000), headers: { 'user-agent': 'ClubeRole-Homolog-LoadTest/1.0' } });
    code = res.status;
    const body = await res.arrayBuffer();
    bytes = body.byteLength;
    if (code !== status) throw new Error('status');
    const out = validate(body, res.headers);
    if (out === false) throw new Error('content');
    valid = true;
    return out;
  } finally {
    samples.push({ name, code, bytes, ms: performance.now()-start, valid });
  }
}
const json = b => JSON.parse(new TextDecoder().decode(b));
const asset = (b,h) => b.byteLength > 0 && !h.get('content-type')?.includes('text/html');
const health = () => request('/api/health','health',200,b => { const x=json(b); return x.status==='ok' && x.env==='homolog'; });
async function visit() {
  const start=performance.now();
  try {
    const assets = await request('/','html',200,(b,h)=>{
      if(!h.get('content-type')?.includes('text/html')) return false;
      const html = new TextDecoder().decode(b);
      if(!html.includes('Clube do Rolê')) return false;
      return [...new Set([...html.matchAll(/(?:src|href)="(\/assets\/[A-Za-z0-9_.-]+\.(?:js|css))"/g)].map(m=>m[1]))].slice(0,2);
    });
    for (const p of assets) await request(p,'bundle',200,asset);
    await request('/marca/apresentador-clube.webp','retrato',200,asset);
    const city=await request('/api/public/cities','cidades',200,b=>{
      const x=json(b).cities?.[0]; return x?.slug && Array.isArray(x.editions) && x.editions.length ? x.slug : false;
    });
    const partnerAsset = await request('/api/public/catalog?city='+encodeURIComponent(city),'catalogo',200,b=>{
      const x=json(b);
      if(!Array.isArray(x.partners)||!x.partners.length||!x.partners.some(p=>p.offers?.length)) return false;
      // No máximo uma foto/logo pública do próprio ambiente, sem acessar terceiros.
      const paths=x.partners.flatMap(p=>[p.logo,p.photo]);
      return paths.find(p=>typeof p==='string'&&/^\/api\/img\/partners\/[A-Za-z0-9_-]+(?:\/logo)?(?:\?[A-Za-z0-9_=&.-]+)?$/.test(p)) ?? null;
    });
    await request('/api/public/config','config',200,b=>json(b).env==='homolog');
    await request('/api/me','sessao_anonima',401,b=>typeof json(b).error==='string');
    if(partnerAsset) await request(partnerAsset,'imagem_parceiro',200,asset);
    return { ok:true, ms:performance.now()-start };
  } catch { return { ok:false, ms:performance.now()-start }; }
}
function summarize(a) {
  return { requests:a.length, errors:a.filter(x=>!x.valid).length, statuses:a.reduce((m,x)=>(m[x.code]=(m[x.code]??0)+1,m),{}), p50_ms:round(quantile(a.map(x=>x.ms),.5)), p95_ms:round(quantile(a.map(x=>x.ms),.95)), max_ms:round(quantile(a.map(x=>x.ms),1)), bytes:a.reduce((n,x)=>n+x.bytes,0) };
}
let failed=false;
try {
  await health();
  for (const n of stages) {
    samples=[];
    const start=performance.now();
    const visits=await Promise.all(Array.from({length:n},()=>visit()));
    const api=samples.filter(x=>['cidades','catalogo','config'].includes(x.name));
    const errors=visits.filter(v=>!v.ok).length;
    const p95=quantile(visits.map(v=>v.ms),.95);
    const perRoute=Object.fromEntries([...new Set(samples.map(x=>x.name))].map(k=>[k,summarize(samples.filter(x=>x.name===k))]));
    const result={concurrent_visitors:n,completed:visits.length-errors,failed:errors,elapsed_ms:round(performance.now()-start),visit_p95_ms:round(p95),api_p95_ms:round(quantile(api.map(x=>x.ms),.95)),...summarize(samples),routes:perRoute};
    console.log('LOAD_RESULT '+JSON.stringify(result));
    if(errors || p95>6000 || !api.length || quantile(api.map(x=>x.ms),.95)>2000) {
      console.log('LOAD_STOP: etapa fora do limite; não aumentar carga.');
      failed=true;break;
    }
    if(n!==stages.at(-1)) await new Promise(r=>setTimeout(r,1500));
  }
} catch { console.log('LOAD_STOP: preflight falhou');failed=true; }
try { await health(); console.log('LOAD_HEALTH_AFTER ok'); } catch { console.log('LOAD_HEALTH_AFTER failed');failed=true; }
process.exitCode=failed?1:0;
