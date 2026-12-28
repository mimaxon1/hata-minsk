"""Check the reviewable register against the current Geofabrik place nodes."""
from pathlib import Path
import json, sys, subprocess, tempfile, math, xml.etree.ElementTree as ET

def verify(source):
    rows=json.loads(Path('data/cities.json').read_text())
    if len(rows)!=115 or len(set(c['name'] for c in rows))!=115:
        raise ValueError('Check registry against the national city list')
    with tempfile.TemporaryDirectory() as folder:
        places=Path(folder)/'places.osm'
        subprocess.run(['osmium','tags-filter','-R',source,'n/place=city,town','-o',places],check=True)
        nodes={int(n.attrib['id']):n for n in ET.parse(places).getroot().findall('node')}
    for row in rows:
        node=nodes[row['id']]
        tags={v.attrib['k']:v.attrib['v'] for v in node}
        dist=math.hypot(111195*(float(node.attrib['lat'])-row['lat']),65800*(float(node.attrib['lon'])-row['lon']))
        if dist>1000 or row['name']!=tags.get('name:ru',tags.get('name')):
            raise ValueError('Check renamed or relocated place '+row['name'])
    print('Verified all',len(rows),'OSM city centres')

if __name__=='__main__':
    verify(sys.argv[1])
