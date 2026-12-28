import os,osmium,gzip,json,sys,math
from collections import Counter
bbox=json.loads(os.environ['CITY'])['bbox']
def inside(p):return bbox[0]<=p[0]<=bbox[2] and bbox[1]<=p[1]<=bbox[3]
def simple(points,tol):
 if len(points)<3:return points
 result=[points[0]]
 for p in points[1:-1]:
  if abs(p[0]-result[-1][0])+abs(p[1]-result[-1][1])>=tol:result.append(p)
 result.append(points[-1]);return result
class H(osmium.SimpleHandler):
 def __init__(self):super().__init__();self.features=[];self.labels=[]
 def node(self,n):
  t=n.tags
  if t.get('place') in ('city','suburb','quarter','neighbourhood','town','village') and (name:=t.get('name:ru') or t.get('name')):
   p=(n.location.lat,n.location.lon)
   if inside(p):self.labels.append([name,round(p[0],5),round(p[1],5),t.get('place')])
 def way(self,w):
  t=w.tags; hw=t.get('highway')
  if t.get('natural')=='water' or t.get('waterway')=='riverbank': kind='waterFill'
  elif t.get('waterway') in ('river','canal'):kind='river'
  elif t.get('leisure') in ('park','recreation_ground'):kind='park'
  elif t.get('landuse') in ('forest','grass') or t.get('natural')=='wood':kind='green'
  elif hw in ('motorway','trunk','primary','motorway_link','trunk_link','primary_link'):kind='main'
  elif hw in ('secondary','tertiary','secondary_link','tertiary_link'):kind='medium'
  elif hw in ('residential','unclassified','living_street'):kind='local'
  else:return
  pts=[(round(n.lat,5),round(n.lon,5)) for n in w.nodes if n.location.valid()]
  if len(pts)<2 or not any(inside(p) for p in pts):return
  ispoly=kind in ('waterFill','park','green')
  if ispoly and (len(pts)<4 or pts[0]!=pts[-1]):return
  pts=simple(pts,.00012 if ispoly else .00009)
  if len(pts)<(4 if ispoly else 2):return
  self.features.append([kind,pts])
  name=t.get('name:ru') or t.get('name')
  if name and (kind=='park' or kind in ('medium','main') and len(pts)>4):
   self.labels.append([name,*pts[len(pts)//2],kind])
h=H();h.apply_file(sys.argv[1],locations=True,idx='flex_mem')
with gzip.open('data/map.json.gz','wt',encoding='utf8',compresslevel=6) as f:json.dump({'features':h.features,'labels':h.labels},f,separators=(',',':'),ensure_ascii=False)
print('map',Counter(x[0] for x in h.features),len(h.labels))
