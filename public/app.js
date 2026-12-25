const app=document.getElementById('app');let S={},me=null,unread=0;
const api=async(u,m='GET',b)=>{const r=await fetch('/api'+u,{method:m,headers:{'Content-Type':'application/json'},body:b?JSON.stringify(b):undefined});const j=await r.json().catch(()=>({}));if(!r.ok)throw new Error(j.error||'Error');return j};
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const D=d=>new Date(d).toLocaleDateString(undefined,{year:'numeric',month:'short',day:'numeric'});
const K={article:'Articles',project:'Projects',paper:'Research'};
document.documentElement.dataset.t=localStorage.t||(matchMedia('(prefers-color-scheme:dark)').matches?'dark':'light');
const go=u=>{history.pushState(0,'',u);route()};
document.addEventListener('click',e=>{const a=e.target.closest('a[data-l]');if(a){e.preventDefault();go(a.getAttribute('href'))}});
onpopstate=()=>route();
async function nav(){
 try{me=await api('/me');unread=me&&me.role==='user'?(await api('/my/unread')).n:0}catch{me=null}
 document.getElementById('nav').innerHTML=`<nav><div class="w"><b><a data-l href="/" style="color:inherit">${esc(S.site.title)}</a></b><a data-l href="/posts?kind=article">Articles</a><a data-l href="/posts?kind=project">Projects</a><a data-l href="/posts?kind=paper">Research</a><a data-l href="/page/about">About</a><a data-l href="/contact">Contact${unread?` (${unread})`:''}</a>${me?(me.role==='admin'?'<a href="/admin">Admin</a>':`<span class="mut">ID ${esc(me.uid)}</span>`)+'<a href="#" id="lo">Logout</a>':'<a data-l href="/login">Login / Sign up</a>'}<a href="#" id="th">◐</a></div></nav>`;
 document.getElementById('th').onclick=e=>{e.preventDefault();const t=document.documentElement.dataset.t==='dark'?'light':'dark';document.documentElement.dataset.t=localStorage.t=t};
 const lo=document.getElementById('lo');if(lo)lo.onclick=async e=>{e.preventDefault();await api('/logout','POST');go('/')};
 document.getElementById('ft').textContent=S.site.footer||'';
}
const cardH=p=>`<a data-l href="/p/${p.slug}" class="card" style="color:inherit">${p.cover?`<img src="${esc(p.cover)}" alt="">`:''}<div><span class="tag">${K[p.kind]||p.kind}</span><span class="tag" style="background:#64748b">${esc(p.category)}</span><h3>${esc(p.title)}</h3><p class="mut">${esc(p.summary)}</p><span class="mut">${D(p.created)} · ${Math.max(1,Math.round((p.len||0)/1100))} min read</span></div></a>`;
async function route(){
 if(!S.site)S=await api('/site');await nav();const p=location.pathname,qs=new URLSearchParams(location.search);scrollTo(0,0);
 if(p==='/')return home();if(p==='/posts')return list(qs);if(p.startsWith('/p/'))return post(p.slice(3));
 if(p==='/page/about')return page(S.about);if(p==='/contact')return contact();if(p==='/login')return login();
 app.innerHTML='<h2>Page not found</h2>';
}
async function home(){const ps=await api('/posts');app.innerHTML=`<div class="hero"><h1>${esc(S.site.title)}</h1><p>${esc(S.site.tagline)}</p></div><h2>Latest</h2><div class="grid">${ps.slice(0,9).map(cardH).join('')||'<p class="mut">Nothing published yet.</p>'}</div>`}
async function list(qs){const kind=qs.get('kind')||'',cat=qs.get('cat')||'',s=qs.get('q')||'';
 const ps=await api(`/posts?kind=${kind}&cat=${encodeURIComponent(cat)}&q=${encodeURIComponent(s)}`);
 const cats=[...new Set(S.cats.filter(c=>!kind||c.kind===kind).map(c=>c.category))];
 app.innerHTML=`<h1>${K[kind]||'All posts'}</h1><div class="bar"><input id="sq" placeholder="Search…" value="${esc(s)}"><select id="sc"><option value="">All categories</option>${cats.map(c=>`<option ${c===cat?'selected':''}>${esc(c)}</option>`).join('')}</select><button id="sg">Filter</button></div><div class="grid">${ps.map(cardH).join('')||'<p class="mut">No results.</p>'}</div>`;
 document.getElementById('sg').onclick=()=>go(`/posts?kind=${kind}&cat=${encodeURIComponent(document.getElementById('sc').value)}&q=${encodeURIComponent(document.getElementById('sq').value)}`)}
