'use strict';
const T={
en:{title:'Free AI',chat:'Chat',search:'Web search',image:'Images',d3:'3D designer',appmk:'App maker',send:'Send',clear:'Clear chat',make:'Create',copy:'Copy code',download:'Download',
chatPh:'Ask anything…',searchPh:'Search the web…',imgPh:'Describe the picture…',d3Ph:'Describe a 3D scene, e.g. a golden spinning temple',appPh:'Describe an app, e.g. a rent tracker with totals',
busy:'Working…',limit:'The free service is busy or rate-limited right now. Please wait a few seconds and retry.',retry:'Retry',fail:'Something went wrong.',summary:'AI summary',sources:'Sources',none:'No results found.',copied:'Copied!',saveImg:'Download image',ready:'Done. Drag to orbit, pinch to zoom.',appReady:'Done. Preview below.',
sys:'You are a helpful, accurate assistant. Reply in the same language the user writes in.'},
pa:{title:'ਮੁਫ਼ਤ AI',chat:'ਗੱਲਬਾਤ',search:'ਵੈੱਬ ਖੋਜ',image:'ਤਸਵੀਰਾਂ',d3:'3D ਡਿਜ਼ਾਈਨ',appmk:'ਐਪ ਬਣਾਓ',send:'ਭੇਜੋ',clear:'ਗੱਲਬਾਤ ਮਿਟਾਓ',make:'ਬਣਾਓ',copy:'ਕੋਡ ਕਾਪੀ',download:'ਡਾਊਨਲੋਡ',
chatPh:'ਕੁਝ ਵੀ ਪੁੱਛੋ…',searchPh:'ਵੈੱਬ ਤੇ ਖੋਜੋ…',imgPh:'ਤਸਵੀਰ ਦਾ ਵੇਰਵਾ ਲਿਖੋ…',d3Ph:'3D ਦ੍ਰਿਸ਼ ਦੱਸੋ, ਜਿਵੇਂ ਘੁੰਮਦਾ ਸੁਨਹਿਰੀ ਮੰਦਰ',appPh:'ਐਪ ਦੱਸੋ, ਜਿਵੇਂ ਕਿਰਾਏ ਦਾ ਹਿਸਾਬ ਰੱਖਣ ਵਾਲੀ ਐਪ',
busy:'ਕੰਮ ਚੱਲ ਰਿਹਾ ਹੈ…',limit:'ਮੁਫ਼ਤ ਸੇਵਾ ਇਸ ਵੇਲੇ ਰੁੱਝੀ ਹੋਈ ਹੈ ਜਾਂ ਹੱਦ ਪਹੁੰਚ ਗਈ ਹੈ। ਕੁਝ ਸਕਿੰਟ ਰੁਕ ਕੇ ਦੁਬਾਰਾ ਕੋਸ਼ਿਸ਼ ਕਰੋ।',retry:'ਦੁਬਾਰਾ ਕੋਸ਼ਿਸ਼',fail:'ਕੁਝ ਗਲਤ ਹੋ ਗਿਆ।',summary:'AI ਸਾਰ',sources:'ਸਰੋਤ',none:'ਕੋਈ ਨਤੀਜਾ ਨਹੀਂ ਮਿਲਿਆ।',copied:'ਕਾਪੀ ਹੋ ਗਿਆ!',saveImg:'ਤਸਵੀਰ ਡਾਊਨਲੋਡ ਕਰੋ',ready:'ਤਿਆਰ। ਘੁਮਾਉਣ ਲਈ ਖਿੱਚੋ, ਵੱਡਾ ਕਰਨ ਲਈ ਚੁੰਡੀ ਭਰੋ।',appReady:'ਤਿਆਰ। ਹੇਠਾਂ ਝਲਕ ਵੇਖੋ।',
sys:'ਤੁਸੀਂ ਇੱਕ ਮਦਦਗਾਰ ਅਤੇ ਸਹੀ ਸਹਾਇਕ ਹੋ। ਉਪਭੋਗਤਾ ਜਿਸ ਭਾਸ਼ਾ ਵਿੱਚ ਲਿਖੇ, ਉਸੇ ਵਿੱਚ ਜਵਾਬ ਦਿਓ।'}};
const TABS=[['chat','chat'],['search','search'],['image','image'],['d3','d3'],['appmk','appmk']];
let lang=localStorage.getItem('lang')||'pa',cur=localStorage.getItem('tab')||'chat';
const $=id=>document.getElementById(id),t=k=>T[lang][k]||k;
function esc(s){return String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]))}
function applyLang(){document.documentElement.lang=lang;
 document.querySelectorAll('[data-i]').forEach(e=>e.textContent=t(e.dataset.i));
 document.querySelectorAll('[data-p]').forEach(e=>e.placeholder=t(e.dataset.p));
 $('tabs').innerHTML=TABS.map(([id,k])=>`<button data-t="${id}" class="${id===cur?'on':''}">${t(k)}</button>`).join('');
 $('tabs').querySelectorAll('button').forEach(b=>b.onclick=()=>{cur=b.dataset.t;localStorage.setItem('tab',cur);applyLang()});
 document.querySelectorAll('.pane').forEach(p=>p.classList.toggle('on',p.id===cur));}
