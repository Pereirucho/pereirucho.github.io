const C='belisco-v33',F=['./','index.html','app.css','config.js','purify.js','copias.js','receber.js','novo.js','resumo.js','app.js','pro.js','manifest.webmanifest','icon.svg'];
self.addEventListener('install',e=>e.waitUntil(caches.open(C).then(c=>c.addAll(F)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==C).map(x=>caches.delete(x)))).then(()=>self.clients.claim())));
// "Compartilhar" de outro app: guarda no banco do Belisco e abre o app, que pergunta o destino (receber.js)
const db=()=>new Promise((ok,no)=>{const r=indexedDB.open('fos-notas',1);r.onupgradeneeded=()=>r.result.createObjectStore('kv');r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});
async function receber(req){
  try{
    const f=await req.formData(),s=k=>String(f.get(k)||'').slice(0,100000),files=f.getAll('files').filter(x=>x&&x.size);
    if(files.some(x=>x.size>25*1048576)||files.length>30)throw 0;
    const o={title:s('title').slice(0,300),text:s('text'),url:s('url').slice(0,4000),files:files.map(x=>({name:x.name,type:x.type,blob:x}))};
    if(o.title||o.text||o.url||files.length){const d=await db();await new Promise((ok,no)=>{const t=d.transaction('kv','readwrite');t.objectStore('kv').put(o,'share:'+Date.now()+'-'+Math.random().toString(36).slice(2,6));t.oncomplete=ok;t.onerror=()=>no(t.error)});d.close()}
    return Response.redirect('./?recebido=1',303);
  }catch(e){return Response.redirect('./?recebido=erro',303)}
}
self.addEventListener('fetch',e=>{
  const u=new URL(e.request.url);
  if(e.request.method==='POST'&&u.origin===location.origin&&u.pathname.endsWith('/receber')){e.respondWith(receber(e.request));return}
  // so o proprio app e as bibliotecas fixas ficam guardados para uso sem internet; respostas do Google/OneDrive/IA nunca
  if(e.request.method!=='GET'||!(u.origin===location.origin||u.origin==='https://cdn.jsdelivr.net'))return;
  e.respondWith(fetch(e.request,{cache:'no-cache'}).then(r=>{if(r.ok){const c=r.clone();caches.open(C).then(x=>x.put(e.request,c))}return r}).catch(()=>caches.match(e.request).then(r=>r||caches.match(e.request,{ignoreSearch:u.origin===location.origin}))));
});
