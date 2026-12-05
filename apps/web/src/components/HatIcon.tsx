import { BookOpen, Code2, Home, Search, Sparkles, Terminal } from 'lucide-react';
const glyphs = { search: Search, home: Home, book: BookOpen, code: Code2, terminal: Terminal, sparkles: Sparkles };
export function HatIcon({color='#d9622b',glyph='mustache',size=28}:{color?:string;glyph?:string;size?:number}) {
 const Glyph = glyphs[glyph as keyof typeof glyphs];
 return <span style={{position:'relative',display:'inline-flex',width:size,height:size,flexShrink:0}} aria-hidden="true"><svg width={size} height={size} viewBox="0 0 40 40"><ellipse cx="20" cy="30" rx="17" ry="5" fill={color}/><path d="M8 11 Q20 6 32 11 L30 28 Q20 33 10 28Z" fill={color}/><ellipse cx="20" cy="11" rx="12" ry="4" fill="#fff" opacity=".18"/><path d="M10 24 Q20 28 30 24 L30 28 Q20 32 10 28Z" fill="#000" opacity=".17"/>{!Glyph&&<path d="M20 24c-2-4-4 0-7-1 1 4 5 4 7 1 2 3 6 3 7-1-3 1-5-3-7 1" fill="#f5f0e8"/>}</svg>{Glyph&&<Glyph size={size*.34} color="white" strokeWidth={2.2} style={{position:'absolute',left:'33%',top:'40%'}}/>}</span>;
}