$('langBtn').onclick=()=>{lang=lang==='pa'?'en':'pa';localStorage.setItem('lang',lang);applyLang();renderChat()};

// ---- Pollinations text (keyless, free)
async function ai(messages,opts={}){
 const r=await fetch('https://text.pollinations.ai/openai',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({model:'openai',messages,private:true})});
 if(!r.ok){const e=new Error('http '+r.status);e.status=r.status;throw e}
 const j=await r.json();const c=j.choices&&j.choices[0]&&j.choices[0].message&&j.choices[0].message.content;
 if(!c)throw new Error('empty');return c;}
function showErr(box,e,retry){const lim=!e.status||e.status===429||e.status>=500||e.status===402;
 const d=document.createElement('div');d.className='err';d.textContent=lim?t('limit'):t('fail')+' ('+e.message+')';
 const b=document.createElement('button');b.className='btn';b.textContent=t('retry');b.onclick=()=>{d.remove();retry()};d.appendChild(b);box.appendChild(d);box.scrollTop=box.scrollHeight;}
async function withRetry(fn,n=2){for(let i=0;;i++){try{return await fn()}catch(e){if(i>=n||(e.status&&e.status<429&&e.status!==408))throw e;await new Promise(r=>setTimeout(r,1500*(i+1)))}}}
function stripCode(s){const m=s.match(/```(?:\w+)?\n([\s\S]*?)```/);return (m?m[1]:s).trim()}

// ---- Chat
let hist=JSON.parse(localStorage.getItem('chat')||'[]');
function renderChat(){const l=$('chatLog');l.innerHTML=hist.map(m=>`<div class="msg ${m.role==='user'?'u':'a'}">${esc(m.content)}</div>`).join('');l.scrollTop=l.scrollHeight}
async function sendChat(){const q=$('chatIn').value.trim();if(!q)return;
 if(!hist.length||hist[hist.length-1].role!=='user'||hist[hist.length-1].content!==q){hist.push({role:'user',content:q});}
 $('chatIn').value='';save();renderChat();await runChat();}
async function runChat(){const l=$('chatLog');$('chatSend').disabled=true;
 const w=document.createElement('div');w.className='msg a spin';w.textContent=t('busy');l.appendChild(w);l.scrollTop=l.scrollHeight;
 try{const a=await withRetry(()=>ai([{role:'system',content:t('sys')},...hist.slice(-20)]));hist.push({role:'assistant',content:a});save();renderChat()}
 catch(e){w.remove();showErr(l,e,runChat)}finally{$('chatSend').disabled=false}}
function save(){localStorage.setItem('chat',JSON.stringify(hist.slice(-60)))}
$('chatSend').onclick=sendChat;$('chatClear').onclick=()=>{hist=[];save();renderChat()};
$('chatIn').addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();sendChat()}});

// ---- Web search: Wikipedia + DuckDuckGo instant answer + AI summary
async function wiki(host,q){const u=`https://${host}/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(q)}&gsrlimit=6&prop=extracts|info&exintro=1&explaintext=1&exchars=400&inprop=url&format=json&origin=*`;
 const r=await fetch(u);if(!r.ok)throw new Error('wiki '+r.status);const j=await r.json();
 return Object.values((j.query&&j.query.pages)||{}).sort((a,b)=>a.index-b.index).map(p=>({title:p.title,url:p.fullurl,text:p.extract||''}))}
