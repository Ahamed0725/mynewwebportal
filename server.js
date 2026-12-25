const express=require('express'),{Pool}=require('pg'),crypto=require('crypto'),fs=require('fs'),path=require('path');
const app=express();app.use(express.json({limit:'2mb'}));
const DB=process.env.DATABASE_URL;
const pool=new Pool({connectionString:DB,ssl:DB&&!/localhost|127\.0\.0\.1/.test(DB)?{rejectUnauthorized:false}:false});
const q=(s,a)=>pool.query(s,a).then(r=>r.rows);
const SECRET=process.env.SECRET||'change-this-secret';
const hash=p=>{const s=crypto.randomBytes(16).toString('hex');return s+':'+crypto.scryptSync(p,s,32).toString('hex')};
const check=(p,h)=>{const[s,k]=(h||'').split(':');if(!k)return false;return crypto.timingSafeEqual(crypto.scryptSync(p,s,32),Buffer.from(k,'hex'))};
const hm=b=>crypto.createHmac('sha256',SECRET).update(b).digest('base64url');
const sign=o=>{const b=Buffer.from(JSON.stringify(o)).toString('base64url');return b+'.'+hm(b)};
const verify=t=>{try{const[b,s]=t.split('.');if(s!==hm(b))return null;const o=JSON.parse(Buffer.from(b,'base64url'));return o.exp>Date.now()?o:null}catch{return null}};
const kvGet=async(k,d)=>{const r=await q('select v from kv where k=$1',[k]);return r[0]?r[0].v:d};
const kvSet=(k,v)=>q('insert into kv(k,v) values($1,$2) on conflict(k) do update set v=$2',[k,JSON.stringify(v)]);
const slugify=s=>s.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'post';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const wrap=f=>(req,res)=>f(req,res).catch(e=>{console.error(e);res.status(500).json({error:e.code==='23505'?'Already exists':'Server error'})});
const tries={};const limited=(k)=>{const t=tries[k]=(tries[k]||[]).filter(x=>Date.now()-x<9e5);t.push(Date.now());return t.length>10};

app.use((req,res,next)=>{const m=/(?:^|; )s=([^;]+)/.exec(req.headers.cookie||'');req.me=m?verify(m[1]):null;next()});
const needUser=(req,res,next)=>req.me&&req.me.r==='user'?next():res.status(401).json({error:'Please log in'});
const needAdmin=(req,res,next)=>req.me&&req.me.r==='admin'?next():res.status(403).json({error:'Admin only'});
const setCookie=(res,o)=>res.setHeader('Set-Cookie',`s=${sign({...o,exp:Date.now()+6048e5})}; HttpOnly; Path=/; SameSite=Lax; Max-Age=604800${process.env.NODE_ENV==='production'?'; Secure':''}`);

async function init(){
 await q(`create table if not exists users(id serial primary key,uid text unique,name text,institution text,role text,email text unique,whatsapp text,extra jsonb default '{}',pass text,new_pass text,status text default 'pending',created timestamptz default now())`);
 await q('create sequence if not exists uid_seq');
 await q(`create table if not exists posts(id serial primary key,kind text,title text,slug text unique,category text,summary text,body text,cover text,link text,seo_title text,seo_desc text,published bool default true,created timestamptz default now())`);
 await q(`create table if not exists comments(id serial primary key,post_id int references posts(id) on delete cascade,user_id int references users(id) on delete cascade,body text,created timestamptz default now())`);
 await q(`create table if not exists messages(id serial primary key,user_id int references users(id) on delete cascade,from_admin bool,body text,seen bool default false,created timestamptz default now())`);
 await q('create table if not exists kv(k text primary key,v jsonb)');
 if(!await kvGet('admin'))await kvSet('admin',{user:process.env.ADMIN_USER||'admin',pass:hash(process.env.ADMIN_PASSWORD||'Kazi@Admin2026')});
 if(!await kvGet('site'))await kvSet('site',{title:'Kazi Ishtiak Ahamed',tagline:'Researcher • Developer • Writer',description:'Personal portfolio of Kazi Ishtiak Ahamed: articles, projects and research papers.',keywords:'Kazi Ishtiak Ahamed, portfolio, research, projects',ogImage:'',footer:'© Kazi Ishtiak Ahamed'});
 if(!await kvGet('fields'))await kvSet('fields',[]);
 if(!await kvGet('page:about'))await kvSet('page:about',{title:'About Me',body:'<p>Hello! I am <b>Kazi Ishtiak Ahamed</b>. Edit this page from the admin panel.</p>'});
 if(!await kvGet('page:contact'))await kvSet('page:contact',{title:'Contact',body:'<p>Log in to message me directly.</p>'});
}

