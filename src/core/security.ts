const encoder = new TextEncoder();
export async function sha256(value:string):Promise<string>{
  const hash=await crypto.subtle.digest('SHA-256',encoder.encode(value));
  return Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');
}
export async function secretMatches(expected:string|undefined,provided:string|null):Promise<boolean>{
  if(!expected || !provided || expected.length<32 || provided.length>512)return false;
  const a=await sha256(expected),b=await sha256(provided);let diff=0;
  for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);
  return diff===0;
}
export function randomToken():string{
  return Array.from(crypto.getRandomValues(new Uint8Array(32)),n=>n.toString(16).padStart(2,'0')).join('');
}
export function isTrustedOrigin(request:Request,origin:string):boolean{
  try{return new URL(origin).origin===origin && request.headers.get('origin')===origin;}catch{return false;}
}
export async function csrfAllowed(request:Request,origin:string,storedToken:string):Promise<boolean>{
  return isTrustedOrigin(request,origin) && await secretMatches(storedToken,request.headers.get('x-csrf-token'));
}
export function sessionCookie(token:string,maxAge:number):string{
  if(!/^[a-f0-9]{64}$/.test(token)||!Number.isSafeInteger(maxAge)||maxAge<0)throw new Error('Invalid cookie');
  return '__Host-club_session='+token+'; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age='+maxAge;
}
export async function readBoundedJson(request:Request,limit=65536):Promise<unknown>{
  if(!(request.headers.get('content-type')??'').toLowerCase().startsWith('application/json'))throw new Error('CONTENT_TYPE');
  const declared=request.headers.get('content-length');
  if(declared!==null&&(!/^\d+$/.test(declared)||Number(declared)>limit))throw new Error('BODY_LIMIT');
  if(!request.body)throw new Error('BODY_INVALID');
  const reader=request.body.getReader();const parts:Uint8Array[]=[];let size=0;
  try{for(;;){const r=await reader.read();if(r.done)break;size+=r.value.byteLength;if(size>limit){await reader.cancel();throw new Error('BODY_LIMIT');}parts.push(r.value);}}
  finally{reader.releaseLock();}
  const all=new Uint8Array(size);let offset=0;for(const p of parts){all.set(p,offset);offset+=p.byteLength;}
  return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(all));
}
