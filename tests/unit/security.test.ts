import {describe,it,expect} from 'vitest';
import {sha256,secretMatches,randomToken,csrfAllowed,sessionCookie,readBoundedJson} from '../../src/core/security';
import {isAccessWindowOpen,hasExactScope} from '../../src/core/access';
describe('security primitives',()=>{
 it('hashes and generates opaque tokens',async()=>{expect(await sha256('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');expect(randomToken()).toMatch(/^[a-f0-9]{64}$/);expect(randomToken()).not.toBe(randomToken());});
 it('fails closed for wrong or missing tokens',async()=>{const s='x'.repeat(40);expect(await secretMatches(s,s)).toBe(true);expect(await secretMatches(s,'wrong')).toBe(false);expect(await secretMatches(undefined,s)).toBe(false);});
 it('validates origin and CSRF',async()=>{const s='x'.repeat(40);const req=(origin:string)=>new Request('https://example.test',{headers:{origin,'x-csrf-token':s}});expect(await csrfAllowed(req('https://example.test'),'https://example.test',s)).toBe(true);expect(await csrfAllowed(req('https://evil.test'),'https://example.test',s)).toBe(false);});
 it('uses secure host cookie',()=>{expect(sessionCookie('a'.repeat(64),60)).toContain('Secure; HttpOnly; SameSite=Lax');expect(()=>sessionCookie('bad',1)).toThrow();});
 it('rejects oversized body',async()=>{await expect(readBoundedJson(new Request('https://example.test',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({a:'x'.repeat(100)})}),10)).rejects.toThrow('BODY_LIMIT');});
 it('access validity is half-open and scope exact',()=>{const w={state:'ACTIVE' as const,startsAtMs:100,endsAtMs:200};expect(isAccessWindowOpen(w,100)).toBe(true);expect(isAccessWindowOpen(w,200)).toBe(false);expect(isAccessWindowOpen(null,100)).toBe(false);expect(hasExactScope('A','B')).toBe(false);});
});
