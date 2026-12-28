"""One deterministic compressed file per city. Header, graph, then UTF-8 metadata."""
import gzip,json,struct,os
import numpy as np
x=json.load(open('data/city.json'))
x['city']=json.loads(os.environ['CITY'])['id']
x['map']=json.load(gzip.open('data/map.json.gz'))
p=np.array(x.pop('points'),dtype='<i4')
e=np.array(x.pop('edges'),dtype='<u4')
t=np.array(x.pop('trans'),dtype='<u4')
assert len(p)>100 and len(e)>100 and x['candidates'] and x['addresses'] and x['map']['features']
with gzip.GzipFile('city.gz','wb',compresslevel=6,mtime=0) as f:
 f.write(struct.pack('<IIII',len(p),len(e),len(t),x['states']))
 f.write(p.tobytes());f.write(e.tobytes());f.write(t.tobytes())
 f.write(json.dumps(x,ensure_ascii=False,separators=(',',':')).encode())
