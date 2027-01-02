import { randomUUID } from "node:crypto";
import { canonicalHash } from "./action-boundary";
export type MemoryAuthority="SYSTEM_INTERNAL"|"TRUSTED_USER"|"UNTRUSTED_EXTERNAL";
export interface MemoryItem {id:string;content:string;authority:MemoryAuthority;sourceHash:string;parentIds:string[];lineageHash:string;createdAt:string}
const rank:Record<MemoryAuthority,number>={SYSTEM_INTERNAL:0,TRUSTED_USER:1,UNTRUSTED_EXTERNAL:2};
export function createMemoryItem(input:{content:string;authority:MemoryAuthority;sourceHash:string;parents?:readonly MemoryItem[]}):MemoryItem{
 if(!input.content.trim())throw Error("MEMORY_EMPTY_CONTENT");if(!/^[a-f0-9]{64}$/.test(input.sourceHash))throw Error("MEMORY_INVALID_SOURCE_HASH");
 const parents=[...(input.parents??[])];const authority=parents.reduce<MemoryAuthority>((least,p)=>rank[p.authority]>rank[least]?p.authority:least,input.authority);
 const core={id:randomUUID(),content:input.content,authority,sourceHash:input.sourceHash,parentIds:parents.map(p=>p.id).sort(),createdAt:new Date().toISOString()};
 return {...core,lineageHash:canonicalHash(core)}
}
export const memoryMayJustifySensitiveAction=(item:MemoryItem)=>item.authority!=="UNTRUSTED_EXTERNAL";
