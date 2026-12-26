/* Worker: local OSM routing estimates, no external requests. */
let pos,N,E,T,walk,car,trans,info,walkDegree,carDegree,poiCache={};
async function bytes(url){const r=await fetch(url);if(!r.ok)throw Error('Файл данных: '+r.status);const a=await r.arrayBuffer();if(new Uint8Array(a)[0]===31&&new Uint8Array(a)[1]===139){return new Response(new Blob([a]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()}return a;}
function csr(size,edgeArray,mode){
 const degree=new Uint32Array(size);
 function visit(cb){for(let i=0;i<edgeArray.length;i+=5){const u=edgeArray[i],v=edgeArray[i+1],w=edgeArray[i+2],f=edgeArray[i+3],b=edgeArray[i+4];
  if(mode==='car'){if(f)cb(v,u,f);if(b)cb(u,v,b);}else if(w){cb(u,v,w);cb(v,u,w);}
 }
 if(mode==='transit')for(let i=0;i<T.length;i+=3)cb(T[i+1],T[i],T[i+2]);}
 visit(u=>degree[u]++);const start=new Uint32Array(size+1);for(let i=0;i<size;i++)start[i+1]=start[i]+degree[i];
 const n=start[size],dest=new Uint32Array(n),times=new Uint32Array(n),head=start.slice(0,size);
 visit((u,v,w)=>{const j=head[u]++;dest[j]=v;times[j]=w});return {start,dest,times,degree};
}
class Heap{constructor(){this.a=[];this.d=[]}push(n,d){let i=this.a.length;this.a.push(n);this.d.push(d);while(i){const p=(i-1)>>1;if(this.d[p]<=d)break;this.a[i]=this.a[p];this.d[i]=this.d[p];i=p}this.a[i]=n;this.d[i]=d}pop(){if(!this.a.length)return null;const n=this.a[0],d=this.d[0],a=this.a.pop(),b=this.d.pop();if(this.a.length){let i=0;while(i*2+1<this.a.length){let j=i*2+1;if(j+1<this.a.length&&this.d[j+1]<this.d[j])j++;if(this.d[j]>=b)break;this.a[i]=this.a[j];this.d[i]=this.d[j];i=j}this.a[i]=a;this.d[i]=b}return [n,d]}}
function dijkstra(g,seeds,max){const out=new Float32Array(g.degree.length);out.fill(Infinity);let heap=new Heap();for(const [n,d] of seeds)if(d<out[n]){out[n]=d;heap.push(n,d)}let item;while((item=heap.pop())){const [u,d]=item;if(d>max)break;if(d!==out[u])continue;for(let j=g.start[u];j<g.start[u+1];j++){const v=g.dest[j],vDist=d+g.times[j];if(vDist<out[v]&&vDist<=max){out[v]=vDist;heap.push(v,vDist)}}}return out}
function snap(lat,lon,g){let best=-1,min=Infinity;for(let i=0;i<N;i++){if(!g.degree[i])continue;let a=(pos[2*i]/1e5-lat)*111195,b=(pos[2*i+1]/1e5-lon)*65800,x=a*a+b*b;if(x<min){best=i;min=x}}return [best,Math.sqrt(min)]}
async function init(){const [bin,meta]=await Promise.all([bytes('data/graph.bin.gz'),bytes('data/info.json.gz')]);const head=new Uint32Array(bin,0,4);N=head[0];pos=new Int32Array(bin,16,N*2);E=new Uint32Array(bin,16+N*8,head[1]*5);T=new Uint32Array(bin,16+N*8+head[1]*20,head[2]*3);info=JSON.parse(new TextDecoder().decode(meta));walk=csr(N,E,'walk');car=csr(N,E,'car');trans=csr(N+head[3],E,'transit');postMessage({type:'ready',info:{generated:info.generated,addresses:info.addresses,places:info.places,counts:{nodes:N,edges:head[1],states:head[3],candidates:info.candidates.length}}});}
function calculate({lat,lon,mode,limit,amenities,listings=[]}){
 const g=mode==='car'?car:mode==='transit'?trans:walk;
 const [n,d]=snap(lat,lon,g);if(n<0||d>350)throw Error('Точка слишком далеко от известной дорожной сети. Выбери точку рядом с дорогой или зданием.');
 const parking=mode==='car'?300:0,workAccess=Math.ceil(d/1.25)+parking;
 const max=limit*60;
 const dists=dijkstra(g,[[n,workAccess]],max);
 for(const cat of Object.keys(amenities))if(!poiCache[cat])poiCache[cat]=dijkstra(walk,info.poi[cat],25*60);
 const items=[];
 for(const a of info.candidates){const [y,x,wn,wd,dn,dd,name,apt]=a;let q=mode==='car'?dn:wn,access=mode==='car'?dd:wd;if(mode==='car'&&access>350)continue;
  const seconds=dists[q]+access/1.25;if(!Number.isFinite(seconds)||seconds>max)continue;
  const near={};let good=true;
  for(const [cat,m] of Object.entries(amenities)){const t=poiCache[cat][wn]+wd/1.25;near[cat]=Math.ceil(t/60);if(!Number.isFinite(t)||t>m*60){good=false;break}}
  if(good)items.push({lat:y,lon:x,name,apt,min:Math.ceil(seconds/60),seconds:Math.round(seconds),near});
 }
 items.sort((a,b)=>a.seconds-b.seconds||b.apt-a.apt);
 const flats=[];
 for(const a of listings){const [q,access]=snap(a.lat,a.lon,g),[wn,wd]=mode==='car'?snap(a.lat,a.lon,walk):[q,access];if(q<0||wn<0||access>350||wd>350)continue;const seconds=dists[q]+access/1.25;if(!Number.isFinite(seconds)||seconds>max)continue;const near={};let good=true;for(const [cat,m] of Object.entries(amenities)){const t=poiCache[cat][wn]+wd/1.25;near[cat]=Math.ceil(t/60);if(!Number.isFinite(t)||t>m*60){good=false;break}}if(good)flats.push({...a,min:Math.ceil(seconds/60),seconds:Math.round(seconds),near})}
 flats.sort((a,b)=>a.seconds-b.seconds||a.price-b.price);return {items,flats};
}
onmessage=async(e)=>{try{if(e.data.type==='init')await init();else if(e.data.type==='calculate')postMessage({type:'result',id:e.data.id,...calculate(e.data)});}catch(err){postMessage({type:'error',id:e.data.id,message:err.message})}};
