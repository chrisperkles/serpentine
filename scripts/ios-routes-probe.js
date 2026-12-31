// Goes into a test copy of the iOS app (scripts/ios-routes.sh), never into a release. __R__ becomes the route id.
// Loads the route, then moves a box the size of a rider along the whole of it and prints what touches the box.
// It draws what the GPU has, so it also sees merged and instanced models. The ground is measured, not drawn. Not covered: traffic and people.
// "Fast" leaves out what is more than 130 m from the camera: `nearOnly` and `__lite.eye` below undo that for the box.
if(!location.search)history.replaceState(null,'','/?ride=__R__&sim=1&nobt=1&go=1&at=100');
const L=m=>console.log('T '+Date.now()+' '+m);
addEventListener('error',e=>L('TERR '+e.message+' '+(e.filename||'')));addEventListener('unhandledrejection',e=>L('TREJ '+(e.reason&&(e.reason.stack||e.reason))));
let lastS='';setInterval(()=>{const t=(document.body.innerText||'').replace(/\s+/g,' ').slice(0,80);if(!/W\/kg/.test(t)&&t!==lastS){lastS=t;L('STAGE '+t)}},100);
let ready=0;const T0=Date.now();
const wait=setInterval(()=>{const e=window.engine;if(!e||!e.world||!/W\/kg/.test(document.body.innerText))return;if(!ready){ready=Date.now();L('READY after '+((ready-T0)/1000).toFixed(1));return}if(Date.now()-ready<9000)return;clearInterval(wait);
let f0=e.renderer.info.render.frame,t0=performance.now();setTimeout(()=>{L('INFO tris='+e.renderer.info.render.triangles+' geo='+e.renderer.info.memory.geometries+' tex='+e.renderer.info.memory.textures);sweep(e).catch(x=>L('TERR sweep '+x.stack))},1000)},300);

