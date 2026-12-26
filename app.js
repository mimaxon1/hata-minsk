'use strict';
const $=s=>document.querySelector(s), $$=s=>Array.from(document.querySelectorAll(s));
let mode='transit',point=null,ready=false,addresses=[],places=[],selectedArea=null,results=[],rid=0,areaLayer,workMarker;
let amenities={park:10,shop:10,water:10};
let map,flatLayer,flats=[],catalog=[],feed=[],personal=[],view="flats";
const status=$('#status');
const statusText=t=>{status.textContent=t};
const staySafe=url=>{try{const u=new URL(url);return ['http:','https:'].includes(u.protocol)?u.href:null}catch{return null}};
const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n};
const norm=s=>s.toLowerCase().replace(/ё/g,'е').replace(/[^а-яa-z0-9\s]/g,' ').replace(/\s+/g,' ').trim();
const timeLabel=()=>$('#limit-label').textContent=$('#limit').value+' мин';
function setPoint(lat,lon,name){if(!Number.isFinite(lat)||!Number.isFinite(lon)||lat<53.76||lat>54.03||lon<27.28||lon>27.84){statusText('Выбери место в пределах Минска и ближайших районов.');return}
 point={lat,lon,name};$('#point-label').textContent=name;$('#map-overlay').hidden=true;if(workMarker)workMarker.remove();workMarker=L.marker([lat,lon],{icon:L.divIcon({className:'work-marker',iconSize:[25,25],iconAnchor:[12,12]})}).addTo(map).bindTooltip('Работа');
 map.setView([lat,lon],Math.max(map.getZoom(),13));$('#calculate').disabled=!ready;statusText(ready?'Точка работы выбрана. Нажми «Найти районы».':'Загружаю дорожную сеть…');
 // Do not display stale results after selecting a different work point.
 invalidate();
}
function invalidate(){++rid;if(ready&&point)$('#calculate').disabled=false;if(results.length||flats.length){results=[];selectedArea=null;areaLayer.clearLayers();flatLayer.clearLayers();flats=[];$('#legend').hidden=true;renderResults();renderSources()}}
async function offlineMap(){
 try{
 const r=await fetch('data/map.json.gz');if(!r.ok)throw Error('map '+r.status);const raw=await r.arrayBuffer();
 const data=JSON.parse(new TextDecoder().decode(new Uint8Array(raw)[0]===31? await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer():raw));
 const renderer=L.canvas({padding:0.1,pane:'base-map'});map.createPane('base-map');map.getPane('base-map').style.zIndex=250;map.getPane('base-map').style.pointerEvents='none';
 const base=L.layerGroup().addTo(map),labels=L.layerGroup().addTo(map);
 const config={park:{fillColor:'#c7dfb8',fillOpacity:.63,color:'#b9d1ad',weight:.4},waterFill:{fillColor:'#9dcbe3',fillOpacity:.95,color:'#91c4df',weight:.5},river:{color:'#91c5df',weight:2.5},local:{color:'#fff',weight:1.5,opacity:.9},medium:{color:'#e4cba3',weight:2.2,opacity:.95},main:{color:'#e5b34e',weight:3,opacity:1}};
 let order=['park','waterFill','river','local','medium','main'];const layers={};
 for(const k of order)layers[k]=L.layerGroup();
 for(const [k,p] of data.features){const opts={...config[k],interactive:false,renderer,pane:'base-map'};const f=(k==='park'||k==='waterFill')?L.polygon(p,opts):L.polyline(p,opts);layers[k].addLayer(f)}
 for(const k of order)if(k!=='local')base.addLayer(layers[k]);
 function refresh(){let z=map.getZoom();if(z>=12&&!base.hasLayer(layers.local)){base.addLayer(layers.local);for(let n of ['medium','main']){base.removeLayer(layers[n]);base.addLayer(layers[n])}}else if(z<12&&base.hasLayer(layers.local))base.removeLayer(layers.local);
 labels.clearLayers();for(const [name,y,x,kind] of data.labels){if(z<12&&kind!=='suburb'&&kind!=='town')continue;if(z<13&&kind==='neighbourhood')continue;
 const label=document.createElement('span');label.textContent=name;labels.addLayer(L.marker([y,x],{interactive:false,keyboard:false,icon:L.divIcon({html:label,className:'district-label',iconSize:[80,20],iconAnchor:[40,10]})}))}
 };refresh();map.on('zoomend',refresh);
 }catch(e){console.warn('Фоновая карта недоступна:',e.message);L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19}).addTo(map)}
}
function buildMap(){map=L.map('map',{center:[53.901,27.56],zoom:11,preferCanvas:true,minZoom:10,maxZoom:18});map.attributionControl.addAttribution('© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors');areaLayer=L.layerGroup().addTo(map);flatLayer=L.layerGroup().addTo(map);map.on('click',e=>setPoint(e.latlng.lat,e.latlng.lng,'Точка '+e.latlng.lat.toFixed(5)+', '+e.latlng.lng.toFixed(5)));offlineMap();setTimeout(()=>map.invalidateSize(),150)}
buildMap();
const worker=new Worker('routing.js');
worker.onmessage=e=>{let m=e.data;if(m.type==='ready'){ready=true;addresses=m.info.addresses;places=m.info.places;$('#data-date').textContent='Граф собран '+m.info.generated+'; '+m.info.counts.candidates.toLocaleString('ru')+' жилых зон.';$('#calculate').disabled=!point;statusText(point?'Готово к поиску':'Выбери адрес или точку работы.');}
if(m.type==='error'){if(m.id&&m.id!==rid)return;statusText(m.message);$('#calculate').disabled=!ready||!point}
if(m.type==='result'&&m.id===rid){results=m.items;flats=m.flats||[];selectedArea=null;$('#calculate').disabled=false;statusText(mode==='transit'?'Оценка по маршрутам OSM; ожидание и пересадки приближённые.':'Оценка по сети OSM, без пробок и ограничений в реальном времени.');renderResults();renderSources();renderMap();}};
worker.onerror=e=>statusText('Не удалось загрузить расчёт: '+e.message);
worker.postMessage({type:'init'});
$('#choose-map').onclick=()=>{statusText('Нажми на карту, чтобы поставить точку работы.');map.getContainer().focus();if(innerWidth<720)$('#map').scrollIntoView({behavior:'smooth'})};
$('#address-form').onsubmit=e=>{e.preventDefault();const q=norm($('#address').value);if(!q){statusText('Введи улицу и номер или выбери на карте.');return}if(!ready){statusText('Подожди загрузку адресов.');return}
 const ss=q.split(' ').filter(x=>!['минск','мінск','ул','улица','вуліца','проспект','праспект','пр','г'].includes(x));const candidate=addresses.filter(a=>ss.every(v=>norm(a[0]).includes(v))).slice(0,20);
 if(!candidate.length)for(const p of places){if(ss.every(v=>norm(p[0]).includes(v)))candidate.push(p);if(candidate.length>=20)break}
 const box=$('#address-results');box.replaceChildren();box.hidden=false;if(!candidate.length){box.append(el('p','muted','Не найдено. Укажи точку на карте.'));return}
 for(const [name,y,x] of candidate){const b=el('button','',name);b.type='button';b.onclick=()=>{$('#address').value=name;box.hidden=true;setPoint(y,x,name)};box.append(b)}
};
$$('#modes button').forEach(b=>b.onclick=()=>{mode=b.dataset.mode;$$('#modes button').forEach(a=>a.classList.toggle('active',a===b));invalidate()});
$('#limit').oninput=()=>{timeLabel();invalidate()};
$$('.tinyseg button').forEach(b=>b.onclick=()=>{let p=b.parentElement;amenities[p.dataset.category]=Number(b.dataset.min);[...p.children].forEach(a=>a.classList.toggle('active',a===b));invalidate()});
$$('[data-cat]').forEach(x=>x.onchange=invalidate);
$('#budget').oninput=$('#rooms').onchange=()=>{renderSources();renderResults();renderMap()};
$('#calculate').onclick=()=>{if(!point||!ready)return;const filters={};$$('[data-cat]:checked').forEach(x=>filters[x.dataset.cat]=amenities[x.dataset.cat]);$('#calculate').disabled=true;statusText('Рассчитываю дорогу и окружение…');worker.postMessage({type:'calculate',id:++rid,lat:point.lat,lon:point.lon,mode,limit:Number($('#limit').value),amenities:filters,listings:catalog})};
function groups(){let g=new Map();for(const x of results){let a=g.get(x.name);if(!a){a={name:x.name,min:x.min,max:x.min,count:0,example:x};g.set(x.name,a)}a.max=Math.max(a.max,x.min);a.count++}return [...g.values()].sort((a,b)=>a.min-b.min||b.count-a.count)}
function renderAreas(){const r=$('#results');r.replaceChildren();if(!results.length){const p=el('div','empty');p.append(el('div','empty-icon','⌖'),el('h3','',point?'Нет подходящих зон в текущем расчёте':'Районы появятся здесь'),el('p','',point?'Нажми поиск после изменения критериев. Если результатов нет, увеличь время дороги или убери часть фильтров.':'Выбери точку работы и время в пути.'));r.append(p);return}
 const gs=groups();r.append(el('div','result-summary',gs.length+' микрорайонов · '+results.length+' жилых зон'));
 for(const a of gs){let b=el('button','area'+(selectedArea===a.name?' chosen':''));const line=el('div','line');line.append(el('strong','',a.name),el('em','',a.min===a.max?a.min+' мин':a.min+'–'+a.max+' мин'));b.append(line,el('p','',a.count+' подходящих зон · открыть поиск'));const n=a.example.near;const detail=Object.entries(n).map(([k,v])=>({park:'Парк',shop:'Магазин',water:'Вода'}[k])+' '+v+' мин').join(' · ');if(detail)b.append(el('p','',detail));b.onclick=()=>{selectedArea=a.name;renderResults();renderSources();renderMap();map.setView([a.example.lat,a.example.lon],14)};r.append(b)}
}
function renderAreasMap(){areaLayer.clearLayers();$('#legend').hidden=!results.length;for(const x of results){const active=!selectedArea||x.name===selectedArea;let circle=L.circleMarker([x.lat,x.lon],{radius:active?6:3,weight:0,fillColor:active?'#228c4d':'#83aa90',fillOpacity:active?.65:.18}).addTo(areaLayer);circle.bindTooltip(x.name+' · '+x.min+' мин до работы');circle.on('click',e=>{L.DomEvent.stopPropagation(e);selectedArea=x.name;renderResults();renderSources();renderMap()})}}
function renderSources(){const h=$('#source-hint'),dest=$('#source-links');dest.replaceChildren();const budget=Number($('#budget').value),rooms=$('#rooms').value,q=['снять квартиру Минск',selectedArea,rooms?rooms+' комнат':'',budget>0?'до '+budget+' BYN':''].filter(Boolean).join(' ');
 if(selectedArea)h.textContent=selectedArea+' · открываются результаты веб-поиска по площадке; цену и актуальность проверяй в объявлениях.';
 else h.textContent='Выбери подходящий район и открой поиск по площадкам. Бюджет и комнаты добавятся в запрос.';
 const sources=[['Куфар','re.kufar.by','https://re.kufar.by/l/minsk/snyat/kvartiru'],['Onlíner','r.onliner.by/ak','https://r.onliner.by/ak/'],['Realt','realt.by','https://realt.by/'],['Kutki','kutki.by','https://kutki.by/arenda/minsk/kvartiry/']];
 for(const [name,site,base] of sources){let a=el('a','source-button',name+' ↗');a.href=selectedArea?'https://www.google.com/search?q='+encodeURIComponent('site:'+site+' '+q):base;a.target='_blank';a.rel='noopener noreferrer';dest.append(a)}
}
function readSaved(){try{const v=JSON.parse(localStorage.getItem('hata-saved-v1')||'[]');return Array.isArray(v)?v.filter(x=>x&&staySafe(x.url)&&typeof x.title==='string'&&Number.isFinite(x.price)):[]}catch{return []}}
let saved=readSaved();
function renderSaved(){let r=$('#saved-list');r.replaceChildren();$('#saved-count').textContent=saved.length?'('+saved.length+')':'';if(!saved.length){r.append(el('p','muted','Пока нет сохранённых объявлений.'));return}
 for(const v of [...saved].sort((a,b)=>a.price-b.price)){const row=el('div','listing');let title=el('strong','',v.title),a=el('a','','Объявление ↗');a.href=staySafe(v.url);a.target='_blank';a.rel='noopener noreferrer';const rm=el('button','remove','Удалить');rm.type='button';rm.onclick=()=>{saved=saved.filter(x=>x.id!==v.id);persist()};row.append(title,el('strong','',v.price.toLocaleString('ru')+' BYN'),el('span','muted',v.minutes===null?'Время не указано':v.minutes+' мин'),a,rm);r.append(row)}}
