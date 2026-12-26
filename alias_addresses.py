import osmium,json,gzip,sys
def norm(x):return x.strip().casefold().replace('ё','е')
class H(osmium.SimpleHandler):
 def __init__(self):super().__init__();self.ru={}
 def way(self,w):
  t=w.tags
  if t.get('highway') and (name:=t.get('name:ru')):
   for k in ('name','name:be'):
    v=t.get(k)
    if v:self.ru[norm(v)]=name
h=H();h.apply_file(sys.argv[1])
x=json.load(open('data/minsk.json'));out=[];seen=set()
for name,lat,lon in x['addresses']:
 street,num=name.rsplit(' ',1)
 for candidate in (name, (h.ru[norm(street)]+' '+num) if norm(street) in h.ru else None):
  if candidate and candidate not in seen:out.append([candidate,lat,lon]);seen.add(candidate)
x['addresses']=sorted(out)
json.dump(x,open('data/minsk.json','w'),ensure_ascii=False,separators=(',',':'))
print('street aliases',len(h.ru),'total address names',len(out),'sample',[(a[0],a[1:]) for a in out if 'Независимости' in a[0]][:4])
