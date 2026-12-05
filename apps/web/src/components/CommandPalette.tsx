import { useEffect,useState } from 'react';
import { api, type Agent, type Session } from '../lib/api';
import { Dialog,DialogPortal,DialogOverlay,DialogContent,DialogTitle } from './ui/dialog';
import { Command,CommandInput,CommandList,CommandItem,CommandEmpty } from './ui/command';
export function CommandPalette({onClose,onAgent,onSession}:{onClose:()=>void;onAgent:(id:string)=>void;onSession:(id:string)=>void}){
 const [query,setQuery]=useState(''),[items,setItems]=useState<{id:string;label:string;kind:string}[]>([]);
 useEffect(()=>{let active=true;api<{agents:Agent[];sessions:Session[];tools:{id:string;name:string}[]}>(`/search?q=${encodeURIComponent(query)}`).then(r=>{if(active)setItems([...r.agents.map(a=>({id:a.id,label:a.name,kind:'Agent'})),...r.sessions.map(s=>({id:s.id,label:s.title,kind:'Session'})),...r.tools.map(t=>({id:t.id,label:t.name,kind:'Tool'}))])}).catch(()=>{if(active)setItems([])});return()=>{active=false}},[query]);
 return <Dialog open onOpenChange={open=>{if(!open)onClose()}}><DialogPortal><DialogOverlay className="overlay"/><DialogContent className="modal dialogcontent"><DialogTitle className="sr-only">Search</DialogTitle><Command shouldFilter={false}><div className="searchinput"><CommandInput autoFocus placeholder="Search anything..." value={query} onValueChange={setQuery}/><kbd>ESC</kbd></div><CommandList className="results"><CommandEmpty>No results.</CommandEmpty>{items.map(item=><CommandItem key={item.kind+item.id} value={item.kind+item.id} onSelect={()=>{if(item.kind==='Agent')onAgent(item.id);if(item.kind==='Session')onSession(item.id);onClose()}}>{item.label}<small>{item.kind}</small></CommandItem>)}</CommandList></Command></DialogContent></DialogPortal></Dialog>;
}
