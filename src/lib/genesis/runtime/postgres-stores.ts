import { randomUUID, sign, verify, type KeyObject } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { canonicalJson, sha256, type AuditEvent, type DurableAuditSink, type Permit, type PermitStore } from "./action-boundary";
async function setTenantContext(client:PoolClient,tenantId:string){await client.query("SELECT set_config('app.tenant_id',$1,true)",[tenantId])}
type PermitRow={id:string;action_hash:string;policy_hash:string;policy_epoch:string|number;premises_hash:string;subject:string;issued_at:Date;expires_at:Date;nonce:string;signature:string;consumed_at:Date|null;revoked_at:Date|null};
const unsignedPermit=(p:Permit)=>({id:p.id,actionHash:p.actionHash,policyHash:p.policyHash,policyEpoch:p.policyEpoch,premisesHash:p.premisesHash,subject:p.subject,issuedAt:p.issuedAt,expiresAt:p.expiresAt,nonce:p.nonce});
function rowToPermit(r:PermitRow):Permit{return {id:r.id,actionHash:r.action_hash,policyHash:r.policy_hash,policyEpoch:Number(r.policy_epoch),premisesHash:r.premises_hash,subject:r.subject,issuedAt:r.issued_at.getTime(),expiresAt:r.expires_at.getTime(),nonce:r.nonce,signature:r.signature}}
export class PostgresPermitStore implements PermitStore{
 constructor(private readonly pool:Pool,private readonly permitPublicKey:KeyObject,private readonly tenantId:string){}
 async issue(p:Permit):Promise<void>{
  const client=await this.pool.connect();try{await client.query("BEGIN");await setTenantContext(client,this.tenantId);await client.query("INSERT INTO genesis_action_permits(id,tenant_id,action_hash,policy_hash,policy_epoch,premises_hash,subject,issued_at,expires_at,nonce,signature) VALUES($1,$2,$3,$4,$5,$6,$7,to_timestamp($8/1000.0),to_timestamp($9/1000.0),$10,$11)",[p.id,this.tenantId,p.actionHash,p.policyHash,p.policyEpoch,p.premisesHash,p.subject,p.issuedAt,p.expiresAt,p.nonce,p.signature]);await client.query("COMMIT")}catch(error){await client.query("ROLLBACK").catch(()=>undefined);throw error}finally{client.release()}
 }
 async consume(id:string,e:Pick<Permit,"actionHash"|"policyHash"|"policyEpoch"|"premisesHash"|"subject">,now:number):Promise<Permit|null>{
  const client:PoolClient=await this.pool.connect();
  try{
   await client.query("BEGIN");await setTenantContext(client,this.tenantId);
   const q=await client.query<PermitRow>("UPDATE genesis_action_permits SET consumed_at=to_timestamp($8/1000.0) WHERE id=$1 AND tenant_id=$2 AND action_hash=$3 AND policy_hash=$4 AND policy_epoch=$5 AND premises_hash=$6 AND subject=$7 AND consumed_at IS NULL AND revoked_at IS NULL AND issued_at<=to_timestamp($8/1000.0) AND expires_at>to_timestamp($8/1000.0) RETURNING id,action_hash,policy_hash,policy_epoch,premises_hash,subject,issued_at,expires_at,nonce,signature,consumed_at,revoked_at",[id,this.tenantId,e.actionHash,e.policyHash,e.policyEpoch,e.premisesHash,e.subject,now]);
   if(q.rowCount!==1){await client.query("ROLLBACK");return null}
   const permit=rowToPermit(q.rows[0]);
   if(!verify(null,Buffer.from(canonicalJson(unsignedPermit(permit))),this.permitPublicKey,Buffer.from(permit.signature,"base64"))){await client.query("ROLLBACK");return null}
   await client.query("COMMIT");return permit;
  }catch(error){await client.query("ROLLBACK").catch(()=>undefined);throw error}finally{client.release()}
 }
 async revoke(id:string):Promise<boolean>{const client=await this.pool.connect();try{await client.query("BEGIN");await setTenantContext(client,this.tenantId);const r=await client.query("UPDATE genesis_action_permits SET revoked_at=now() WHERE id=$1 AND tenant_id=$2 AND consumed_at IS NULL AND revoked_at IS NULL RETURNING id",[id,this.tenantId]);await client.query("COMMIT");return r.rowCount===1}catch(error){await client.query("ROLLBACK").catch(()=>undefined);throw error}finally{client.release()}}
}
export class PostgresAuditSink implements DurableAuditSink{
 constructor(private readonly pool:Pool,private readonly tenantId:string,private readonly signerId:string,private readonly signingKey:KeyObject){}
 async appendAndSync(input:Omit<AuditEvent,"index"|"previousHash"|"eventHash">):Promise<AuditEvent>{
  const client:PoolClient=await this.pool.connect();
  try{
   await client.query("BEGIN");
   await setTenantContext(client,this.tenantId);
   await client.query("SELECT pg_advisory_xact_lock(hashtext($1))",[this.tenantId]);
   const previous=await client.query<{event_hash:string}>("SELECT event_hash FROM genesis_audit_events WHERE tenant_id=$1 ORDER BY event_index DESC LIMIT 1",[this.tenantId]);
   const seq=await client.query<{idx:string}>("SELECT nextval(pg_get_serial_sequence('genesis_audit_events','event_index'))::text AS idx");
   const index=Number(seq.rows[0].idx),previousHash=previous.rows[0]?.event_hash??"0".repeat(64);
   const eventHash=createEventHash({...input,index,previousHash});
   const signature=sign(null,Buffer.from(eventHash,"utf8"),this.signingKey).toString("base64");
   await client.query("INSERT INTO genesis_audit_events(event_index,event_id,tenant_id,created_at,action_hash,policy_hash,verdict,reason,output_hash,previous_hash,event_hash,signer_id,signature) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)",[index,randomUUID(),this.tenantId,input.timestamp,input.actionHash,input.policyHash,input.verdict,input.reason,input.outputHash??null,previousHash,eventHash,this.signerId,signature]);
   await client.query("COMMIT");return {...input,index,previousHash,eventHash};
  }catch(error){await client.query("ROLLBACK").catch(()=>undefined);throw error}finally{client.release()}
 }
}
function createEventHash(event:Omit<AuditEvent,"eventHash">):string{return sha256(canonicalJson(event))}