async function ddg(q){try{const r=await fetch(`https://api.duckduckgo.com/?q=${encodeURIComponent(q)}&format=json&no_html=1&skip_disambig=1&origin=*`);const t=await r.text();if(!t)return null;const j=JSON.parse(t);
 return j.AbstractText?{title:j.Heading||'DuckDuckGo',url:j.AbstractURL,text:j.AbstractText}:null}catch(e){return null}}
async function doSearch(){const q=$('qIn').value.trim();if(!q)return;const o=$('qOut');$('qGo').disabled=true;o.innerHTML=`<div class="spin">${t('busy')}</div>`;
 try{const jobs=[wiki('en.wikipedia.org',q),ddg(q)];if(lang==='pa'||/[\u0A00-\u0A7F]/.test(q))jobs.push(wiki('pa.wikipedia.org',q).catch(()=>[]));
  const [a,d,p]=await Promise.all(jobs.map(j=>j.catch(e=>e.message&&/wiki/.test(e.message)?Promise.reject(e):null)));
  const hits=[...(d?[d]:[]),...(a||[]),...(p||[])];
  if(!hits.length){o.innerHTML=`<p>${t('none')}</p>`;return}
  o.innerHTML=`<div class="sum spin" id="sumBox">${t('busy')}</div><h4>${t('sources')}</h4>`+hits.map(h=>`<div class="hit"><a href="${esc(h.url||'#')}" target="_blank" rel="noopener">${esc(h.title)}</a><p>${esc(h.text.slice(0,300))}</p></div>`).join('');
  const ctx=hits.map((h,i)=>`[${i+1}] ${h.title}: ${h.text}`).join('\n');
  const sb=$('sumBox');
  try{const s=await withRetry(()=>ai([{role:'system',content:t('sys')+' Answer using the sources; cite [n]. Be concise.'},{role:'user',content:`Question: ${q}\n\nSources:\n${ctx}`}]));sb.className='sum';sb.innerHTML=`<b>${t('summary')}</b>\n${esc(s)}`}
  catch(e){sb.remove();showErr(o,e,doSearch)}
 }catch(e){o.innerHTML='';showErr(o,e,doSearch)}finally{$('qGo').disabled=false}}
$('qGo').onclick=doSearch;$('qIn').addEventListener('keydown',e=>{if(e.key==='Enter')doSearch()});

// ---- Image generator
function doImage(){const p=$('imPrompt').value.trim();if(!p)return;const [w,h]=$('imSize').value.split('x');const o=$('imOut');
 const url=`https://image.pollinations.ai/prompt/${encodeURIComponent(p)}?width=${w}&height=${h}&nologo=true&private=true&seed=${Math.floor(Math.random()*1e6)}`;
 o.innerHTML=`<div class="spin">${t('busy')}</div>`;$('imGo').disabled=true;
 const img=new Image();img.alt=p;
 img.onload=()=>{o.innerHTML='';o.appendChild(img);const b=document.createElement('button');b.className='btn';b.textContent=t('saveImg');
  b.onclick=async()=>{try{const bl=await (await fetch(url)).blob();dl(bl,'image.jpg')}catch(e){window.open(url,'_blank')}};o.appendChild(b);$('imGo').disabled=false};
 img.onerror=()=>{o.innerHTML='';showErr(o,{},doImage);$('imGo').disabled=false};img.src=url;}
$('imGo').onclick=doImage;$('imPrompt').addEventListener('keydown',e=>{if(e.key==='Enter')doImage()});
function dl(blob,name){const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},1000)}

