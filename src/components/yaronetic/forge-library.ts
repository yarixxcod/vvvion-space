import { useCallback, useEffect, useRef, useState } from "react";
import { forgeDisk } from "@/lib/social/forge-disk";
import { FORGE_SEED, readForgeFiles, type ForgeFile } from "@/lib/forge-project";

export type Turn = { task:string; summary:string };
type Entry = {id:string;name:string;date:string;bytes:number};
type Book = { name:string; history:Turn[]; files:ForgeFile[] };

export const starters: Record<string,ForgeFile[]> = {
  "Landing": [
    {path:"index.html",content:'<main>\n  <small>01 / STUDIO</small>\n  <h1>Aurora.</h1>\n  <p>Design for a brighter tomorrow.</p>\n</main>'},
    {path:"styles.css",content:'body { margin:0; background:radial-gradient(at 100% 0%,#894e89,transparent 65%),#141225; color:#fff; font:18px system-ui }\nmain { padding:14vh 8vw; min-height:72vh }\nh1 { font-size:clamp(3rem,15vw,11rem); letter-spacing:-.07em; margin:.3em 0 }\nsmall { color:#ffc2ad; letter-spacing:.2em }'},
  ],
  "JavaScript": [
    {path:"index.html",content:'<main><h1>Counter</h1><button id="count">0</button></main>\n<script src="app.js"></script>'},
    {path:"app.js",content:'const button = document.querySelector("#count");\nlet count = 0;\nbutton.onclick = () => { button.textContent = String(++count); };'},
    {path:"styles.css",content:"body { background:#102024; color:white; text-align:center; font:20px system-ui }\nbutton { background:#98efd0; border:none; border-radius:24px; padding:24px; font-size:36px }"},
  ],
  "TypeScript": [{path:"src/main.ts",content:'type Item = { name: string; price: number };\n\nexport function total(items: Item[]): number {\n  return items.reduce((sum, item) => sum + item.price, 0);\n}\n'}],
  "React TSX": [{path:"src/App.tsx",content:'import { useState } from "react";\n\nexport default function App() {\n  const [count,setCount] = useState(0);\n  return <button onClick={() => setCount(count + 1)}>{count}</button>;\n}\n'}],
  "Markdown": [{path:"README.md",content:"# Project\n\n## Overview\n\nWrite a short description.\n\n## Tasks\n\n- [ ] First release\n"}],
  "JSON": [{path:"data.json",content:'{\n  "title": "Aurora",\n  "items": []\n}'}],
};

export function useForgeLibrary(key:string, files:ForgeFile[], load:(files:ForgeFile[])=>void) {
  const [session] = useState(() => {
    try {
      const raw = JSON.parse(sessionStorage.getItem(key+":meta") ?? "null");
      if (raw && typeof raw.name==="string" && Array.isArray(raw.history) && typeof raw.id==="string" && typeof raw.version==="string") {
        return raw as {id:string;version:string;name:string;history:Turn[];dirty:boolean};
      }
    } catch { /* private mode */ }
    return {id:"",version:"",name:"Forge",history:[] as Turn[],dirty:JSON.stringify(files)!==JSON.stringify(FORGE_SEED)};
  });
  const [name,setName] = useState(session.name);
  const [history,setHistory] = useState(session.history);
  const [entries,setEntries] = useState<Entry[]>([]);
  const [more,setMore] = useState(false);
  const [loading,setLoading] = useState(false);
  const [listError,setListError] = useState(false);
  const [status,setStatus] = useState<"saved"|"saving"|"error"|"full"|"conflict"|"draft">(session.id ? "saved" : "draft");
  const ref = useRef({id:session.id,version:session.version});
  const body = JSON.stringify({name,files,history});
  const saved = useRef(session.dirty ? "" : body);
  const queue = useRef(Promise.resolve(true));
  const persist = useCallback((raw:string,dirty:boolean) => {
    try {
      const book:Book = JSON.parse(raw);
      sessionStorage.setItem(key,JSON.stringify(book.files));
      sessionStorage.setItem(key+":meta",JSON.stringify({...ref.current,name:book.name,history:book.history,dirty}));
    } catch { /* Disk can still be used */ }
  },[key]);
  const latest = useRef(body);
  const flush = useCallback((force=false,copy=false) => {
    queue.current = queue.current.then(async () => {
      const raw = latest.current;
      if (!force && raw===saved.current) return true;
      setStatus("saving");
      try {
        const result = await forgeDisk({data:{op:"save",body:raw,...(copy ? {id:"",version:""} : ref.current)}});
        if (result.op !== "saved") {
          setStatus(result.op === "full" ? "full" : result.op === "conflict" ? "conflict" : "error");
          return false;
        }
        ref.current = {id:result.id,version:result.version};
        saved.current = raw;
        persist(latest.current,raw!==latest.current);
        setStatus(raw===latest.current ? "saved" : "saving");
        return true;
      } catch { setStatus("error"); return false; }
    });
    return queue.current;
  },[persist]);

  useEffect(() => {
    latest.current = body;
    persist(body,body!==saved.current);
    if (body===saved.current) return;
    setStatus("saving");
    const timer = setTimeout(() => void flush(),900);
    return () => clearTimeout(timer);
  },[body,flush,persist]);

  async function list(offset=0) {
    setListError(false);
    try {
      const result = await forgeDisk({data:{op:"list",offset}});
      if (result.op !== "list") throw new Error();
      setEntries(old => offset ? [...old,...result.rows] : [...result.rows]);
      setMore(result.more);
    } catch { setListError(true); }
  }

  async function switchTo(template:string|null,id="",imported?:ForgeFile[]) {
    setLoading(true);
    try {
      if (!await flush()) return;
      let next:Book;
      if (template) {
        next = {name:template,files:imported ?? starters[template],history:[]};
        ref.current = {id:"",version:""};
        saved.current = "";
        setStatus("saving");
      } else {
        const result = await forgeDisk({data:{op:"open",id}});
        if (result.op !== "open") throw new Error();
        const raw = JSON.parse(result.body);
        const checked = readForgeFiles(raw.files);
        if (!checked) throw new Error();
        next = {name:raw.name,files:checked,history:raw.history};
        ref.current = {id,version:result.version};
        saved.current = JSON.stringify(next);
        setStatus("saved");
      }
      latest.current = JSON.stringify(next);
      persist(latest.current,Boolean(template));
      setName(next.name);
      setHistory(next.history);
      load(next.files);
      if (template) void flush();
    } catch { setListError(true); } finally { setLoading(false); }
  }
  return {name,setName,history,setHistory,entries,more,list,listError,loading,status,flush,switchTo};
}
