import json,gzip,struct,os,numpy as np
x=json.load(open('data/minsk.json'))
p=np.array(x.pop('points'),dtype='<i4'); e=np.array(x.pop('edges'),dtype='<u4'); t=np.array(x.pop('trans'),dtype='<u4')
with gzip.open('data/graph.bin.gz','wb',compresslevel=6) as f:
 f.write(struct.pack('<IIII',len(p),len(e),len(t),x['states']))
 f.write(p.tobytes());f.write(e.tobytes());f.write(t.tobytes())
with gzip.open('data/info.json.gz','wt',encoding='utf8',compresslevel=6) as f:json.dump(x,f,ensure_ascii=False,separators=(',',':'))
print('packed',len(p),len(e),len(t))
