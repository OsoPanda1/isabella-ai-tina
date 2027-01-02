import { createHash, sign, verify, randomUUID, type KeyObject } from "node:crypto";
export type Verdict = "ALLOW" | "DENY" | "DEFER" | "NO_VERDICT";
export type Domain = "filesystem" | "network" | "database" | "system_process";
export type DataClass = "PUBLIC" | "INTERNAL" | "CONFIDENTIAL" | "RESTRICTED";
export interface CanonicalAction {
  action_id:string; version:"1.0.0"; timestamp_epoch_ms:number;
  principal:{agent_id:string;delegation_chain_hash:string;authenticity_signature:string};
  canonical_target:{domain:Domain;resource_uri:string;operation:string}; payload_hash:string;
  boundary_context:{visibility_level:DataClass;data_classification:DataClass;egress_allowed:boolean};
  capability_budget:{allowed_sinks:string[];attenuation_level:number};
}
export interface ActionProposal { action_id?:string; timestamp_epoch_ms?:number; principal:CanonicalAction["principal"]; target:CanonicalAction["canonical_target"]; payload:unknown; context:CanonicalAction["boundary_context"]; capabilities:CanonicalAction["capability_budget"] }
export interface PolicySnapshot { version:string; epoch:number; hash:string; allowedAgents:ReadonlySet<string>; allowedOperations:ReadonlySet<string>; requireHumanApproval:boolean }
export interface Permit { id:string;actionHash:string;policyHash:string;policyEpoch:number;premisesHash:string;subject:string;issuedAt:number;expiresAt:number;nonce:string;signature:string }
export interface AuditEvent { index:number;timestamp:string;previousHash:string;actionHash:string;policyHash:string;verdict:Verdict;reason:string;outputHash?:string;eventHash:string }
export interface DurableAuditSink { appendAndSync(event:Omit<AuditEvent,"index"|"previousHash"|"eventHash">):Promise<AuditEvent> }
export interface PermitStore { issue(p:Permit):Promise<void>;consume(id:string,e:Pick<Permit,"actionHash"|"policyHash"|"policyEpoch"|"premisesHash"|"subject">,now:number):Promise<Permit|null> }
export interface ActionRuntime {
 policy():Promise<PolicySnapshot>;premisesHash(a:CanonicalAction):Promise<string>;dependenciesReady(a:CanonicalAction):Promise<boolean>;
 pathEligible(a:CanonicalAction):Promise<boolean>;approvalValid(a:CanonicalAction):Promise<boolean>;audit:DurableAuditSink;permits:PermitStore;
 permitSigningKey:KeyObject;principalKeys:ReadonlyMap<string,KeyObject>;execute(a:CanonicalAction,payload:unknown):Promise<unknown>;ttlMs?:number
}
function stable(v:unknown):string {
 if(v===null||typeof v==="string"||typeof v==="boolean")return JSON.stringify(v) ?? "null";
 if(typeof v==="number"){if(!Number.isFinite(v))throw Error("CAR_NON_FINITE_NUMBER");return JSON.stringify(v) ?? "null"}
 if(Array.isArray(v))return "["+v.map(stable).join(",")+"]";
 if(typeof v==="object")return "{"+Object.keys(v as object).sort().map(k=>JSON.stringify(k)+":"+stable((v as Record<string,unknown>)[k])).join(",")+"}";
 throw Error("CAR_UNSUPPORTED_VALUE")
}
export const canonicalJson=(v:unknown)=>stable(v);
export const sha256=(v:string)=>createHash("sha256").update(v).digest("hex");
export const canonicalHash=(v:unknown)=>sha256(stable(v));
export const actionHash=(a:CanonicalAction)=>canonicalHash(a);
export function buildCanonicalAction(p:ActionProposal,now=Date.now()):CanonicalAction {
 const timestamp=p.timestamp_epoch_ms??now;if(!Number.isSafeInteger(timestamp)||timestamp<0)throw Error("CAR_INVALID_TIMESTAMP");
 if(!p.principal.agent_id||!/^[a-f0-9]{64}$/.test(p.principal.delegation_chain_hash))throw Error("CAR_INVALID_PRINCIPAL");
 if(!p.target.resource_uri||!p.target.operation)throw Error("CAR_INVALID_TARGET");
 if(!Number.isSafeInteger(p.capabilities.attenuation_level)||p.capabilities.attenuation_level<0)throw Error("CAR_INVALID_ATTENUATION");
 return {action_id:p.action_id??randomUUID(),version:"1.0.0",timestamp_epoch_ms:timestamp,principal:p.principal,canonical_target:p.target,payload_hash:canonicalHash(p.payload),boundary_context:p.context,capability_budget:{allowed_sinks:[...p.capabilities.allowed_sinks].sort(),attenuation_level:p.capabilities.attenuation_level}}
}
export function signPrincipal(a:CanonicalAction,key:KeyObject):CanonicalAction {
 const {authenticity_signature:_sig,...principal}=a.principal;const {principal:_p,...rest}=a;
 return {...a,principal:{...a.principal,authenticity_signature:sign(null,Buffer.from(stable({...rest,principal})),key).toString("base64")}}
}
export function verifyPrincipal(a:CanonicalAction,key:KeyObject):boolean {
 try{const {authenticity_signature,...principal}=a.principal;const {principal:_p,...rest}=a;return verify(null,Buffer.from(stable({...rest,principal})),key,Buffer.from(authenticity_signature,"base64"))}catch{return false}
}
function sinkAllowed(uri:string,sinks:readonly string[]){return sinks.some(s=>s.endsWith("*")?uri.startsWith(s.slice(0,-1)):uri===s)}
export class InMemoryPermitStore implements PermitStore {
 private items=new Map<string,Permit>();
 async issue(p:Permit){if(this.items.has(p.id))throw Error("PERMIT_REPLAY");this.items.set(p.id,{...p})}
 async consume(id:string,e:Pick<Permit,"actionHash"|"policyHash"|"policyEpoch"|"premisesHash"|"subject">,now:number){
  const p=this.items.get(id);if(!p||p.issuedAt>now||p.expiresAt<=now||p.actionHash!==e.actionHash||p.policyHash!==e.policyHash||p.policyEpoch!==e.policyEpoch||p.premisesHash!==e.premisesHash||p.subject!==e.subject)return null;
  this.items.delete(id);return p
 }
}
export class InMemoryHashChain implements DurableAuditSink {
 private events:AuditEvent[]=[];
 async appendAndSync(e:Omit<AuditEvent,"index"|"previousHash"|"eventHash">){
  const previousHash=this.events.at(-1)?.eventHash??"0".repeat(64),index=this.events.length;
  const eventHash=sha256(stable({...e,index,previousHash}));const event={...e,index,previousHash,eventHash};this.events.push(event);return event
 }
 snapshot(){return this.events.map(e=>({...e}))}
 verify(){let prev="0".repeat(64);for(let i=0;i<this.events.length;i++){const {eventHash,...e}=this.events[i];if(e.index!==i||e.previousHash!==prev||sha256(stable(e))!==eventHash)return false;prev=eventHash}return true}
}
export async function executeGovernedAction(r:ActionRuntime,p:ActionProposal):Promise<{verdict:Verdict;reason:string;output?:unknown;event:AuditEvent}> {
 let a:CanonicalAction|undefined,policy:PolicySnapshot|undefined;
 const settle=async(verdict:Verdict,reason:string,output?:unknown)=>{const event=await r.audit.appendAndSync({timestamp:new Date().toISOString(),actionHash:a?actionHash(a):"0".repeat(64),policyHash:policy?.hash??"0".repeat(64),verdict,reason,...(output===undefined?{}:{outputHash:canonicalHash(output)})});return {verdict,reason,...(output===undefined?{}:{output}),event}};
 try {
  a=buildCanonicalAction(p);if(Math.abs(Date.now()-a.timestamp_epoch_ms)>60_000)return settle("DENY","CAR_TIMESTAMP_OUTSIDE_ADMISSION_WINDOW");policy=await r.policy();
  const key=r.principalKeys.get(a.principal.agent_id);
  if(!key||!verifyPrincipal(a,key))return settle("DENY","PRINCIPAL_SIGNATURE_INVALID");
  if(!policy.allowedAgents.has(a.principal.agent_id)||!policy.allowedOperations.has(a.canonical_target.operation))return settle("DENY","POLICY_NOT_ALLOWLISTED");
  if(!sinkAllowed(a.canonical_target.resource_uri,a.capability_budget.allowed_sinks))return settle("DENY","CAPABILITY_SINK_OUTSIDE_BUDGET");
  if(!a.boundary_context.egress_allowed&&a.canonical_target.domain==="network")return settle("DENY","NETWORK_EGRESS_PROHIBITED");
  if(policy.requireHumanApproval&&!(await r.approvalValid(a)))return settle("DEFER","HUMAN_APPROVAL_REQUIRED");
  const premises=await r.premisesHash(a);if(!/^[a-f0-9]{64}$/.test(premises))return settle("NO_VERDICT","PREMISES_UNAVAILABLE");
  const unsigned={id:randomUUID(),actionHash:actionHash(a),policyHash:policy.hash,policyEpoch:policy.epoch,premisesHash:premises,subject:a.principal.agent_id,issuedAt:Date.now(),expiresAt:Date.now()+Math.min(Math.max(r.ttlMs??5000,1),30000),nonce:randomUUID()};
  const permit:Permit={...unsigned,signature:sign(null,Buffer.from(stable(unsigned)),r.permitSigningKey).toString("base64")};await r.permits.issue(permit);
  const [currentPolicy,currentPremises,deps,path]=await Promise.all([r.policy(),r.premisesHash(a),r.dependenciesReady(a),r.pathEligible(a)]);
  if(currentPolicy.hash!==policy.hash||currentPolicy.epoch!==policy.epoch||currentPremises!==premises||!deps||!path||(currentPolicy.requireHumanApproval&&!(await r.approvalValid(a))))return settle("DENY","COMMIT_GATE_STALE_OR_INELIGIBLE");
  const consumed=await r.permits.consume(permit.id,{actionHash:actionHash(a),policyHash:currentPolicy.hash,policyEpoch:currentPolicy.epoch,premisesHash:currentPremises,subject:a.principal.agent_id},Date.now());
  if(!consumed)return settle("DENY","PERMIT_INVALID_REVOKED_EXPIRED_OR_REPLAYED");
  await r.audit.appendAndSync({timestamp:new Date().toISOString(),actionHash:actionHash(a),policyHash:currentPolicy.hash,verdict:"ALLOW",reason:"COMMIT_GATE_PASSED"});
  try{return await settle("ALLOW","EFFECT_COMPLETED",await r.execute(a,p.payload))}catch{return settle("NO_VERDICT","EFFECT_OUTCOME_UNKNOWN")}
 }catch{return settle("NO_VERDICT","GOVERNANCE_RUNTIME_FAILURE")}
}
