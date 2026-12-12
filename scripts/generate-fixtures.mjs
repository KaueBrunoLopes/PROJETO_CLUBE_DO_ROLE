import {mkdirSync,writeFileSync} from 'node:fs';
const seq=(n,fn)=>Array.from({length:n},(_,i)=>fn(i+1));
const data={notice:'FICTITIOUS — local tests only',customers:seq(50,i=>({id:'demo_c'+i,email:'customer'+i+'@example.invalid'})),partners:seq(20,i=>({id:'demo_p'+i,name:'Parceiro fictício '+i})),offers:seq(100,i=>({id:'demo_o'+i,partnerId:'demo_p'+((i-1)%20+1),label:'Oferta fictícia '+i})),accessCases:seq(50,i=>({customerId:'demo_c'+i,state:['ACTIVE','EXPIRED','PENDING','BLOCKED'][i%4]})),redemptions:seq(200,i=>({id:'demo_r'+i,customerId:'demo_c'+((i-1)%50+1),offerId:'demo_o'+((i-1)%100+1),caseLabel:['valid','duplicate','expired','wrong-partner'][i%4]}))};
mkdirSync('fixtures/generated',{recursive:true});writeFileSync('fixtures/generated/demo.json',JSON.stringify(data,null,2)+'\n');