async function post(slug){let p;try{p=await api('/posts/'+slug)}catch{return app.innerHTML='<h2>Not found</h2>'}
 app.innerHTML=`<article class="art"><span class="tag">${K[p.kind]}</span><span class="tag" style="background:#64748b">${esc(p.category)}</span><h1>${esc(p.title)}</h1><p class="mut">${D(p.created)}</p>${p.link?`<p><a class="btn" href="${esc(p.link)}" target="_blank" rel="noopener">Open ${p.kind==='paper'?'paper / PDF':'project link'} ↗</a></p>`:''}${p.cover?`<img src="${esc(p.cover)}" alt="">`:''}<div>${p.body}</div></article><section><h3>Comments (${p.comments.length})</h3>${p.comments.map(c=>`<div class="cm"><b>${esc(c.name)}</b> <span class="mut">${esc(c.institution)} · ${D(c.created)}</span><div>${esc(c.body)}</div></div>`).join('')}${me&&me.role==='user'?`<form class="f" id="cf" style="max-width:none"><textarea id="cb" rows="3" placeholder="Write a comment…" required></textarea><div><button>Post comment</button> <span id="ce" class="err"></span></div></form>`:'<p class="mut">Please <a data-l href="/login">log in</a> to comment (account approval required).</p>'}</section>`;
 const f=document.getElementById('cf');if(f)f.onsubmit=async e=>{e.preventDefault();try{await api('/comments','POST',{post_id:p.id,body:document.getElementById('cb').value});post(slug)}catch(x){document.getElementById('ce').textContent=x.message}}}
function page(pg){app.innerHTML=`<div class="art"><h1>${esc(pg.title)}</h1>${pg.body}</div>`}
async function contact(){
 if(!me||me.role!=='user')return app.innerHTML=`<div class="art"><h1>${esc(S.contact.title)}</h1>${S.contact.body}<p><a class="btn" data-l href="/login">Log in to message me</a></p></div>`;
 const ms=await api('/my/messages');app.innerHTML=`<h1>Messages</h1><div id="ml">${ms.map(m=>`<div class="msg ${m.from_admin?'':'me'}">${esc(m.body)}<div class="mut" style="color:inherit;opacity:.7;font-size:12px">${D(m.created)}</div></div>`).join('')||'<p class="mut">No messages yet.</p>'}</div><form class="f" id="mf" style="max-width:none"><textarea id="mb" rows="3" placeholder="Write to ${esc(S.site.title)}…" required></textarea><div><button>Send</button></div></form>`;
 document.getElementById('mf').onsubmit=async e=>{e.preventDefault();await api('/my/messages','POST',{body:document.getElementById('mb').value});contact()}}
function login(){
 const ex=S.fields.map((f,i)=>`<input data-x="${esc(f)}" placeholder="${esc(f)}" required>`).join('');
 app.innerHTML=`<h1>Account</h1><div class="bar"><button class="s" data-m="in">Log in</button><button class="s" data-m="up">Sign up</button><button class="s" data-m="fp">Forgot password</button></div><div id="fm"></div>`;
 const F={in:`<form class="f"><input name="id" type="email" placeholder="Email" required><input name="password" type="password" placeholder="Password" required><button>Log in</button></form>`,
 up:`<form class="f"><input name="name" placeholder="Full name *" required><input name="institution" placeholder="Institution *" required><input name="role" placeholder="Role in institution *" required><input name="email" type="email" placeholder="Email *" required><input name="whatsapp" placeholder="WhatsApp (optional)">${ex}<input name="password" type="password" placeholder="Password (min 6) *" required><button>Request account</button></form>`,
 fp:`<form class="f"><input name="email" type="email" placeholder="Your account email" required><input name="password" type="password" placeholder="New password (min 6)" required><button>Submit for approval</button></form>`};
 const show=m=>{const fm=document.getElementById('fm');fm.innerHTML=F[m]+'<p id="st"></p>';const f=fm.querySelector('form');
  f.onsubmit=async e=>{e.preventDefault();const b=Object.fromEntries(new FormData(f)),st=document.getElementById('st');
   try{let r;if(m==='in'){await api('/login','POST',b);return go(location.search?'/':'/')}
    if(m==='up'){b.extra={};f.querySelectorAll('[data-x]').forEach(i=>b.extra[i.dataset.x]=i.value);r=await api('/signup','POST',b)}else r=await api('/forgot','POST',b);
    st.className='ok';st.textContent=r.message;f.reset()}catch(x){st.className='err';st.textContent=x.message}}};
 app.querySelectorAll('[data-m]').forEach(b=>b.onclick=()=>show(b.dataset.m));show('in')}
route();
