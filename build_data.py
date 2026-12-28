"""Generate a city routing graph from Geofabrik OSM PBF (ODbL).
Travel-time estimates use a simplified directed graph, not live navigation."""
import osmium, math, json, sys, os
import numpy as np
from scipy.spatial import cKDTree
SOURCE='https://download.geofabrik.de/europe/belarus.html'
CITY=json.loads(os.environ['CITY'])
BBOX=CITY['bbox']
LON=111195*math.cos(math.radians(CITY['lat']))
def inside(p):return BBOX[0]<=p[0]<=BBOX[2] and BBOX[1]<=p[1]<=BBOX[3]
def xy(p):return [p[1]*LON,p[0]*111195]
def dist(a,b):return math.hypot((a[1]-b[1])*LON,(a[0]-b[0])*111195)
walk_exclude={'motorway','motorway_link','trunk','trunk_link','construction','proposed','raceway','busway','steps_elevator'}
drive_speeds={'motorway':85,'motorway_link':40,'trunk':65,'trunk_link':40,'primary':48,'primary_link':35,'secondary':40,'secondary_link':30,'tertiary':32,'tertiary_link':25,'unclassified':25,'residential':25,'living_street':12,'service':15,'track':15}
def allowed(t,key):return t.get(key) not in ('no','private','customers','permit')
def category(t):
 if t.get('leisure') in ('park','recreation_ground'):return 'park'
 if t.get('natural')=='water' or t.get('waterway') in ('river','riverbank','canal'):return 'water'
 if t.get('shop') in ('supermarket','mall','department_store','hypermarket'):return 'shop'
 return None
class H(osmium.SimpleHandler):
 def __init__(self):
  super().__init__();self.ids={};self.points=[];self.edges=[];self.poi={k:[] for k in ['park','shop','water']};self.areas=[];self.stops={};self.stop_names={};self.shops=[];self.cells={};self.routes=[];self.addr=[]
 def idx(self,n):
  i=self.ids.get(n.ref)
  if i is None:
   i=len(self.points);self.ids[n.ref]=i;self.points.append((n.lat,n.lon))
  return i
 def node(self,n):
  p=(n.location.lat,n.location.lon)
  if not inside(p):return
  t=n.tags
  cat=category(t)
  if cat:self.poi[cat].append(p)
  if cat=='shop':self.shops.append([round(p[0],5), round(p[1],5),t.get('name:ru') or t.get('name') or t.get('brand') or 'Крупный магазин'])
  if t.get('place') in ('city','suburb','quarter','neighbourhood','town','village') and (name:=t.get('name:ru') or t.get('name')):
   self.areas.append((name,p))
  if t.get('public_transport') in ('stop_position','platform') or t.get('highway')=='bus_stop' or t.get('railway') in ('tram_stop','station','halt','subway_entrance'):
   self.stops[('n',n.id)]=p
   self.stop_names[('n',n.id)]=t.get('name:ru') or t.get('name') or ''
  if t.get('addr:street') and t.get('addr:housenumber'):
   self.addr.append((t.get('addr:street'),t.get('addr:housenumber'),p))
 def way(self,w):
  if len(w.nodes)<2:return
  pts=[(n.lat,n.lon) for n in w.nodes if n.location.valid()]
  if len(pts)!=len(w.nodes) or not any(inside(p) for p in pts):return
  t=w.tags; hw=t.get('highway'); mid=(sum(p[0] for p in pts)/len(pts),sum(p[1] for p in pts)/len(pts))
  cat=category(t)
  if cat:
   if cat=='shop':
    self.poi[cat].append(mid)
    self.shops.append([round(mid[0],5), round(mid[1],5),t.get('name:ru') or t.get('name') or t.get('brand') or 'Крупный магазин'])
   else:
    # Vertices of mapped boundary/river: sampled along segments, not centroid.
    for a,b in zip(pts,pts[1:]):
     count=max(1,math.ceil(dist(a,b)/65))
     for i in range(count):self.poi[cat].append((a[0]+(b[0]-a[0])*i/count,a[1]+(b[1]-a[1])*i/count))
  if t.get('public_transport')=='platform' or t.get('railway')=='platform':
   self.stops[('w',w.id)]=mid
   self.stop_names[('w',w.id)]=t.get('name:ru') or t.get('name') or ''
  if t.get('building') in ('apartments','residential','house','detached','terrace','dormitory'):
   k=(round((mid[0]-BBOX[0])/.004),round((mid[1]-BBOX[1])/.0068))
   # Use a real dwelling coordinate representative for each cell.
   if k not in self.cells or t.get('building')=='apartments' and not self.cells[k][1]:self.cells[k]=(mid,t.get('building')=='apartments')
   if t.get('addr:street') and t.get('addr:housenumber'):self.addr.append((t.get('addr:street'),t.get('addr:housenumber'),mid))
  if not hw:return
  walk=hw not in walk_exclude and hw not in ('platform','rest_area') and allowed(t,'access') and allowed(t,'foot')
  if t.get('foot') in ('yes','designated','permissive'):walk=True
  drive=hw in drive_speeds and allowed(t,'access') and allowed(t,'vehicle') and allowed(t,'motor_vehicle') and allowed(t,'motorcar')
  if not(walk or drive):return
  speed=drive_speeds.get(hw,20)
  try:
   limit=int(t.get('maxspeed','0'));speed=min(speed,limit) if limit>0 else speed
  except ValueError:pass
  oneway=t.get('oneway') or ('yes' if t.get('junction')=='roundabout' else 'no')
  for i in range(len(pts)-1):
   a,b=pts[i:i+2]
   if not (inside(a) and inside(b)):continue
   d=dist(a,b)
   if d<.1:continue
   u,v=self.idx(w.nodes[i]),self.idx(w.nodes[i+1])
   ws=max(1,round(d/(.8 if hw=='steps' else 1.25))) if walk else 0
   ds=max(1,round(d/(speed/3.6))) if drive else 0
   self.edges.append([u,v,ws,ds if oneway!='-1' else 0,ds if oneway not in ('yes','1','true') else 0])
 def relation(self,r):
  t=r.tags
  if t.get('type')!='route' or t.get('route') not in ('bus','trolleybus','tram','subway','train'):return
  members=[(m.type,m.ref) for m in r.members if m.role.startswith('stop') and (m.type,m.ref) in self.stops]
  if len(members)<2:members=[(m.type,m.ref) for m in r.members if m.role.startswith('platform') and (m.type,m.ref) in self.stops]
  if len(members)>1:self.routes.append((t.get('route'),members,t.get('ref','')))
