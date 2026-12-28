import json, math, subprocess
def bounds(c):
    y,x=c['lat'],c['lon']
    dy=c['km']/111.195
    dx=dy/math.cos(math.radians(y))
    return [round(n,6) for n in (x-dx,y-dy,x+dx,y+dy)]
def split(source,folder,cities):
    folder.mkdir(exist_ok=True,parents=True)
    for i in range(0,len(cities),24):
        items=[dict(output=f"{c['id']}.osm.pbf",bbox=bounds(c)) for c in cities[i:i+24]]
        config=folder/'windows.json'
        config.write_text(json.dumps({'extracts':items}))
        subprocess.run(['osmium','extract','-s','simple','-c',str(config),'-d',str(folder),str(source)],check=True)
