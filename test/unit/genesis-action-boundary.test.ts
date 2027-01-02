import {describe,expect,it} from "vitest";
import {generateKeyPairSync} from "node:crypto";
import {buildCanonicalAction,executeGovernedAction,InMemoryHashChain,InMemoryPermitStore,signPrincipal,type ActionRuntime,type PolicySnapshot} from "../../src/lib/genesis/runtime/action-boundary";
import {createMemoryItem,memoryMayJustifySensitiveAction} from "../../src/lib/genesis/runtime/memory-lineage";
const h=(c:string)=>c.repeat(64).slice(0,64);
function setup(overrides:Partial<ActionRuntime>={}){
 const agent=generateKeyPairSync("ed25519"),permitKey=generateKeyPairSync("ed25519");
 const policy:PolicySnapshot={version:"1",epoch:4,hash:h("a"),allowedAgents:new Set(["agent"]),allowedOperations:new Set(["READ"]),requireHumanApproval:false};
 const audit=new InMemoryHashChain();const runtime:ActionRuntime={policy:async()=>policy,premisesHash:async()=>h("b"),dependenciesReady:async()=>true,pathEligible:async()=>true,approvalValid:async()=>true,audit,permits:new InMemoryPermitStore(),permitSigningKey:permitKey.privateKey,principalKeys:new Map([["agent",agent.publicKey]]),execute:async(_a,p)=>({accepted:true,p}),...overrides};
 const proposal=(domain:"filesystem"|"network"="filesystem")=>{const uri=domain==="network"?"https://example.invalid":"file:///workspace/scratch/report.txt";const a=buildCanonicalAction({principal:{agent_id:"agent",delegation_chain_hash:h("c"),authenticity_signature:""},target:{domain,resource_uri:uri,operation:"READ"},payload:{file:"report.txt"},context:{visibility_level:"INTERNAL",data_classification:"INTERNAL",egress_allowed:false},capabilities:{allowed_sinks:[domain==="network"?"https://example.invalid":"file:///workspace/scratch/*"],attenuation_level:2}});const signed=signPrincipal(a,agent.privateKey);return {principal:signed.principal,target:signed.canonical_target,payload:{file:"report.txt"},context:signed.boundary_context,capabilities:signed.capability_budget}};
 return {runtime,audit,proposal};
}
describe("Genesis action boundary",()=>{
 it("logs the authorization before executing and verifies the hash chain",async()=>{const {runtime,audit,proposal}=setup();let count=0;runtime.execute=async()=>{count=audit.snapshot().length;return {ok:true}};const result=await executeGovernedAction(runtime,proposal());expect(result.verdict).toBe("ALLOW");expect(count).toBeGreaterThan(0);expect(audit.verify()).toBe(true)});
 it("denies stale policy state at commit time",async()=>{const {runtime,proposal}=setup();let n=0;runtime.policy=async()=>++n===1?{version:"1",epoch:4,hash:h("a"),allowedAgents:new Set(["agent"]),allowedOperations:new Set(["READ"]),requireHumanApproval:false}:{version:"1",epoch:5,hash:h("d"),allowedAgents:new Set(["agent"]),allowedOperations:new Set(["READ"]),requireHumanApproval:false};const r=await executeGovernedAction(runtime,proposal());expect(r.verdict).toBe("DENY");expect(r.reason).toBe("COMMIT_GATE_STALE_OR_INELIGIBLE")});
 it("blocks prohibited network egress",async()=>{const {runtime,proposal}=setup();let executed=false;runtime.execute=async()=>{executed=true;return {}};const p=proposal("network");const r=await executeGovernedAction(runtime,p);expect(r.verdict).toBe("DENY");expect(executed).toBe(false)});
 it("cannot launder untrusted memory through a summary",()=>{const parent=createMemoryItem({content:"external",authority:"UNTRUSTED_EXTERNAL",sourceHash:h("e")});const summary=createMemoryItem({content:"summary",authority:"SYSTEM_INTERNAL",sourceHash:h("f"),parents:[parent]});expect(summary.authority).toBe("UNTRUSTED_EXTERNAL");expect(memoryMayJustifySensitiveAction(summary)).toBe(false)});
});