// ---------- public ----------
app.get('/api/site',wrap(async(req,res)=>{
 const cats=await q("select kind,category,count(*)::int n from posts where published group by 1,2 order by 2");
 res.json({site:await kvGet('site'),fields:await kvGet('fields',[]),about:await kvGet('page:about'),contact:await kvGet('page:contact'),cats})}));
app.get('/api/posts',wrap(async(req,res)=>{
 const{kind,cat,q:s}=req.query;const w=['published'],a=[];
 if(kind){a.push(kind);w.push('kind=$'+a.length)}
 if(cat){a.push(cat);w.push('category=$'+a.length)}
 if(s){a.push('%'+s+'%');w.push(`(title ilike $${a.length} or summary ilike $${a.length})`)}
 res.json(await q(`select id,kind,title,slug,category,summary,cover,link,created,length(body) len from posts where ${w.join(' and ')} order by created desc limit 100`,a))}));
app.get('/api/posts/:slug',wrap(async(req,res)=>{
 const[p]=await q('select * from posts where slug=$1 and published',[req.params.slug]);if(!p)return res.status(404).json({error:'Not found'});
 p.comments=await q('select c.id,c.body,c.created,u.name,u.institution from comments c join users u on u.id=c.user_id where post_id=$1 order by c.created',[p.id]);res.json(p)}));
app.post('/api/signup',wrap(async(req,res)=>{
 const b=req.body||{};if(limited('su'+req.ip))return res.status(429).json({error:'Too many attempts'});
 if(!b.name||!b.institution||!b.role||!/^\S+@\S+\.\S+$/.test(b.email||'')||(b.password||'').length<6)return res.status(400).json({error:'Fill all required fields (password min 6 chars)'});
 await q('insert into users(name,institution,role,email,whatsapp,extra,pass) values($1,$2,$3,$4,$5,$6,$7)',[b.name,b.institution,b.role,b.email.toLowerCase(),b.whatsapp||'',JSON.stringify(b.extra||{}),hash(b.password)]);
 res.json({ok:true,message:'Account request sent. You can log in after the admin approves it.'})}));
app.post('/api/login',wrap(async(req,res)=>{
 const{id,password}=req.body||{};if(limited('li'+req.ip))return res.status(429).json({error:'Too many attempts, try later'});
 const ad=await kvGet('admin');
 if(id===ad.user&&check(password,ad.pass)){setCookie(res,{r:'admin'});return res.json({role:'admin'})}
 const[u]=await q('select * from users where email=$1',[String(id||'').toLowerCase()]);
 if(!u||!check(password,u.pass))return res.status(401).json({error:'Wrong email or password'});
 if(u.status!=='approved')return res.status(403).json({error:u.status==='pending'?'Your account is awaiting admin approval':'Account rejected'});
 setCookie(res,{r:'user',id:u.id});res.json({role:'user'})}));
app.post('/api/logout',(req,res)=>{res.setHeader('Set-Cookie','s=; Path=/; Max-Age=0');res.json({ok:true})});
app.get('/api/me',wrap(async(req,res)=>{
 if(!req.me)return res.json(null);if(req.me.r==='admin')return res.json({role:'admin'});
 const[u]=await q('select uid,name,institution,role,email from users where id=$1',[req.me.id]);res.json(u?{role:'user',...u}:null)}));
app.post('/api/forgot',wrap(async(req,res)=>{
 const{email,password}=req.body||{};if((password||'').length<6)return res.status(400).json({error:'Password min 6 chars'});
 await q("update users set new_pass=$2 where email=$1 and status='approved'",[String(email||'').toLowerCase(),hash(password)]);
 res.json({ok:true,message:'If the account exists, your new password was sent for admin approval.'})}));
