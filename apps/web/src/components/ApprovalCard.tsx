import { useEffect, useState } from 'react';
import { post, type Approval } from '../lib/api';
export function ApprovalCard({approval,onChange,onError}:{approval:Approval;onChange:()=>void;onError:(s:string)=>void}) {
 const [now,setNow]=useState(Date.now());
 useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(timer)},[]);
 const seconds=Math.max(0,Math.floor((new Date(approval.expiresAt).getTime()-now)/1000));
 async function decide(decision:string){try{await post(`/approvals/${encodeURIComponent(approval.id)}/decide`,{decision});onChange()}catch(e){onError(String(e))}}
 return <div className="approval"><div className="approvalhead"><span className="ask">ask</span><strong>Approval Required</strong><span>execute → {approval.toolName}</span><time>{Math.floor(seconds/60)}:{String(seconds%60).padStart(2,'0')} remaining</time></div><pre>{approval.argsJson}</pre>{approval.status==='pending'?<div className="buttons"><button className="primary" onClick={()=>decide('approved_once')}>Approve Once</button><button onClick={()=>decide('approved_session')}>Approve for Session</button><button onClick={()=>decide('denied')}>Deny</button></div>:approval.status}</div>;
}
