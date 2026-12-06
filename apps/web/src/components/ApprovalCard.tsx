import { useEffect, useState } from 'react';
import { post, type Approval } from '../lib/api';
import { Button } from './ui/button';

export function ApprovalCard({ approval, onChange, onError }: { approval: Approval; onChange: () => void; onError: (s: string) => void }) {
  const [now, setNow] = useState(Date.now());
  const [submitting, setSubmitting] = useState(false);
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, []);
  const seconds = Math.max(0, Math.ceil((new Date(approval.expiresAt).getTime() - now) / 1000));
  let args = approval.argsJson;
  try { args = JSON.stringify(JSON.parse(args), null, 2); } catch { /* Preserve unparseable arguments. */ }
  async function decide(decision: string) {
    if (submitting || seconds <= 0) return;
    setSubmitting(true);
    try { await post(`/approvals/${encodeURIComponent(approval.id)}/decide`, { decision }); onChange(); }
    catch (error) { onError(String(error)); }
    finally { setSubmitting(false); }
  }
  return <div className="rounded-xl border border-amber-600/60 bg-[#1e1b16] p-4">
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="rounded-full bg-amber-500/15 px-2 py-1 font-medium text-amber-400">ask · Approval Required</span>
      <span className="font-mono text-[#dedbd3]">execute → {approval.toolName}</span>
      <time className="ml-auto text-xs text-amber-400">{seconds <= 0 ? 'Expired' : `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')} remaining`}</time>
    </div>
    <pre className="my-3 overflow-x-auto rounded-lg border border-[#2e2c28] bg-[#141413] p-3 font-mono text-xs text-[#d3d0c8]">{args}</pre>
    {approval.status === 'pending' ? <div className="flex flex-wrap gap-2">
      <Button className="bg-[#d9622b] text-white" disabled={submitting || seconds <= 0} onClick={() => void decide('approved_once')}>Approve Once</Button>
      <Button variant="secondary" disabled={submitting || seconds <= 0} onClick={() => void decide('approved_session')}>Approve for Session</Button>
      <Button variant="ghost" className="text-red-400" disabled={submitting || seconds <= 0} onClick={() => void decide('denied')}>Deny</Button>
    </div> : <span className="rounded-full bg-[#2e2c28] px-2 py-1 text-xs text-[#d3d0c8]">{approval.status.replaceAll('_', ' ')}</span>}
  </div>;
}