// ---- 3D designer: AI writes JS body, wrapped in three.js page w/ OrbitControls
function wrap3d(code){return `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;height:100%;overflow:hidden;background:#07080c}canvas{display:block;touch-action:none}#e{position:fixed;top:8px;left:8px;color:#f0c27a;font:14px sans-serif}</style>
<script type="importmap">{"imports":{"three":"https://unpkg.com/three@0.160.0/build/three.module.js","three/addons/":"https://unpkg.com/three@0.160.0/examples/jsm/"}}<\/script></head><body><div id="e"></div>
<script type="module">
import * as THREE from 'three';import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
try{
const scene=new THREE.Scene();scene.background=new THREE.Color(0x07080c);
const camera=new THREE.PerspectiveCamera(60,innerWidth/innerHeight,0.1,2000);camera.position.set(4,3,6);
const renderer=new THREE.WebGLRenderer({antialias:true});renderer.setPixelRatio(Math.min(devicePixelRatio,2));renderer.setSize(innerWidth,innerHeight);document.body.appendChild(renderer.domElement);
const controls=new OrbitControls(camera,renderer.domElement);controls.enableDamping=true;
scene.add(new THREE.AmbientLight(0xffffff,0.6));const dl=new THREE.DirectionalLight(0xffffff,1.2);dl.position.set(5,10,7);scene.add(dl);
let update=null;
${code}
addEventListener('resize',()=>{camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();renderer.setSize(innerWidth,innerHeight)});
const clock=new THREE.Clock();(function loop(){requestAnimationFrame(loop);if(typeof update==='function')update(clock.getElapsedTime(),clock.getDelta());controls.update();renderer.render(scene,camera)})();
}catch(err){document.getElementById('e').textContent='Error: '+err.message}
<\/script></body></html>`}
async function do3d(){const p=$('d3Prompt').value.trim();if(!p)return;const o=$('d3Msg');o.innerHTML=`<div class="spin">${t('busy')}</div>`;$('d3Go').disabled=true;
 const sys=`You write JavaScript for a three.js (r160) scene. Output ONLY JavaScript code, no markdown, no explanations. The variables THREE, scene, camera, renderer, controls already exist (do NOT redeclare or import them; do not create renderer/camera/controls). Add meshes with nice MeshStandardMaterial colours (warm gold, ivory, deep navy; avoid purple/neon) to the scene, optionally add lights. For animation assign a function: update = (time) => {...}. Build the object from primitives/groups so it looks detailed. Use no external assets or textures.`;
 try{const c=await withRetry(()=>ai([{role:'system',content:sys},{role:'user',content:p}]));
  $('d3Frame').srcdoc=wrap3d(stripCode(c).replace(/^\s*import .*$/gm,''));o.innerHTML=esc(t('ready'))}
 catch(e){o.innerHTML='';showErr(o,e,do3d)}finally{$('d3Go').disabled=false}}
$('d3Go').onclick=do3d;$('d3Prompt').addEventListener('keydown',e=>{if(e.key==='Enter')do3d()});

// ---- App maker
let appCode='';
async function doApp(){const p=$('apPrompt').value.trim();if(!p)return;const o=$('apMsg');o.innerHTML=`<div class="spin">${t('busy')}</div>`;$('apGo').disabled=true;
 const sys=`You are an expert front-end developer. Output ONLY one complete self-contained HTML file (inline CSS and JS, no external libraries or network calls, may use localStorage), no explanations. Touch-friendly, responsive, dark calm style: background #07080c, deep navy panels, ivory text #f3ead6, amber/gold accents #e0a93e; no purple or neon. If the user writes in Punjabi, use Gurmukhi script for the UI.`;
 try{const c=await withRetry(()=>ai([{role:'system',content:sys},{role:'user',content:p}]));
  appCode=stripCode(c);$('apFrame').srcdoc=appCode;o.innerHTML=esc(t('appReady'))}
 catch(e){o.innerHTML='';showErr(o,e,doApp)}finally{$('apGo').disabled=false}}
$('apGo').onclick=doApp;$('apPrompt').addEventListener('keydown',e=>{if(e.key==='Enter')doApp()});
$('apCopy').onclick=async()=>{if(!appCode)return;try{await navigator.clipboard.writeText(appCode);$('apMsg').textContent=t('copied')}catch(e){const ta=document.createElement('textarea');ta.value=appCode;document.body.appendChild(ta);ta.select();document.execCommand('copy');ta.remove();$('apMsg').textContent=t('copied')}};
$('apDl').onclick=()=>{if(appCode)dl(new Blob([appCode],{type:'text/html'}),'my-app.html')};

applyLang();renderChat();
if('serviceWorker' in navigator)addEventListener('load',()=>navigator.serviceWorker.register('service-worker.js').catch(()=>{}));