app.post('/api/comments',needUser,wrap(async(req,res)=>{
 const{post_id,body}=req.body||{};if(!body||body.length>2000)return res.status(400).json({error:'Invalid comment'});
 await q('insert into comments(post_id,user_id,body) values($1,$2,$3)',[post_id,req.me.id,body]);res.json({ok:true})}));
app.get('/api/my/messages',needUser,wrap(async(req,res)=>{
 await q('update messages set seen=true where user_id=$1 and from_admin',[req.me.id]);
 res.json(await q('select from_admin,body,created from messages where user_id=$1 order by created',[req.me.id]))}));
app.post('/api/my/messages',needUser,wrap(async(req,res)=>{
 if(!req.body.body)return res.status(400).json({error:'Empty'});
 await q('insert into messages(user_id,from_admin,body) values($1,false,$2)',[req.me.id,req.body.body]);res.json({ok:true})}));
app.get('/api/my/unread',needUser,wrap(async(req,res)=>res.json((await q('select count(*)::int n from messages where user_id=$1 and from_admin and not seen',[req.me.id]))[0])));

// ---------- admin ----------
const A='/api/admin',ad=express.Router();app.use(A,needAdmin,ad);
ad.get('/users',wrap(async(req,res)=>res.json(await q('select id,uid,name,institution,role,email,whatsapp,extra,status,(new_pass is not null) pw_request,created from users order by id desc'))));
ad.post('/users/:id/approve',wrap(async(req,res)=>{
 await q(`update users set status='approved',uid=coalesce(uid,lpad(nextval('uid_seq')::text,7,'0')) where id=$1`,[req.params.id]);res.json({ok:true})}));
ad.post('/users/:id/reject',wrap(async(req,res)=>{await q("update users set status='rejected' where id=$1",[req.params.id]);res.json({ok:true})}));
ad.post('/users/:id/approve-password',wrap(async(req,res)=>{await q('update users set pass=new_pass,new_pass=null where id=$1 and new_pass is not null',[req.params.id]);res.json({ok:true})}));
ad.post('/users/:id/deny-password',wrap(async(req,res)=>{await q('update users set new_pass=null where id=$1',[req.params.id]);res.json({ok:true})}));
ad.post('/users/:id/set-password',wrap(async(req,res)=>{if((req.body.password||'').length<6)return res.status(400).json({error:'Min 6 chars'});await q('update users set pass=$2 where id=$1',[req.params.id,hash(req.body.password)]);res.json({ok:true})}));
ad.delete('/users/:id',wrap(async(req,res)=>{await q('delete from users where id=$1',[req.params.id]);res.json({ok:true})}));
ad.get('/posts',wrap(async(req,res)=>res.json(await q('select * from posts order by created desc'))));
const pf=b=>[b.kind||'article',b.title,b.category||'General',b.summary||'',b.body||'',b.cover||'',b.link||'',b.seo_title||'',b.seo_desc||'',b.published!==false];
ad.post('/posts',wrap(async(req,res)=>{
 let s=slugify(req.body.title||''),n=s,i=1;while((await q('select 1 from posts where slug=$1',[n])).length)n=s+'-'+(++i);
 res.json((await q('insert into posts(kind,title,category,summary,body,cover,link,seo_title,seo_desc,published,slug) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning id',[...pf(req.body),n]))[0])}));
ad.put('/posts/:id',wrap(async(req,res)=>{await q('update posts set kind=$1,title=$2,category=$3,summary=$4,body=$5,cover=$6,link=$7,seo_title=$8,seo_desc=$9,published=$10 where id=$11',[...pf(req.body),req.params.id]);res.json({ok:true})}));
ad.delete('/posts/:id',wrap(async(req,res)=>{await q('delete from posts where id=$1',[req.params.id]);res.json({ok:true})}));
ad.get('/comments',wrap(async(req,res)=>res.json(await q('select c.id,c.body,c.created,u.name,u.uid,p.title from comments c join users u on u.id=c.user_id join posts p on p.id=c.post_id order by c.created desc limit 200'))));
ad.delete('/comments/:id',wrap(async(req,res)=>{await q('delete from comments where id=$1',[req.params.id]);res.json({ok:true})}));
ad.get('/messages',wrap(async(req,res)=>res.json(await q(`select u.id,u.uid,u.name,count(m.id) filter(where not m.from_admin and not m.seen)::int unread,max(m.created) last from users u left join messages m on m.user_id=u.id where u.status='approved' group by u.id order by last desc nulls last`))));
ad.get('/messages/:id',wrap(async(req,res)=>{await q('update messages set seen=true where user_id=$1 and not from_admin',[req.params.id]);res.json(await q('select id,from_admin,body,created from messages where user_id=$1 order by created',[req.params.id]))}));
ad.post('/messages/send',wrap(async(req,res)=>{
 const{to,body}=req.body;if(!body)return res.status(400).json({error:'Empty'});
 const ids=to==='all'?(await q("select id from users where status='approved'")).map(r=>r.id):to;
 for(const id of ids)await q('insert into messages(user_id,from_admin,body) values($1,true,$2)',[id,body]);res.json({sent:ids.length})}));