// the ground's own height against the road's, also under bridge decks (it was 1.1 m above the road in Rio)
function ground(e){const w=e.world,r=w.route,t=w.terrain;
const deck=t.deckAt;t.deckAt=()=>NaN;const seg=[];let nan=0;
for(let i=0;i<r.n;i++){const s=i*r.step;if(r.tunnels.some(([a,b])=>s>a-6&&s<b+6))continue;let m=-1e9;for(const o of[-3,-1.7,0,1.7,3]){const h=t.groundHeight(r.x[i]+Math.cos(r.heading[i])*o,r.z[i]+Math.sin(r.heading[i])*o);if(h!==h){nan++;continue}m=Math.max(m,h-r.ele[i])}
if(m>0.05){const l=seg[seg.length-1];if(l&&s-l[1]<=r.step*2){l[1]=s;l[2]=Math.max(l[2],m)}else seg.push([s,s,m])}}
t.deckAt=deck;L('GROUND nodata='+nan+' places='+seg.length);for(const q of seg.slice(0,40))L('HIT ground '+Math.round(q[0])+'-'+Math.round(q[1]+r.step)+' m up to '+q[2].toFixed(1)+' m above the road');}
async function sweep(e){ground(e);const w=e.world,r=w.route,R=e.renderer,sc=e.scene,KEYS=['trees','buildings','landmarks','roadside','props','tunnels','bridges','signs','square','shore'];
 const no=e.nearOnly;no.age=0;no.update([w.props,w.life],e.camera.position,1e9);no.update=()=>{};
 const RTC=e.composer.inputBuffer.constructor;let oc=null;sc.traverse(o=>{if(!oc&&o.isDirectionalLight)oc=o.shadow.camera.clone()});
 const p=w.rider.position,h0=w.index.nearest(p.x,p.z,20),i0=Math.max(0,Math.min(r.n-2,Math.round(h0.f))),H0=r.heading[i0];
 const lat=(p.x-r.x[i0])*Math.cos(H0)+(p.z-r.z[i0])*Math.sin(H0),dy=p.y-r.ele[i0];L('LANE lateral='+lat.toFixed(2)+' dy='+dy.toFixed(2)+' hw='+w.halfWidth);
 const T=16,CX=32,CY=16,N=CX*CY,rt=new RTC(T*CX,T*CY),buf=new Uint8Array(T*CX*T*CY*4);
 oc.left=-1.3;oc.right=1.3;oc.bottom=-0.7;oc.top=0.85;oc.near=0.01;oc.zoom=1;
 const D=4,st=Math.max(1,Math.round(D/r.step)),V=p.clone();
 const at=i=>{const j=Math.min(r.n-1,i+st),ha=r.heading[i],hb=r.heading[j],q=(k,h)=>[r.x[k]+Math.cos(h)*lat,r.ele[k]+1.35,r.z[k]+Math.sin(h)*lat],a=q(i,ha),b=q(j,hb);oc.position.set(...a);window.__lite.eye.set(...a);oc.up.set(0,1,0);oc.lookAt(V.set(...b));oc.far=Math.max(0.5,Math.hypot(b[0]-a[0],b[1]-a[1],b[2]-a[2]));oc.updateProjectionMatrix();oc.updateMatrixWorld(true)};
 const batch=list=>{const vis=sc.children.map(c=>c.visible),ob=sc.background,ss=R.shadowMap.autoUpdate,ac=R.autoClear,ca=R.getClearAlpha(),ort=R.getRenderTarget(),keep=new Set(KEYS.map(k=>w[k]).filter(Boolean));
  sc.children.forEach(c=>{if(!keep.has(c)&&!c.isLight)c.visible=false});const forced=[];for(const k of keep)k.traverse(o=>{if(!o.visible&&!o.__off){o.visible=true;forced.push(o)}});
  sc.background=null;R.shadowMap.autoUpdate=false;R.setClearAlpha(0);rt.scissorTest=false;rt.viewport.set(0,0,rt.width,rt.height);R.setRenderTarget(rt);R.clear();R.autoClear=false;rt.scissorTest=true;
  list.forEach((i,k)=>{const x=(k%CX)*T,y=Math.floor(k/CX)*T;rt.viewport.set(x,y,T,T);rt.scissor.set(x,y,T,T);R.setRenderTarget(rt);at(i);R.render(sc,oc)});
  R.readRenderTargetPixels(rt,0,0,rt.width,rt.height,buf);R.setRenderTarget(ort);R.autoClear=ac;R.setClearAlpha(ca);R.shadowMap.autoUpdate=ss;sc.background=ob;forced.forEach(o=>o.visible=false);sc.children.forEach((c,k)=>c.visible=vis[k]);
  return list.map((_,k)=>{let n=0;const X=(k%CX)*T,Y=Math.floor(k/CX)*T;for(let y=0;y<T;y++)for(let x=0;x<T;x++)if(buf[((Y+y)*rt.width+X+x)*4+3]>40)n++;return n})};
 const all=[];for(let i=0;i<r.n-st;i+=st)all.push(i);const hits=[];const t0=performance.now();
 for(let k=0;k<all.length;k+=N){const part=all.slice(k,k+N),n=batch(part);n.forEach((c,j)=>{if(c>=6)hits.push([part[j],c])});await new Promise(q=>setTimeout(q,5));if(performance.now()-t0>70000){L('PARTIAL to '+Math.round(all[k]*r.step));break}}
 const seg=[];for(const[i,c]of hits){const l=seg[seg.length-1];if(l&&i-l[1]<=st*3){l[1]=i;if(c>l[2]){l[2]=c;l[3]=i}}else seg.push([i,i,c,i])}
 L('SWEEP '+Math.round(r.length)+' m, '+all.length+' boxes, '+((performance.now()-t0)/1000).toFixed(1)+' s, hit '+hits.length+' in '+seg.length+' places');
 for(const s of seg.slice(0,40)){const who=[];const leaves=[];for(const k of KEYS)if(w[k])w[k].traverse(o=>{if(o.isMesh||o.isPoints||o.isLine)leaves.push([k,o])});
  let cand=leaves;while(cand.length){const g=Math.ceil(cand.length/Math.min(cand.length,24)),groups=[];for(let a=0;a<cand.length;a+=g)groups.push(cand.slice(a,a+g));const next=[];
   for(const G of groups){const on=new Set(G.map(x=>x[1])),off=[];for(const[,o]of leaves)if(!on.has(o)){off.push([o,o.layers.mask]);o.layers.mask=0}const n=batch([s[3]])[0];off.forEach(([o,m])=>o.layers.mask=m);if(n>=3)next.push(G)}
   if(g===1){next.forEach(G=>who.push(G[0][0]+'/'+(G[0][1].name||G[0][1].parent?.name||G[0][1].type)+'#'+(G[0][1].geometry.attributes.position?.count)));break}cand=next.flat()}
  L('HIT '+Math.round(s[0]*r.step)+'-'+Math.round(s[1]*r.step+4)+' m cover='+Math.round(s[2]/2.56)+'% '+[...new Set(who)].slice(0,4).join(' '));await new Promise(q=>setTimeout(q,1))}
 L('DONE')}
