export interface Agent { id:string; name:string; hatColor:string; hatGlyph:string; defaultHarness:string; defaultModel:string; contextTier:string; instructions:string; pinned:boolean }
export interface Session { id:string; agentProfileId:string; title:string; harness:string; model:string; thinkingLevel:string; contextTier:string; createdAt:string; updatedAt:string }
export interface Message { id:string; sessionId:string; role:string; content:string; toolCallsJson?:string|null; createdAt:string }
export interface Approval { id:string; toolName:string; argsJson:string; status:string; expiresAt:string }
export interface Sandbox { harness:string; status:string; authStatus:string; models: Array<string | {id:string; name?:string}> }
export async function api<T>(path:string, options:RequestInit={}):Promise<T> {
  const response = await fetch('/api'+path, { credentials:'same-origin', ...options, headers:{'Content-Type':'application/json', ...options.headers} });
  if (!response.ok) throw new Error(`${response.status}: ${await response.text()}`);
  return response.json() as Promise<T>;
}
export const post = <T>(path:string, body:unknown={}) => api<T>(path,{method:'POST',body:JSON.stringify(body)});
export const patch = <T>(path:string, body:unknown) => api<T>(path,{method:'PATCH',body:JSON.stringify(body)});
export const remove = <T>(path:string) => api<T>(path,{method:'DELETE'});
export async function streamMessage(id:string, content:string, onEvent:(event:string,data:any)=>void) {
  const response = await fetch(`/api/sessions/${encodeURIComponent(id)}/messages`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({content})});
  if (!response.ok || !response.body) throw new Error(`Message failed (${response.status})`);
  const reader=response.body.getReader(), decoder=new TextDecoder(); let buffer='';
  const dispatch=(block:string)=>{ let event='message'; const data:string[]=[]; for(const line of block.split(/\r?\n/)){ if(line.startsWith('event:')) event=line.slice(6).trim(); if(line.startsWith('data:')) data.push(line.slice(5).trimStart()); } if(data.length) onEvent(event,JSON.parse(data.join('\n'))); };
  while(true){const {done,value}=await reader.read(); buffer+=decoder.decode(value,{stream:!done}); let match:RegExpExecArray|null; while((match=/\r?\n\r?\n/.exec(buffer))){dispatch(buffer.slice(0,match.index));buffer=buffer.slice(match.index+match[0].length)} if(done) break;}
  if(buffer.trim()) dispatch(buffer);
}
