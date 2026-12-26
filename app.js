'use strict';
const $=s=>document.querySelector(s), $$=s=>Array.from(document.querySelectorAll(s));
let step=1,furthest=1,citySelected=false,cityMap;
let mode='transit',point=null,ready=false,addresses=[],places=[],selectedArea=null,results=[],rid=0,areaLayer,workMarker;
let amenities={park:10,shop:10,water:10};
let map,flatLayer,poiLayer,routeLayer,outlineLayer,mapFeatures=[],shops=[],activeFlat=null,flats=[],catalog=[],feed=[],personal=[],view="flats",calculated=false;
const status=$('#status');
const statusText=t=>{status.textContent=t};
const staySafe=url=>{try{const u=new URL(url);return ['http:','https:'].includes(u.protocol)?u.href:null}catch{return null}};
const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n};
const norm=s=>s.toLowerCase().replace(/ё/g,'е').replace(/[^а-яa-z0-9\s]/g,' ').replace(/\s+/g,' ').trim();
const timeLabel=()=>$('#limit-label').textContent=$('#limit').value+' мин';
function setPoint(lat,lon,name){if(!Number.isFinite(lat)||!Number.isFinite(lon)||lat<53.76||lat>54.03||lon<27.28||lon>27.84){statusText('Выбери место в пределах Минска и ближайших районов.');return}
 if(!citySelected)selectCity('Минск');point={lat,lon,name};$('#point-label').textContent=name;$('#map-overlay').hidden=true;if(workMarker)workMarker.remove();workMarker=L.marker([lat,lon],{icon:L.divIcon({className:'work-marker',iconSize:[25,25],iconAnchor:[12,12]})}).addTo(map).bindTooltip('Работа');
 map.setView([lat,lon],Math.max(map.getZoom(),13));$('#calculate').disabled=!ready;statusText(ready?'Точка работы выбрана. Можно продолжать.':'Загружаю дорожную сеть…');
 // Do not display stale results after selecting a different work point.
 invalidate();syncWizard();
}
function invalidate(){++rid;activeFlat=null;routeLayer.clearLayers();calculated=false;results=[];selectedArea=null;flats=[];if(ready&&point)$('#calculate').disabled=false;renderResults();renderSources();renderMap()}
async function offlineMap(){
 try{
 const r=await fetch('data/map.json.gz');if(!r.ok)throw Error('map '+r.status);const raw=await r.arrayBuffer();
 const data=JSON.parse(new TextDecoder().decode(new Uint8Array(raw)[0]===31? await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer():raw));
 mapFeatures=data.features;renderAmenities();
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
function buildMap(){map=L.map('map',{center:[53.901,27.56],zoom:11,preferCanvas:true,minZoom:10,maxZoom:18});map.attributionControl.addAttribution('© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors');areaLayer=L.layerGroup().addTo(map);flatLayer=L.layerGroup().addTo(map);poiLayer=L.layerGroup().addTo(map);outlineLayer=L.layerGroup().addTo(map);routeLayer=L.layerGroup().addTo(map);map.on('click',e=>{if(step===1&&citySelected)setPoint(e.latlng.lat,e.latlng.lng,'Точка '+e.latlng.lat.toFixed(5)+', '+e.latlng.lng.toFixed(5))});offlineMap();setTimeout(()=>map.invalidateSize(),150)}
buildMap();
function selectCity(name){
 if(name!=='Минск'){statusText(name+' пока не подключён. Для расчёта выбери Минск.');return}
 citySelected=true;$('#header-city').textContent='Минск';$('#city-note').textContent='Минск выбран. Укажи точку работы на карте или введи адрес.';syncWizard();
 requestAnimationFrame(()=>{map.invalidateSize();if(!point)map.setView([53.901,27.56],11)});
}
function buildCityMap(){
 cityMap=L.map('city-map',{center:[53.6,28.05],zoom:7,minZoom:5,maxZoom:10,scrollWheelZoom:true});
 L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:10,attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'}).addTo(cityMap);
 const cities=[['Минск',53.9006,27.5590],['Брест',52.0976,23.7341],['Гродно',53.6694,23.8131],['Витебск',55.1904,30.2049],['Могилёв',53.9007,30.3314],['Гомель',52.4345,30.9754],['Бобруйск',53.1446,29.2214],['Барановичи',53.1327,26.0178],['Пинск',52.1229,26.0951],['Орша',54.5071,30.4172],['Лида',53.8874,25.3023],['Полоцк',55.4879,28.7685]];
 for(const [name,y,x] of cities){const b=el('span','city-pin'+(name==='Минск'?' available':''),name);const marker=L.marker([y,x],{icon:L.divIcon({html:b,className:'city-marker',iconSize:[100,32],iconAnchor:[50,16]})}).addTo(cityMap);marker.on('click',()=>selectCity(name));marker.bindTooltip(name==='Минск'?'Доступен поиск жилья':'Пока нет данных о маршрутах')}cityMap.fitBounds(cities.map(c=>[c[1],c[2]]),{padding:[65,40],maxZoom:7});
}
buildCityMap();
function syncWizard(){
 const w=$('#wizard');w.dataset.step=step;w.dataset.city=citySelected?'selected':'overview';
 $$('[data-stage]').forEach(x=>x.hidden=Number(x.dataset.stage)!==step);
 $$('[data-step-to]').forEach(x=>{const n=Number(x.dataset.stepTo);x.classList.toggle('active',n===step);x.classList.toggle('done',n<step);x.disabled=n>furthest||(n>1&&!point)||(n===4&&!ready);if(n===step)x.setAttribute('aria-current','step');else x.removeAttribute('aria-current')});
 $('#wizard-back').hidden=step===1;$('#wizard-back').textContent=step===4?'Изменить условия':'Назад';$('#wizard-next').hidden=step>=3;$('#wizard-next').disabled=step===1&&!point;
 $('#calculate').hidden=step<3;$('#calculate').disabled=!point||!ready||step===4;
 $('#calculate').textContent=step===4?'Обновить поиск':'Показать квартиры';$('#calculate').hidden=step!==3;
 $('#change-city').hidden=!citySelected;$('#city-map').hidden=citySelected||step!==1;$('#map').hidden=step===1&&!citySelected;
 const titles=['Найди жильё ближе к работе','Сколько времени на дорогу?','Что важно в квартире?','Квартиры рядом с работой'];
 const subs=['Четыре простых шага до подходящей квартиры.','Укажи максимальное время в пути.','Дополнительные фильтры можно оставить пустыми.','Сравни цены, дорогу и расположение на карте.'];
 $('#wizard-title').textContent=titles[step-1];$('#wizard-subtitle').textContent=subs[step-1];
 $('#search-summary').textContent=point?point.name+' · '+({walk:'Пешком',transit:'Транспорт',car:'Авто'}[mode])+' · до '+$('#limit').value+' мин'+(Number($('#budget').value)>0?' · до '+$('#budget').value+' BYN':''):'';
 if(step===1||step===4)requestAnimationFrame(()=>{(citySelected?map:cityMap).invalidateSize()});
}
function setStep(n){
 if(n<1||n>4||(n>1&&!point)||(n===4&&!ready))return;
 if(n!==4)++rid;step=n;furthest=Math.max(furthest,n);syncWizard();renderMap();
 if(n===4)calculateRoute();else if(n===1)statusText(point?'Точка работы выбрана.':'Выбери город или введи адрес.');
 else statusText('');
 window.scrollTo({top:0,behavior:'instant'});
}
$('#wizard-next').onclick=()=>setStep(step+1);
$('#wizard-back').onclick=()=>setStep(step-1);
$$('[data-step-to]').forEach(b=>b.onclick=()=>setStep(Number(b.dataset.stepTo)));
$('#change-city').onclick=()=>{citySelected=false;point=null;furthest=1;$('#point-label').textContent='';$('#address').value='';$('#header-city').textContent='Беларусь';if(workMarker)workMarker.remove();invalidate();statusText('Выбери город или введи адрес.');syncWizard()};
const worker=new Worker('routing.js?v=0.4.2');
worker.onmessage=e=>{let m=e.data;if(m.type==='ready'){ready=true;addresses=m.info.addresses;places=m.info.places;shops=m.info.shops||[];$('#data-date').textContent='Граф собран '+m.info.generated+'; '+m.info.counts.candidates.toLocaleString('ru')+' жилых зон.';$('#calculate').disabled=!point;statusText(point?'Готово к поиску':'Выбери адрес или точку работы.');}
if(m.type==='ready')syncWizard();
if(m.type==='error'){if(m.id&&m.id!==rid)return;statusText(m.message);$('#calculate').disabled=!ready||!point}
if(m.type==='result'&&m.id===rid){results=m.items;flats=m.flats||[];calculated=true;selectedArea=null;$('#calculate').disabled=false;const visibleFlats=filteredFlats().length;setView(catalog.length?'flats':'areas');statusText(visibleFlats?'Найдено квартир: '+visibleFlats+' · жилых зон: '+results.length:results.length?'Найдено жилых зон: '+results.length+(catalog.length?'. Подходящих квартир нет.':'. База квартир пока не подключена.'):'Ничего не найдено. Увеличь время пути или убери часть фильтров.');renderSources();if(step===4){const bounds=L.latLngBounds([point.lat,point.lon],[point.lat,point.lon]);for(const a of filteredFlats())bounds.extend([a.lat,a.lon]);if(!filteredFlats().length)for(const a of results.slice(0,120))bounds.extend([a.lat,a.lon]);if(bounds.isValid())map.fitBounds(bounds.pad(.15),{maxZoom:15,padding:[32,32]});}}};
worker.onerror=e=>statusText('Не удалось загрузить расчёт: '+e.message);
worker.postMessage({type:'init'});
$('#choose-map').onclick=()=>{if(!citySelected)selectCity('Минск');statusText('Нажми на карту, чтобы поставить точку работы.');map.getContainer().focus();if(innerWidth<720)$('#map').scrollIntoView({behavior:'smooth'})};
$('#address-form').onsubmit=e=>{e.preventDefault();const q=norm($('#address').value);if(!q){statusText('Введи улицу и номер или выбери на карте.');return}if(!ready){statusText('Подожди загрузку адресов.');return}
 const lookup=q.replace(/^минск\s+/, '').trim();const ss=lookup.split(' ').filter(x=>!['минск','мінск','ул','улица','вуліца','проспект','праспект','пр','г'].includes(x));const candidate=addresses.filter(a=>ss.every(v=>norm(a[0]).includes(v))).slice(0,20);
 if(!candidate.length)for(const p of places){if(ss.every(v=>norm(p[0]).includes(v)))candidate.push(p);if(candidate.length>=20)break}
 const box=$('#address-results');box.replaceChildren();box.hidden=false;if(!candidate.length){box.append(el('p','muted','Не найдено. Укажи точку на карте.'));return}
 const choose=(name,y,x)=>{$('#address').value=name;box.hidden=true;setPoint(y,x,name);if(step===4&&point&&ready)calculateRoute()};const exact=candidate.filter(a=>norm(a[0])===lookup);if(exact.length===1){choose(...exact[0]);return}if(candidate.length===1){choose(...candidate[0]);return}for(const [name,y,x] of candidate){const b=el('button','',name);b.type='button';b.onclick=()=>choose(name,y,x);box.append(b)}
};
$$('#modes button').forEach(b=>b.onclick=()=>{mode=b.dataset.mode;$$('#modes button').forEach(a=>a.classList.toggle('active',a===b));invalidate()});
$('#limit').oninput=()=>{timeLabel();invalidate()};
$$('.tinyseg button').forEach(b=>b.onclick=()=>{let p=b.parentElement;amenities[p.dataset.category]=Number(b.dataset.min);[...p.children].forEach(a=>a.classList.toggle('active',a===b));invalidate()});
$$('[data-cat]').forEach(x=>x.onchange=invalidate);
$('#budget').oninput=$('#rooms').onchange=()=>{renderSources();renderResults();renderMap()};$('#sort').onchange=()=>renderResults();
function calculateRoute(){if(!point||!ready||step!==4)return;const filters={};$$('[data-cat]:checked').forEach(x=>filters[x.dataset.cat]=amenities[x.dataset.cat]);$('#calculate').disabled=true;statusText('Рассчитываю дорогу и окружение…');worker.postMessage({type:'calculate',id:++rid,lat:point.lat,lon:point.lon,mode,limit:Number($('#limit').value),amenities:filters,listings:catalog})};
$('#calculate').onclick=()=>setStep(4);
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
 for(const v of [...saved].sort((a,b)=>a.price-b.price)){const row=el('div','listing');let title=el('strong','',v.title),a=el('a','','Оригинал ↗');a.href=staySafe(v.url);a.target='_blank';a.rel='noopener noreferrer';const rm=el('button','remove','Удалить');rm.type='button';rm.onclick=()=>{saved=saved.filter(x=>x.id!==v.id);persist()};row.append(title,el('strong','',v.price.toLocaleString('ru')+' BYN'),el('span','muted',v.minutes===null?'Время не указано':v.minutes+' мин'),a,rm);r.append(row)}}
function persist(){try{localStorage.setItem('hata-saved-v1',JSON.stringify(saved))}catch{statusText('Не удалось сохранить в браузере')}renderSaved()}
$('#save-form').onsubmit=e=>{e.preventDefault();const url=staySafe($('#listing-url').value);if(!url)return;const mins=$('#listing-minutes').value;const price=Number($('#listing-price').value);if(!price||!Number.isFinite(price))return;saved.push({id:crypto.randomUUID(),url,title:$('#listing-title').value,price,minutes:mins===''?null:Number(mins)});persist();e.target.reset()};
function showSaved(){const s=$('#saved');s.hidden=false;$('#nav-saved').classList.add('selected');$('#nav-search').classList.remove('selected');s.scrollIntoView({behavior:'smooth'});renderSaved()}
$('#show-saved').onclick=showSaved;$('#nav-saved').onclick=showSaved;$('#hide-saved').onclick=$('#nav-search').onclick=()=>{$('#saved').hidden=true;$('#nav-search').classList.add('selected');$('#nav-saved').classList.remove('selected');window.scrollTo({top:0,behavior:'smooth'})};
renderSaved();renderSources();

const cleanText=(x,max=160)=>typeof x==='string'?x.trim().slice(0,max):'';
function sanitizeListings(input){const rows=Array.isArray(input)?input:input?.listings;if(!Array.isArray(rows))throw Error('Нужен массив listings');if(rows.length>2000)throw Error('Не более 2000 объявлений за загрузку');let list=[],seen=new Set();for(const a of rows){if(!a||typeof a!=='object')continue;const lat=Number(a.lat),lon=Number(a.lon),price=Number(a.price),rooms=Number(a.rooms),url=staySafe(a.url),title=cleanText(a.title||a.address),source=cleanText(a.source,80)||'Личный список';if(!Number.isFinite(lat)||!Number.isFinite(lon)||lat<53.76||lat>54.03||lon<27.28||lon>27.84||!Number.isFinite(price)||price<=0||price>100000||!Number.isInteger(rooms)||rooms<1||rooms>20||!url||!title||seen.has(url)||a.currency&&a.currency!=='BYN')continue;seen.add(url);list.push({lat,lon,price,rooms,url,title,source,updated:cleanText(a.updated,40),area:Number.isFinite(Number(a.area))&&Number(a.area)>0?Number(a.area):null});}return list;}
function refreshCatalog(){const seen=new Set();catalog=[...personal,...feed].filter(x=>!seen.has(x.url)&&seen.add(x.url)).slice(0,2000);$('#feed-status').textContent=feed.length+' в подборке · '+personal.length+' личных. '+(feed.length?'Снимок публичных ссылок, не онлайн-каталог.':'Автоматический источник ещё не подключён.');invalidate();renderResults();renderMap();if(step===4&&point&&ready)calculateRoute()}
try{personal=sanitizeListings(JSON.parse(localStorage.getItem('hata-catalog-v1')||'[]'))}catch{};
function savePersonal(){try{localStorage.setItem('hata-catalog-v1',JSON.stringify(personal))}catch{statusText('Не удалось сохранить список')}refreshCatalog()}
$('#listing-import').onchange=async e=>{try{const file=e.target.files[0];if(!file)return;if(file.size>2e6)throw Error('Максимальный размер файла 2 МБ');let items=sanitizeListings(JSON.parse(await file.text()));if(!items.length)throw Error('Нет корректных объявлений: проверь поля lat, lon, price, rooms, url, title');personal=sanitizeListings([...items,...personal].slice(0,2000));savePersonal();statusText('Загружено '+items.length+' объявлений. Нажми поиск.')}catch(err){statusText('Импорт: '+err.message)}finally{e.target.value=''}};
$('#flat-form').onsubmit=e=>{e.preventDefault();if(!ready){statusText('Дождись загрузки адресов');return}const q=norm($('#flat-address').value).split(' ').filter(x=>!['минск','ул','улица','проспект','пр'].includes(x));let found=addresses.find(a=>q.every(v=>norm(a[0]).split(' ').includes(v)));if(!found){statusText('Адрес не найден, уточни улицу и номер дома');return}const v=sanitizeListings([{lat:found[1],lon:found[2],title:found[0],price:$('#flat-price').value,rooms:$('#flat-rooms').value,url:$('#flat-url').value,source:'Личный список',updated:new Date().toISOString().slice(0,10)}]);if(!v.length){statusText('Проверь цену, количество комнат и ссылку');return}personal=sanitizeListings([...v,...personal].slice(0,2000));savePersonal();e.target.reset();statusText('Квартира добавлена. Нажми поиск.')};
function filteredFlats(){const budget=Number($('#budget').value),rooms=Number($('#rooms').value),byPrice=$('#sort').value==='price'||!calculated;return (calculated?flats:point?[]:catalog).filter(x=>(!budget||x.price<=budget)&&(!rooms||(rooms===4?x.rooms>=4:x.rooms===rooms))).sort((a,b)=>byPrice?a.price-b.price||(a.seconds??0)-(b.seconds??0):a.seconds-b.seconds||a.price-b.price)}
const legNames={walk:'Пешком',car:'Автомобиль',subway:'Метро',train:'Поезд',surface:'Наземный транспорт',bus:'Автобус',trolleybus:'Троллейбус',tram:'Трамвай'};
function routeText(a){if(!a.route)return '';if(!a.route.rides)return mode==='car'?'На автомобиле':'Пешком';return a.route.legs.filter(x=>x.type!=='walk'&&x.type!=='car').map(x=>(legNames[x.type]||'Транспорт')+(x.ref?' '+x.ref:'')).join(' → ')+' · пересадок: '+a.route.transfers}
function showRoute(a){if(!a.route)return;activeFlat=a;routeLayer.clearLayers();const bounds=L.latLngBounds([a.lat,a.lon],[point.lat,point.lon]);for(const leg of a.route.legs){if(leg.points.length>1){const color=leg.type==='walk'?'#41566a':leg.type==='car'?'#3157b7':'#2454c2';L.polyline(leg.points,{color,weight:leg.type==='walk'?4:6,dashArray:leg.type==='walk'?'5 7':null,opacity:.88}).addTo(routeLayer);for(const p of leg.points)bounds.extend(p);if(!['walk','car'].includes(leg.type)){for(const [i,p] of [leg.boarding||leg.points[0],leg.alighting||leg.points.at(-1)].entries())L.circleMarker(p,{radius:6,color:'#fff',weight:2,fillColor:'#2454c2',fillOpacity:1}).addTo(routeLayer).bindTooltip((i?'Выход':'Посадка')+' · '+(legNames[leg.type]||'Транспорт')+(leg.ref?' '+leg.ref:'')+(i&&leg.to?' · '+leg.to:!i&&leg.from?' · '+leg.from:''))}}}map.fitBounds(bounds.pad(.18),{padding:[30,30],maxZoom:16});}
function renderAmenities(){
 if(!poiLayer||!outlineLayer)return;poiLayer.clearLayers();outlineLayer.clearLayers();if(step!==4||!calculated)return;
 const checked=new Set($$('[data-cat]:checked').map(x=>x.dataset.cat));if(!checked.size)return;
 const matches=filteredFlats();const anchors=matches.length?matches:results.slice(0,150);
 const near=(p)=>anchors.some(a=>Math.abs(p[0]-a.lat)<.02&&Math.abs(p[1]-a.lon)<.035);
 if(checked.has('shop'))for(const [y,x,name] of shops)if(near([y,x]))L.circleMarker([y,x],{radius:6,fillColor:'#b76914',color:'#fff',weight:2,fillOpacity:1}).addTo(poiLayer).bindTooltip(typeof name==='string'?name:'Крупный магазин · примерная точка доступа');
 for(const [kind,pts] of mapFeatures){const isPark=kind==='park',isWater=kind==='waterFill'||kind==='river';if(!(isPark&&checked.has('park')||isWater&&checked.has('water'))||!pts.some(near))continue;const options={color:isPark?'#198046':'#1479b1',weight:2,fillColor:isPark?'#6cbd78':'#51afe2',fillOpacity:.12,interactive:false};(kind==='river'?L.polyline(pts,options):L.polygon(pts,options)).addTo(outlineLayer)}
}
function flatCard(a){const card=el('div','flat-card');const line=el('div','flat-line');line.append(el('strong','flat-price',a.price.toLocaleString('ru')+' BYN/мес.'),el('span','commute',Number.isFinite(a.min)?a.min+' мин до работы':'Без расчёта'));card.append(line,el('h3','',a.title),el('p','muted',a.rooms+' комн.'+(a.area?' · '+a.area+' м²':'')+' · '+a.source+(a.updated?' · '+a.updated.split('-').reverse().join('.'):'')));const n=Object.entries(a.near||{}).map(([k,v])=>({park:'Парк',shop:'Магазин',water:'Вода'}[k])+' '+v+' мин').join(' · ');if(n)card.append(el('p','muted',n));if(a.route){card.append(el('p','route-summary',routeText(a)));const detail=el('details','route-steps');detail.append(el('summary','','Дорога по шагам'));for(const leg of a.route.legs){detail.append(el('p','muted',(legNames[leg.type]||'Транспорт')+(leg.ref?' '+leg.ref:'')+' · '+Math.max(1,Math.ceil(leg.seconds/60))+' мин'+(leg.stops?' · '+leg.stops+' ост.':'')+(leg.from?' · '+leg.from:'')+(leg.to?' → '+leg.to:'')))}if(mode==='car')detail.append(el('p','muted','В общем времени учтено 5 мин на парковку.'));if(a.route.rides&&a.route.legs.some(l=>!['walk','car'].includes(l.type)&&!l.ref))detail.append(el('p','muted','Для части маршрутов в OSM не указан номер.'));card.append(detail)}const actions=el('div','flat-actions'), link=el('a','outline','Оригинал ↗');link.href=a.url;link.target='_blank';link.rel='noopener noreferrer';const b=el('button','outline',saved.some(x=>x.url===a.url)?'Сохранено':'Сохранить');b.onclick=()=>{if(!saved.some(x=>x.url===a.url)){saved.push({id:crypto.randomUUID(),title:a.title,url:a.url,price:a.price,minutes:a.min??null});persist()}b.textContent='Сохранено'};if(a.route){const routeButton=el('button','outline route-button','Маршрут');routeButton.onclick=()=>showRoute(a);actions.append(routeButton)}actions.append(link,b);card.append(actions);return card}
function renderResults(){const v=filteredFlats();$('#flat-count').textContent=v.length;$('#sort-row').hidden=view==='areas';if(view==='areas'){renderAreas();return}const r=$('#results');r.replaceChildren();if(!v.length){const p=el('div','empty');p.append(el('h3','',!catalog.length?'Нет подключённой базы квартир':calculated?'Нет квартир по этим фильтрам':point?'Рассчитай дорогу':'Нет квартир по бюджету'),el('p','',!catalog.length?'Подключи разрешённую выгрузку или добавь свой список.':calculated?'Предложений в начальной подборке мало. Попробуй увеличить бюджет или время дороги.':point?'Нажми «Показать варианты» или измени фильтры.':'Измени бюджет или количество комнат.'));if(calculated&&results.length){const b=el('button','outline','Посмотреть подходящие районы');b.onclick=()=>setView('areas');p.append(b)}r.append(p);return}r.append(el('div','result-summary',v.length+' '+(v.length%10===1&&v.length%100!==11?'вариант':v.length%10>=2&&v.length%10<=4&&!(v.length%100>=12&&v.length%100<=14)?'варианта':'вариантов')+(calculated?' · с расчётом дороги':' · начальная подборка')+' · цену и доступность уточни у источника'));for(const a of v){const c=flatCard(a);c.onclick=e=>{if(e.target.closest('a,button,details,summary'))return;if(a.route)showRoute(a);else map.setView([a.lat,a.lon],15);};r.append(c)}}
function renderMap(){flatLayer.clearLayers();routeLayer.clearLayers();if(step!==4){areaLayer.clearLayers();poiLayer.clearLayers();outlineLayer.clearLayers();routeLayer.clearLayers();$('#legend').hidden=true;return}renderAmenities();if(activeFlat&&view==='flats'&&filteredFlats().some(x=>x.url===activeFlat.url))showRoute(activeFlat);if(view==='areas'){renderAreasMap();return}if(calculated)renderAreasMap();else{areaLayer.clearLayers();$('#legend').hidden=true}for(const a of filteredFlats()){const label=el('span','price-tag',a.price.toLocaleString('ru')+' р.');L.marker([a.lat,a.lon],{icon:L.divIcon({html:label,className:'flat-pin',iconSize:[80,30],iconAnchor:[40,15]})}).addTo(flatLayer).bindPopup(flatCard(a),{maxWidth:290}).on('click',()=>showRoute(a))}}
function setView(val){view=val;$('#flat-tab').classList.toggle('active',val==='flats');$('#area-tab').classList.toggle('active',val==='areas');renderResults();renderMap()}for(const [id,val] of [['flat-tab','flats'],['area-tab','areas']])$("#"+id).onclick=()=>setView(val);
fetch('data/listings.json?v=20261226').then(r=>{if(!r.ok)throw Error(r.status);return r.json()}).then(data=>{feed=sanitizeListings(data);refreshCatalog()}).catch(()=>refreshCatalog());refreshCatalog();syncWizard();
