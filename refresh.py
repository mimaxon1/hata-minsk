"""Build and verify a complete snapshot in isolation, publish the index last."""
import os,json,hashlib,sys,subprocess,tempfile,datetime,logging
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
from extract import split,bounds
import osmium

root=Path(__file__).resolve().parent
data=root/'data'
log=logging.getLogger('geo')
def build(city,parts,stage,date):
    city_id=str(city['id'])
    west,south,east,north=bounds(city)
    env=dict(os.environ,CITY=json.dumps(dict(city,bbox=[south,west,north,east])),SOURCE_DATE=date,OPENBLAS_NUM_THREADS='1',OSMIUM_POOL_THREADS='2')
    source=parts/(city_id+'.osm.pbf')
    with tempfile.TemporaryDirectory(dir=stage) as work:
        (Path(work)/'data').mkdir()
        for script in ['build_data.py','alias_addresses.py','build_map.py','pack_data.py']:
            subprocess.run([sys.executable,root/script,source],cwd=work,env=env,check=True,stdout=subprocess.DEVNULL)
        blob=Path(work)/'city.gz'
        digest=hashlib.sha256(blob.read_bytes()).hexdigest()
        name=city_id+'-'+digest[:12]+'.gz'
        blob.rename(stage/name)
        log.info('%s %s',city['name'],name)
        return city_id,dict(file=name,sha256=digest)

def refresh(source,dense=None,workers=3):
    cities=json.loads((data/'cities.json').read_text())
    assert len(cities)==len({c['id'] for c in cities})==115
    with osmium.io.Reader(str(source)) as reader:
        date=reader.header().get('osmosis_replication_timestamp')
    stamp=datetime.datetime.fromisoformat(date.replace('Z','+00:00'))
    manifest=data/'snapshot.json'
    if manifest.exists() and date<json.loads(manifest.read_text())['sourceDate']:
        raise ValueError('older extract')
    if stamp>datetime.datetime.now(datetime.timezone.utc):
        raise ValueError('future extract')
    with tempfile.TemporaryDirectory(dir=data) as staging:
        stage=Path(staging)
        if dense is None:
            dense=stage/'dense.osm.pbf'
            subprocess.run(['osmium','renumber',source,'-o',dense],check=True)
        parts=stage/'parts'
        split(dense,parts,cities)
        with ThreadPoolExecutor(max_workers=workers) as pool:
            entries=dict(pool.map(lambda c:build(c,parts,stage,date),cities))
        target=data/'by'
        target.mkdir(exist_ok=True)
        for file in stage.glob('*.gz'):
            file.replace(target/file.name)
        temp=stage/'snapshot.json'
        temp.write_text(json.dumps(dict(schema=1,sourceDate=date,cities=entries),indent=1)+'\n')
        subprocess.run(['node',root/'test-routing.cjs',temp],cwd=root,check=True)
        temp.replace(manifest)
        log.info('Complete snapshot %s (%d cities)',date,len(entries))

if __name__=='__main__':
    logging.basicConfig(level=logging.INFO)
    refresh(Path(sys.argv[1]).resolve())