h=H();h.apply_file(sys.argv[1],locations=True,idx='flex_mem')
print('collected',len(h.points),len(h.edges),len(h.cells),len(h.areas),len(h.routes),{k:len(v) for k,v in h.poi.items()},flush=True)
# Build distinct snap indices for pedestrian and car access, not motorways for walking.
walknodes=sorted({n for u,v,w,a,b in h.edges if w for n in (u,v)})
drivenodes=sorted({n for u,v,w,a,b in h.edges if a or b for n in (u,v)})
wkd=cKDTree([xy(h.points[i]) for i in walknodes]);dkd=cKDTree([xy(h.points[i]) for i in drivenodes])
def snap(p,kind='walk'):
 kd,ids=(wkd,walknodes) if kind=='walk' else (dkd,drivenodes)
 d,i=kd.query(xy(p));return int(ids[i]),round(float(d))
if not h.areas:h.areas.append((CITY['name'],(CITY['lat'],CITY['lon'])))
areas=cKDTree([xy(p) for name,p in h.areas])
candidates=[]
for p,apt in h.cells.values():
 if not inside(p):continue
 wn,wd=snap(p);dn,dd=snap(p,'drive')
 if wd>130:continue
 near=int(areas.query(xy(p))[1])
 candidates.append([round(p[0],5),round(p[1],5),wn,wd,dn,dd,h.areas[near][0],int(apt)])
# Nearest boundary/shop target mapped to walking graph; keep min connection time per node.
poi={}
for cat,pts in h.poi.items():
 if not pts:poi[cat]=[];continue
 ds,ix=wkd.query([xy(p) for p in pts]);best={}
 for d,i in zip(ds,ix):
  if d<=130:
   n=walknodes[int(i)];sec=round(float(d)/1.25);best[n]=min(best.get(n,10**9),sec)
 poi[cat]=list(best.items())
# Route states, explicit boarding wait once per route, not every stop.
trans=[]; states=0; transitMeta=[]
for typ,members,ref in h.routes:
 last=None
 for key in members:
  p=h.stops[key];u,delta=snap(p)
  if delta>170: last=None;continue
  if last and last[0]==u:continue
  state=len(h.points)+states;states+=1
  transitMeta.append({'type':typ,'ref':ref,'stop':h.stop_names.get(key,''),'coord':[round(p[0],5),round(p[1],5)]})
  wait=240 if typ=='subway' else (360 if typ in ('bus','tram','trolleybus') else 480)
  trans.append([u,state,round(delta/1.25)+wait]);trans.append([state,u,round(delta/1.25)])
  if last:
   d=dist(last[2],p);speed=36 if typ=='subway' else 18 if typ in ('tram','trolleybus','bus') else 40
   trans.append([last[1],state,max(20,round(d*1.25/(speed/3.6)+20))])
  last=(u,state,p)
# Condensed unique address index, sorted; no personal metadata.
addr={}
for street,num,p in h.addr:
 if len(street)<100 and len(num)<20:addr.setdefault(street+' '+num,[round(p[0],5),round(p[1],5)])
doc={'source':SOURCE,'generated':os.environ['SOURCE_DATE'],'bbox':BBOX,'points':[[round(a*1e5),round(b*1e5)] for a,b in h.points],'edges':h.edges,'trans':trans,'states':states,'transitMeta':transitMeta,'shopLocations':h.shops,'candidates':candidates,'poi':poi,'addresses':[[s,*p] for s,p in sorted(addr.items())],'places':[[name,*p] for name,p in h.areas]}
with open('data/city.json','w',encoding='utf8') as f:json.dump(doc,f,ensure_ascii=False,separators=(',',':'))
print('saved',len(candidates),'candidate cells',len(addr),'addresses',states,'transit states',len(trans),'transit edges',{k:len(v) for k,v in poi.items()},flush=True)