ad.get('/kv/:k',wrap(async(req,res)=>res.json(await kvGet(req.params.k,null))));
ad.put('/kv/:k',wrap(async(req,res)=>{if(!/^(site|fields|page:[a-z0-9-]+)$/.test(req.params.k))return res.status(400).json({error:'Bad key'});await kvSet(req.params.k,req.body);res.json({ok:true})}));
ad.put('/credentials',wrap(async(req,res)=>{const cur=await kvGet('admin');const{current,user,password}=req.body;
 if(!check(current,cur.pass))return res.status(400).json({error:'Current password wrong'});if((password||'').length<8)return res.status(400).json({error:'New password min 8 chars'});
 await kvSet('admin',{user:user||cur.user,pass:hash(password)});res.json({ok:true})}));
ad.get('/stats',wrap(async(req,res)=>res.json((await q(`select (select count(*) from users where status='pending')::int pending,(select count(*) from users where status='approved')::int users,(select count(*) from posts)::int posts,(select count(*) from comments)::int comments,(select count(*) from messages where not from_admin and not seen)::int unread,(select count(*) from users where new_pass is not null)::int pwreq`))[0])));

// ---------- pages, SEO ----------
const tpl=fs.readFileSync(path.join(__dirname,'public/index.html'),'utf8');
app.use(express.static(path.join(__dirname,'public'),{index:false}));
app.get('/admin',(req,res)=>res.sendFile(path.join(__dirname,'public/admin.html')));
app.get('/robots.txt',(req,res)=>res.type('text').send(`User-agent: *\nDisallow: /admin\nSitemap: ${req.protocol}://${req.get('host')}/sitemap.xml`));
app.get('/sitemap.xml',wrap(async(req,res)=>{const b=`${req.protocol}://${req.get('host')}`;const ps=await q('select slug,created from posts where published');
 res.type('xml').send(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${['','/posts','/page/about'].map(u=>`<url><loc>${b}${u}</loc></url>`).join('')}${ps.map(p=>`<url><loc>${b}/p/${p.slug}</loc><lastmod>${new Date(p.created).toISOString()}</lastmod></url>`).join('')}</urlset>`)}));
app.get('*',wrap(async(req,res)=>{
 if(req.path.startsWith('/api'))return res.status(404).json({error:'Not found'});
 const s=await kvGet('site',{});let t=s.title,d=s.description,img=s.ogImage||'';const m=/^\/p\/([^/]+)/.exec(req.path);
 if(m){const[p]=await q('select title,seo_title,seo_desc,summary,cover from posts where slug=$1 and published',[m[1]]);if(p){t=(p.seo_title||p.title)+' | '+s.title;d=p.seo_desc||p.summary||d;img=p.cover||img}}
 const url=`${req.protocol}://${req.get('host')}${req.path}`;
 const meta=`<title>${esc(t)}</title><meta name="description" content="${esc(d)}"><meta name="keywords" content="${esc(s.keywords)}"><link rel="canonical" href="${esc(url)}"><meta property="og:title" content="${esc(t)}"><meta property="og:description" content="${esc(d)}"><meta property="og:url" content="${esc(url)}">${img?`<meta property="og:image" content="${esc(img)}">`:''}<meta name="twitter:card" content="summary_large_image">`;
 res.send(tpl.replace('<!--META-->',meta))}));
init().then(()=>app.listen(process.env.PORT||3000,()=>console.log('Running on port '+(process.env.PORT||3000)))).catch(e=>{console.error(e);process.exit(1)});