function persist(){try{localStorage.setItem('hata-saved-v1',JSON.stringify(saved))}catch{statusText('Не удалось сохранить в браузере')}renderSaved()}
$('#save-form').onsubmit=e=>{e.preventDefault();const url=staySafe($('#listing-url').value);if(!url)return;const mins=$('#listing-minutes').value;const price=Number($('#listing-price').value);if(!price||!Number.isFinite(price))return;saved.push({id:crypto.randomUUID(),url,title:$('#listing-title').value,price,minutes:mins===''?null:Number(mins)});persist();e.target.reset()};
function showSaved(){const s=$('#saved');s.hidden=false;$('#nav-saved').classList.add('selected');$('#nav-search').classList.remove('selected');s.scrollIntoView({behavior:'smooth'});renderSaved()}
$('#show-saved').onclick=showSaved;$('#nav-saved').onclick=showSaved;$('#hide-saved').onclick=$('#nav-search').onclick=()=>{$('#saved').hidden=true;$('#nav-search').classList.add('selected');$('#nav-saved').classList.remove('selected');window.scrollTo({top:0,behavior:'smooth'})};
renderSaved();renderSources();

const cleanText=(x,max=160)=>typeof x==='string'?x.trim().slice(0,max):'';
function sanitizeListings(input){const rows=Array.isArray(input)?input:input?.listings;if(!Array.isArray(rows))throw Error('Нужен массив listings');if(rows.length>2000)throw Error('Не более 2000 объявлений за загрузку');let list=[],seen=new Set();for(const a of rows){if(!a||typeof a!=='object')continue;const lat=Number(a.lat),lon=Number(a.lon),price=Number(a.price),rooms=Number(a.rooms),url=staySafe(a.url),title=cleanText(a.title||a.address),source=cleanText(a.source,80)||'Личный список';if(!Number.isFinite(lat)||!Number.isFinite(lon)||lat<53.76||lat>54.03||lon<27.28||lon>27.84||!Number.isFinite(price)||price<=0||price>100000||!Number.isInteger(rooms)||rooms<1||rooms>20||!url||!title||seen.has(url)||a.currency&&a.currency!=='BYN')continue;seen.add(url);list.push({lat,lon,price,rooms,url,title,source,updated:cleanText(a.updated,40),area:Number.isFinite(Number(a.area))&&Number(a.area)>0?Number(a.area):null});}return list;}
function refreshCatalog(){const seen=new Set();catalog=[...personal,...feed].filter(x=>!seen.has(x.url)&&seen.add(x.url)).slice(0,2000);$('#feed-status').textContent=feed.length+' из выгрузки · '+personal.length+' личных. '+(feed.length?'Проверяй дату объявления.':'Автоматический источник ещё не подключён.');invalidate();renderResults();renderMap()}
try{personal=sanitizeListings(JSON.parse(localStorage.getItem('hata-catalog-v1')||'[]'))}catch{};
function savePersonal(){try{localStorage.setItem('hata-catalog-v1',JSON.stringify(personal))}catch{statusText('Не удалось сохранить список')}refreshCatalog()}
$('#listing-import').onchange=async e=>{try{const file=e.target.files[0];if(!file)return;if(file.size>2e6)throw Error('Максимальный размер файла 2 МБ');let items=sanitizeListings(JSON.parse(await file.text()));if(!items.length)throw Error('Нет корректных объявлений: проверь поля lat, lon, price, rooms, url, title');personal=sanitizeListings([...items,...personal].slice(0,2000));savePersonal();statusText('Загружено '+items.length+' объявлений. Нажми поиск.')}catch(err){statusText('Импорт: '+err.message)}finally{e.target.value=''}};
$('#flat-form').onsubmit=e=>{e.preventDefault();if(!ready){statusText('Дождись загрузки адресов');return}const q=norm($('#flat-address').value).split(' ').filter(x=>!['минск','ул','улица','проспект','пр'].includes(x));let found=addresses.find(a=>q.every(v=>norm(a[0]).split(' ').includes(v)));if(!found){statusText('Адрес не найден, уточни улицу и номер дома');return}const v=sanitizeListings([{lat:found[1],lon:found[2],title:found[0],price:$('#flat-price').value,rooms:$('#flat-rooms').value,url:$('#flat-url').value,source:'Личный список',updated:new Date().toISOString().slice(0,10)}]);if(!v.length){statusText('Проверь цену, количество комнат и ссылку');return}personal=sanitizeListings([...v,...personal].slice(0,2000));savePersonal();e.target.reset();statusText('Квартира добавлена. Нажми поиск.')};
function filteredFlats(){const budget=Number($('#budget').value),rooms=Number($('#rooms').value);return flats.filter(x=>(!budget||x.price<=budget)&&(!rooms||(rooms===4?x.rooms>=4:x.rooms===rooms))).sort((a,b)=>a.price-b.price||a.seconds-b.seconds)}
function flatCard(a){const card=el('div','flat-card');const line=el('div','flat-line');line.append(el('strong','flat-price',a.price.toLocaleString('ru')+' BYN/мес.'),el('span','commute',a.min+' мин'));card.append(line,el('h3','',a.title),el('p','muted',a.rooms+' комн.'+(a.area?' · '+a.area+' м²':'')+' · '+a.source+(a.updated?' · '+a.updated:'')));const n=Object.entries(a.near).map(([k,v])=>({park:'Парк',shop:'Магазин',water:'Вода'}[k])+' '+v+' мин').join(' · ');if(n)card.append(el('p','muted',n));const actions=el('div','flat-actions'), link=el('a','outline','Объявление ↗');link.href=a.url;link.target='_blank';link.rel='noopener noreferrer';const b=el('button','outline','♡ Сохранить');b.onclick=()=>{if(!saved.some(x=>x.url===a.url)){saved.push({id:crypto.randomUUID(),title:a.title,url:a.url,price:a.price,minutes:a.min});persist()}b.textContent='✓ Сохранено'};actions.append(link,b);card.append(actions);return card}
function renderResults(){const v=filteredFlats();$('#flat-count').textContent=v.length;if(view==='areas'){renderAreas();return}const r=$('#results');r.replaceChildren();if(!v.length){const p=el('div','empty');p.append(el('div','empty-icon','⌂'),el('h3','',catalog.length?'Нет подходящих квартир':'Нет подключённой базы квартир'),el('p','',catalog.length?'Выбери работу, затем нажми поиск или измени фильтры.':'Подключи разрешённую выгрузку или добавь свой список. Районы уже можно рассчитывать отдельно.'));r.append(p);return}r.append(el('div','result-summary',v.length+' квартир · по возрастанию цены'));for(const a of v){const c=flatCard(a);c.onclick=e=>{if(e.target.closest('a,button'))return;map.setView([a.lat,a.lon],15);};r.append(c)}}
function renderMap(){flatLayer.clearLayers();if(view==='areas'){renderAreasMap();return}areaLayer.clearLayers();$('#legend').hidden=true;for(const a of filteredFlats()){const label=el('span','price-tag',a.price.toLocaleString('ru')+' р.');L.marker([a.lat,a.lon],{icon:L.divIcon({html:label,className:'flat-pin',iconSize:[80,30],iconAnchor:[40,15]})}).addTo(flatLayer).bindPopup(flatCard(a),{maxWidth:290})}}
for(const [id,val] of [['flat-tab','flats'],['area-tab','areas']])$("#"+id).onclick=()=>{view=val;$('#flat-tab').classList.toggle('active',val==='flats');$('#area-tab').classList.toggle('active',val==='areas');renderResults();renderMap()};
fetch('data/listings.json').then(r=>{if(!r.ok)throw Error(r.status);return r.json()}).then(data=>{feed=sanitizeListings(data);refreshCatalog()}).catch(()=>refreshCatalog());refreshCatalog();
