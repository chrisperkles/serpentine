// node fetch-london.mjs <worktree>: extras for London in tiles along the route (railways, bridges, man_made=bridge, leisure, tall parts)
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
const wt = process.argv[2], id = 'london';
const c = JSON.parse(readFileSync(`${wt}/public/routes/${id}.json`, 'utf8')).coords;
const hav = (a, b) => { const r = Math.PI/180, dl=(b[1]-a[1])*r, dn=(b[0]-a[0])*r; const h=Math.sin(dl/2)**2+Math.cos(a[1]*r)*Math.cos(b[1]*r)*Math.sin(dn/2)**2; return 2*6371008.8*Math.asin(Math.sqrt(h)); };
function boxes(coords, corridor, seg) {
  const out = []; let start = 0, acc = 0;
  const flush = (a, b) => { let s=90,w=180,n=-90,e=-180; for (let i=a;i<=b;i++){s=Math.min(s,coords[i][1]);n=Math.max(n,coords[i][1]);w=Math.min(w,coords[i][0]);e=Math.max(e,coords[i][0]);}
    const dLat=corridor/111320,dLon=corridor/(111320*Math.cos(coords[a][1]*Math.PI/180)); out.push(`${(s-dLat).toFixed(5)},${(w-dLon).toFixed(5)},${(n+dLat).toFixed(5)},${(e+dLon).toFixed(5)}`); };
  for (let i=1;i<coords.length;i++){acc+=hav(coords[i-1],coords[i]); if(acc>=seg){flush(start,i);start=i;acc=0;}}
  if (start<coords.length-1) flush(start,coords.length-1); return out;
}
const bs = boxes(c, 600, 1500);
const per = (b) => `way["railway"~"^(rail|light_rail|subway|tram|narrow_gauge|platform)$"](${b});way["bridge"]["highway"!~"."](${b});way["man_made"="bridge"](${b});relation["man_made"="bridge"](${b});way["leisure"~"^(pitch|playground|garden|park|nature_reserve)$"](${b});way["landuse"~"^(commercial|retail|railway|industrial|cemetery|religion)$"](${b});way["natural"="tree_row"](${b});way["historic"~"^(monument|memorial|castle)$"](${b});way["tourism"="attraction"](${b});relation["building:part"](${b});`;
// skyline: tall parts and relations of towers well beyond the corridor (1.5 km around the route's bbox)
let s=90,w=180,n=-90,e=-180; for (const [lon,lat] of c){s=Math.min(s,lat);n=Math.max(n,lat);w=Math.min(w,lon);e=Math.max(e,lon);}
const dLat=1500/111320,dLon=1500/(111320*Math.cos((s+n)/2*Math.PI/180));
const sb=`${(s-dLat).toFixed(5)},${(w-dLon).toFixed(5)},${(n+dLat).toFixed(5)},${(e+dLon).toFixed(5)}`;
const sky = `way["building:part"](if: number(t["height"]) >= 45)(${sb});relation["building"](if: number(t["height"]) >= 45)(${sb});relation["building:part"](if: number(t["height"]) >= 45)(${sb});`;
const EP = ['https://overpass-api.de/api/interpreter','https://overpass.private.coffee/api/interpreter','https://overpass.kumi.systems/api/interpreter','https://maps.mail.ru/osm/tools/overpass/api/interpreter'];
mkdirSync(`${wt}/research/${id}/data`, { recursive: true });
const all = new Map();
async function run(q, label) {
  for (let a=0;a<5;a++) for (const u of EP) {
    try {
      const r = await fetch(u,{method:'POST',body:new URLSearchParams({data:`[out:json][timeout:170][maxsize:536870912];(${q});out geom qt;`}),headers:{'User-Agent':'serpentine-bake/0.1 (personal indoor cycling app)'},signal:AbortSignal.timeout(180000)});
      if (!r.ok) { console.log(label,u,r.status); continue; }
      const els=(await r.json()).elements; for (const el of els) if (el.tags) all.set(el.type+el.id, el);
      console.log(label,'ok',els.length); await new Promise(r=>setTimeout(r,2000)); return;
    } catch (err) { console.log(label,u,String(err).slice(0,80)); }
  }
}
for (let i=0;i<bs.length;i++) await run(per(bs[i]), `tile ${i+1}/${bs.length}`);
await run(sky, 'skyline');
writeFileSync(`${wt}/research/${id}/data/extra-london.json`, JSON.stringify({elements:[...all.values()]}));
console.log('total', all.size);
