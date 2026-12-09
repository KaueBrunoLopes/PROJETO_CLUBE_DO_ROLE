/** Primitive only: business entitlement policy is still pending. Fail closed. */
export type AccessWindow={state:'ACTIVE'|'BLOCKED';startsAtMs:number;endsAtMs:number};
export function isAccessWindowOpen(window:AccessWindow|null,nowMs:number):boolean{
  return !!window&&window.state==='ACTIVE'&&Number.isSafeInteger(nowMs)&&Number.isSafeInteger(window.startsAtMs)&&Number.isSafeInteger(window.endsAtMs)&&window.startsAtMs<=nowMs&&nowMs<window.endsAtMs;
}
export function hasExactScope(actorScope:string|null,resourceScope:string):boolean{
  return !!actorScope&&!!resourceScope&&actorScope===resourceScope;
}
