import {useState,type ReactNode} from 'react';
type Status='available'|'used'|'blocked';
const labels={available:'Disponível',used:'Utilizado',blocked:'Indisponível'};
const offers=[{id:'demo1',title:'Oferta demonstrativa A',text:'Exemplo de benefício',status:'available' as const},{id:'demo2',title:'Oferta demonstrativa B',text:'Exemplo de uso registrado',status:'used' as const},{id:'demo3',title:'Oferta demonstrativa C',text:'Exemplo de indisponibilidade',status:'blocked' as const}];
export function Panel({children}:{children:ReactNode}){return <section className="panel">{children}</section>}
export function StatusTag({status}:{status:Status}){return <span className={'status '+status}>{labels[status]}</span>}
export function App(){const [query,setQuery]=useState('');const filtered=offers.filter(x=>x.title.toLowerCase().includes(query.toLowerCase()));
return <main className="shell"><header><span className="eyebrow">FUNDAÇÃO VISUAL · DADOS FICTÍCIOS</span><h1>Clube de benefícios</h1><p>Biblioteca demonstrativa. Nenhum resgate ou pagamento real está habilitado.</p></header><label htmlFor="search">Buscar exemplo</label><input id="search" type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Buscar oferta"/><div className="grid">{filtered.map(o=><Panel key={o.id}><StatusTag status={o.status}/><h2>{o.title}</h2><p>{o.text}</p><button type="button" disabled>Resgate não habilitado</button></Panel>)}</div>{!filtered.length&&<p role="status">Nenhum exemplo encontrado.</p>}</main>}
