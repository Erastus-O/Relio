/* CUSTOMER MAP (Find services)
 * An Uber-style search: the "Get a service" panel on the left, a real map on the right.
 *  - Leaflet (vendor/leaflet) draws the map from the tiles set in RELIO_CONFIG.map.
 *  - Geo turns what the customer types into a location (postcodes.io for postcodes, Photon
 *    for addresses and places) and a dropped pin back into the nearest postcode.
 *  - Route asks OSRM for the drive from a provider's public base to the service address.
 *  - LiveFeed shows pros moving nearby: simulated in demo mode, your real-time feed in API mode.
 * The marketplace rules don't change: discover() still decides who covers the address and in
 * what order. Businesses that keep their base private get no pin and no route, and live pros
 * are anonymous. Lookups are cached and only made when the customer types, picks or moves.
 */
const MAPC=Object.assign({tiles:'',attribution:'',postcodes:'',places:'',routes:'',liveFeed:''},(window.RELIO_CONFIG||{}).map||{});
const MAP_HOME=[52.64,-0.2];
/* An address further than this from every pilot postcode area is outside coverage. */
const OUT_OF_AREA_KM=15;

/* The marketplace data works in a km grid (kmOf); the map works in latitude and longitude. */
function llOf(p){return p.lat!=null?[p.lat,p.lng]:[52.86-p.y/111.3,p.x/67.6-0.55]}
function kmBetween(a,b){const R=6371,r=Math.PI/180;const dLat=(b[0]-a[0])*r,dLng=(b[1]-a[1])*r;const h=Math.sin(dLat/2)**2+Math.cos(a[0]*r)*Math.cos(b[0]*r)*Math.sin(dLng/2)**2;return 2*R*Math.asin(Math.sqrt(h))}
function bearing(a,b){const r=Math.PI/180;const y=Math.sin((b[1]-a[1])*r)*Math.cos(b[0]*r);const x=Math.cos(a[0]*r)*Math.sin(b[0]*r)-Math.sin(a[0]*r)*Math.cos(b[0]*r)*Math.cos((b[1]-a[1])*r);return (Math.atan2(y,x)/r+360)%360}
function locFromLL(lat,lng,o){const k=kmOf(lat,lng);const d=nearestDistrict(k);
  return {x:k.x,y:k.y,lat:+lat.toFixed(6),lng:+lng.toFixed(6),d,out:dist2(k,DXY[d])>OUT_OF_AREA_KM,label:o.label,src:o.src,prec:o.prec,pc:o.pc||null}}

/* ---------- address search ---------- */
const Geo={cache:new Map(),
  async get(url,ms=6000){if(this.cache.has(url))return this.cache.get(url);const c=new AbortController();const t=setTimeout(()=>c.abort(),ms);
    try{const r=await fetch(url,{signal:c.signal});if(!r.ok)throw new Error('HTTP '+r.status);const j=await r.json();this.cache.set(url,j);return j}finally{clearTimeout(t)}},
  isPc(q){return /^[A-Z]{1,2}\d[A-Z\d]?(\s*\d[A-Z]{0,2})?$/i.test(q.trim())},
  /** Up to 6 suggestions: {label, sub, lat?, lng?, pc?}. Postcodes are looked up when picked. */
  async suggest(q){q=q.trim();if(q.length<2)return [];const pcs=[],places=[];const jobs=[];
    if(this.isPc(q)&&MAPC.postcodes)jobs.push(this.get(`${MAPC.postcodes}/postcodes/${encodeURIComponent(q)}/autocomplete?limit=5`).then(j=>(j.result||[]).forEach(pc=>pcs.push({label:pc,sub:'Postcode',pc}))).catch(()=>{}));
    if(MAPC.places&&q.length>=3)jobs.push(this.get(`${MAPC.places}/api/?q=${encodeURIComponent(q)}&limit=6&lang=en&lat=${MAP_HOME[0]}&lon=${MAP_HOME[1]}&bbox=-8.7,49.8,1.8,60.9`).then(j=>(j.features||[]).forEach(f=>{const p=f.properties||{};if(p.countrycode&&p.countrycode!=='GB')return;
      const [lng,lat]=f.geometry.coordinates;const main=p.housenumber&&p.street?`${p.housenumber} ${p.street}`:p.name||p.street||p.city;if(!main)return;
      const sub=[p.name&&p.street&&!p.housenumber?p.street:null,p.city||p.town||p.village||p.district,p.county,p.postcode].filter((x,i,a)=>x&&x!==main&&a.indexOf(x)===i).join(', ');
      places.push({label:main,sub:sub||'Place',lat,lng,pc:p.postcode||null})})).catch(()=>{}));
    await Promise.all(jobs);const seen=new Set();return [...pcs,...places].filter(x=>{const k=(x.label+'|'+x.sub).toLowerCase();if(seen.has(k))return false;seen.add(k);return true}).slice(0,6)},
  /** Adds the coordinates to a postcode suggestion. */
  async resolve(it){if(it.lat!=null)return it;const j=await this.get(`${MAPC.postcodes}/postcodes/${encodeURIComponent(it.pc)}`);const r=j.result;
    return {...it,lat:r.latitude,lng:r.longitude,sub:[r.admin_ward,r.admin_district].filter(Boolean).join(', ')||it.sub}},
  /** The nearest postcode to a point, or null. */
  async reverse(lat,lng){try{const j=await this.get(`${MAPC.postcodes}/postcodes?lon=${lng.toFixed(5)}&lat=${lat.toFixed(5)}&limit=1&radius=1000`);const r=(j.result||[])[0];
    if(r)return {pc:r.postcode,area:r.admin_ward||r.parish||r.admin_district||''}}catch(e){}return null}};

/* ---------- routes ---------- */
const Route={cache:new Map(),
  /** Driving route between two [lat,lng] points: {path, min, km, road}. Falls back to a straight-line estimate. */
  async between(a,b){const k=[a,b].map(p=>p.map(n=>n.toFixed(4)).join(',')).join(';');if(this.cache.has(k))return this.cache.get(k);let r=null;
    try{if(MAPC.routes){const j=await Geo.get(`${MAPC.routes}/route/v1/driving/${a[1]},${a[0]};${b[1]},${b[0]}?overview=full&geometries=geojson`,8000);const x=j.routes&&j.routes[0];
      if(x)r={path:x.geometry.coordinates.map(([lng,lat])=>[lat,lng]),min:Math.max(1,Math.round(x.duration/60)),km:x.distance/1000,road:true}}}catch(e){}
    if(!r){const km=kmBetween(a,b);r={path:[a,b],min:Math.max(1,Math.round(km*1.3/40*60)),km:km*1.3,road:false}}
    this.cache.set(k,r);return r}};

/* ---------- live pros ---------- */
/* Pros moving near the service location, like cars on a ride app. Only pros within about 10 km
 * are shown, nobody is named, and updates stop when the map isn't on screen or the tab is hidden.
 * Demo mode simulates them on real roads. API mode connects to RELIO_CONFIG.map.liveFeed:
 *   sends    {"type":"watch","lat":52.67,"lng":-0.17,"radiusKm":10,"category":"cleaning"}
 *   receives {"type":"pros","pros":[{"id":"p1","lat":52.66,"lng":-0.18,"heading":90}]}
 * Your backend decides which pros to include and how often to send (every few seconds). */
const LiveFeed={key:'',on:null,timer:null,ws:null,pros:[],
  watch(center,cat,onUpdate){const key=center.map(n=>n.toFixed(3)).join(',')+'|'+cat;this.on=onUpdate;if(key===this.key)return;this.stop();this.key=key;
    if(!DataStore.demo){if(MAPC.liveFeed)this.connect(center,cat);return}
    this.simulate(center,cat)},
  connect(center,cat){try{const ws=new WebSocket(MAPC.liveFeed);this.ws=ws;
    ws.onopen=()=>ws.send(JSON.stringify({type:'watch',lat:center[0],lng:center[1],radiusKm:10,category:cat}));
    ws.onmessage=e=>{try{const m=JSON.parse(e.data);if(m.type==='pros'&&this.on)this.on(m.pros)}catch(_){}}}catch(e){}},
  stop(){clearInterval(this.timer);this.timer=null;if(this.ws){try{this.ws.close()}catch(_){}this.ws=null}this.key='';this.pros=[];if(this.on)this.on([])},
  simulate(center,cat){const R=rng(hashStr(this.key));const near=()=>{const a=R()*Math.PI*2,d=1.2+R()*6;return [center[0]+Math.sin(a)*d/111.3,center[1]+Math.cos(a)*d/67.6]};
    const n=cat==='tutoring'?2:5;
    this.pros=Array.from({length:n},(_,i)=>{const a=near(),b=near();const p={id:'demo'+i,path:[a,b],i:0,f:R(),dir:1,lat:a[0],lng:a[1],heading:bearing(a,b)};
      Route.between(a,b).then(r=>{if(r.road&&r.path.length>1){p.path=r.path;p.i=Math.floor(R()*(r.path.length-1));p.f=0}});return p});
    const kmPerTick=.035;const key=this.key;
    const tick=()=>{if(this.key!==key||document.hidden)return;
      this.pros.forEach(p=>{let left=kmPerTick;while(left>0){const A=p.path[p.i],B=p.path[p.i+p.dir]||null;if(!B){p.dir*=-1;continue}
        const seg=Math.max(kmBetween(A,B),1e-6);const rest=seg*(1-p.f);if(left<rest){p.f+=left/seg;left=0}else{left-=rest;p.i+=p.dir;p.f=0;if(p.i<=0||p.i>=p.path.length-1){p.i=Math.max(0,Math.min(p.path.length-1,p.i));p.dir*=-1}}}
        const A=p.path[p.i],B=p.path[p.i+p.dir]||A;p.lat=A[0]+(B[0]-A[0])*p.f;p.lng=A[1]+(B[1]-A[1])*p.f;if(A!==B)p.heading=bearing(A,B)});
      if(this.on)this.on(this.pros.map(({id,lat,lng,heading})=>({id,lat,lng,heading})))};
    tick();this.timer=setInterval(tick,1000)}};

/* ---------- map ---------- */
const RX_IC={
  car:'<svg viewBox="0 0 24 40" width="15" height="25" aria-hidden="true"><rect x="2" y="1.5" width="20" height="37" rx="6.5" fill="#fff" stroke="#1d1d1b" stroke-width="1.6"/><rect x="5" y="8" width="14" height="8" rx="2.4" fill="#1d1d1b"/><rect x="5.5" y="27" width="13" height="5" rx="1.8" fill="#1d1d1b" opacity=".7"/></svg>',
  locate:'<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg>',
  clock:'<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  person:'<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7"/></svg>',
  pin:'<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>',
  tag:'<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"/><circle cx="8" cy="8" r="1.5"/></svg>'};

const RelioMap={map:null,el:null,g:null,view:{pins:[],sel:null},fitKey:'',prog:false,routeKey:'',live:{},
  ensure(){if(this.map)return;const el=this.el=document.createElement('div');el.className='rx-canvas';el.style.cssText='position:absolute;inset:0';
    const map=this.map=L.map(el,{zoomControl:false,center:MAP_HOME,zoom:10,minZoom:6,maxZoom:18,worldCopyJump:false});
    L.control.zoom({position:'bottomright'}).addTo(map);
    L.tileLayer(MAPC.tiles,{attribution:MAPC.attribution,subdomains:'abcd',maxZoom:19,detectRetina:false}).addTo(map);
    map.attributionControl.setPrefix(false);map.attributionControl.addAttribution(DataStore.demo?'Moving pros are simulated (demo)':'');
    this.g={route:L.layerGroup().addTo(map),pins:L.layerGroup().addTo(map),live:L.layerGroup().addTo(map),loc:null};
    let still=null;map.on('zoomstart',()=>{clearTimeout(still);el.classList.add('rx-still')});map.on('zoomend',()=>{still=setTimeout(()=>el.classList.remove('rx-still'),80)});
    map.on('click',e=>{const D=S.disc;if(D&&D.pinMode){D.pinMode=false;rxSetLoc(e.latlng.lat,e.latlng.lng,'Map pin')}});
    map.on('moveend',()=>{if(this.prog)return;const D=S.disc;if(!D||!D.cat||!D.loc)return;const b=map.getBounds();const nw=kmOf(b.getNorth(),b.getWest()),se=kmOf(b.getSouth(),b.getEast());
      D.vb=[nw.x,nw.y,+(se.x-nw.x).toFixed(2),+(se.y-nw.y).toFixed(2)];D.moved=true;D.boundsSet=false;render()})},
  /** Called after every render: puts the one map back on the page and brings its layers up to date. */
  afterRender(){const slot=document.getElementById('rx-map-slot');if(!slot){LiveFeed.stop();return}
    if(typeof L==='undefined'){slot.innerHTML='<p class="rx-mapfail">The map couldn’t load. Search still works: type an address or postcode and press Search.</p>';return}
    this.ensure();slot.appendChild(this.el);this.quiet(()=>this.map.invalidateSize({pan:false}));this.sync()},
  quiet(fn){this.prog=true;try{fn()}finally{this.prog=false}},
  sync(){const D=S.disc,V=this.view,map=this.map;this.el.classList.toggle('rx-pinning',!!D.pinMode);
    if(D.loc){const ll=llOf(D.loc);if(!this.g.loc){this.g.loc=L.marker(ll,{icon:L.divIcon({className:'rx-locmk',html:'<span></span>',iconSize:[22,22],iconAnchor:[11,11]}),draggable:true,keyboard:false,zIndexOffset:1000,title:'Service address. Drag to move'}).addTo(map);
        this.g.loc.on('dragend',e=>{const p=e.target.getLatLng();rxSetLoc(p.lat,p.lng,'Map pin')})}
      else this.g.loc.setLatLng(ll);this.g.loc.bindTooltip(esc(D.loc.label),{permanent:true,direction:'right',offset:[14,0],className:'rx-tip'})}
    else if(this.g.loc){this.g.loc.remove();this.g.loc=null}
    this.g.pins.clearLayers();
    V.pins.forEach(p=>L.marker(llOf(p),{icon:L.divIcon({className:'',html:`<div class="rx-pin${p.sel?' sel':''}${p.kind==='cluster'?' cl':''}">${p.n}</div>`,iconSize:[30,30],iconAnchor:[15,15]}),title:p.title,riseOnHover:true,zIndexOffset:p.sel?500:0})
      .on('click',()=>{ACT.discSel({v:p.id});render()}).addTo(this.g.pins));
    const fk=JSON.stringify([D.cat,D.svcq,D.mode,D.date,D.time,D.loc&&llOf(D.loc),V.pins.map(p=>p.id)]);
    if(fk!==this.fitKey&&!D.boundsSet&&!D.moved){this.fitKey=fk;this.fit()}
    this.drawRoute();
    LiveFeed.watch(D.loc&&!D.loc.out?llOf(D.loc):MAP_HOME,D.cat||'all',ps=>this.drawLive(ps))},
  fit(){const D=S.disc;const pts=[...(D.loc?[llOf(D.loc)]:[]),...this.view.pins.map(llOf)];
    this.quiet(()=>{if(pts.length>1)this.map.fitBounds(pts,{padding:[70,70],maxZoom:14,animate:false});else if(pts.length===1)this.map.setView(pts[0],13,{animate:false});else this.map.setView(MAP_HOME,10,{animate:false})})},
  drawRoute(){const D=S.disc,s=this.view.sel;const key=s&&D.loc?JSON.stringify([s.ll,llOf(D.loc)]):'';if(key===this.routeKey)return;this.routeKey=key;this.g.route.clearLayers();
    if(!key){if(this.g.loc&&D.loc)this.g.loc.setTooltipContent(esc(D.loc.label));return}
    Route.between(s.ll,llOf(D.loc)).then(r=>{if(this.routeKey!==key)return;
      L.polyline(r.path,{color:'#fff',weight:8,opacity:.9,interactive:false}).addTo(this.g.route);
      L.polyline(r.path,{color:'#1d1d1b',weight:4,dashArray:r.road?null:'6 8',interactive:false}).addTo(this.g.route);
      L.circleMarker(s.ll,{radius:5,color:'#1d1d1b',weight:3,fillColor:'#fff',fillOpacity:1,interactive:false}).addTo(this.g.route);
      if(this.g.loc)this.g.loc.setTooltipContent(`<b>${r.min} min</b> ${r.road?'drive':'(estimate)'} from ${esc(s.name)}`)})},
  drawLive(ps){if(!this.map)return;const keep=new Set();
    ps.forEach(p=>{keep.add(p.id);let m=this.live[p.id];
      if(!m){m=this.live[p.id]=L.marker([p.lat,p.lng],{icon:L.divIcon({className:'rx-live',html:`<div class="rx-car">${RX_IC.car}</div>`,iconSize:[28,28],iconAnchor:[14,14]}),interactive:false,keyboard:false}).addTo(this.g.live)}
      else m.setLatLng([p.lat,p.lng]);const c=m.getElement()&&m.getElement().firstChild;if(c)c.style.transform=`rotate(${Math.round(p.heading||0)}deg)`});
    Object.keys(this.live).forEach(id=>{if(!keep.has(id)){this.live[id].remove();delete this.live[id]}})}};

/** Sets the service address from a point on the map (pin, drag, current location), then names it. */
function rxSetLoc(lat,lng,src,prec){const D=S.disc;const k=kmOf(lat,lng);const d=nearestDistrict(k);
  D.loc=locFromLL(lat,lng,{label:`Pinned location near ${GEO[d][2]}`,src,prec:prec||'about 50 m, confirm the address before booking'});
  Object.assign(D,{addrDraft:null,sel:null,vb:null,bounds:null,boundsSet:false,moved:false});discLogSearch();render();
  Geo.reverse(lat,lng).then(r=>{if(!r||!S.disc.loc||S.disc.loc.lat!==D.loc.lat)return;S.disc.loc.label=`Near ${r.pc}${r.area?', '+r.area:''}`;S.disc.loc.pc=r.pc;render()})}

/** Sets the service address from a search suggestion. */
async function rxPick(it){const D=S.disc;D.geo='busy';try{const r=await Geo.resolve(it);
    D.loc=locFromLL(r.lat,r.lng,{label:it.sub&&!['Postcode','Place'].includes(it.sub)?`${it.label}, ${it.sub}`:it.label,src:'Address search',prec:it.pc&&!r.sub?'postcode area, about 200 m':'address',pc:r.pc||it.pc||null});
    Object.assign(D,{addrDraft:null,sel:null,vb:null,bounds:null,boundsSet:false,moved:false});discLogSearch()}
  catch(e){D.geoErr='We couldn’t look up that address just now. Check your connection, or drop a pin on the map.'}
  D.geo=null;render()}

/** Search pressed with an address typed but not picked: use the best match. */
async function rxGeocodeTyped(q){const D=S.disc;D.geo='busy';render();let list=[];try{list=await Geo.suggest(q)}catch(e){}
  if(!list.length){D.geo=null;D.geoErr=`We couldn’t find “${q}”. Try a full postcode, like PE6 0JH, or drop a pin on the map.`;render();return}
  return rxPick(list[0])}

/* ---------- the "Get a service" panel ---------- */
function rxPanel(D){const M=S.mkt;const addr=D.addrDraft!=null?D.addrDraft:D.loc?D.loc.label:'';
  return `<h1 class="rx-h">Get a service</h1>
  <div class="rx-promo">${RX_IC.tag}<span>No platform fee on bookings during the pilot</span></div>
  <form class="rx-form" role="search" onsubmit="return false">
    <label class="rx-field"><span class="rx-ic rx-dot" aria-hidden="true"></span><span class="sr">What do you need?</span><input type="search" id="disc-q" list="disc-svcs" value="${esc(D.q)}" placeholder="What do you need?" autocomplete="off"></label>
    <datalist id="disc-svcs">${svcCatalog().map(x=>`<option value="${esc(x.name)}">${esc(M.cats[x.cat].name)} · ${x.provs.size} business${x.provs.size>1?'es':''}</option>`).join('')}${Object.values(M.cats).filter(c=>['enabled','pilot'].includes(c.status)).map(c=>`<option value="${esc(c.name)}">All ${esc(c.name.toLowerCase())} services</option>`).join('')}</datalist>
    <div class="rx-field rx-addr"><span class="rx-ic rx-sq" aria-hidden="true"></span><label class="sr" for="rx-addr">Service address</label>
      <input type="text" id="rx-addr" value="${esc(addr)}" placeholder="Service address or postcode" autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="rx-sugg">
      <button type="button" class="rx-icbtn" data-act="discDevice" aria-label="Use my current location" title="Use my current location">${RX_IC.locate}</button>
      <ul id="rx-sugg" class="rx-sugg" role="listbox" aria-label="Address suggestions" hidden></ul></div>
    <div class="rx-field rx-when"><span class="rx-ic" aria-hidden="true">${RX_IC.clock}</span><select data-disc="date" aria-label="When"><option value="">Any time</option>${DISC_DATES().map(d=>`<option value="${d}" ${D.date===d?'selected':''}>${fmtD(d)}</option>`).join('')}</select>${D.date?`<select data-disc="time" aria-label="Time"><option value="">Any time of day</option>${DISC_TIMES.map(t=>`<option ${D.time===t?'selected':''}>${t}</option>`).join('')}</select>`:''}</div>
    <div class="rx-row"><label class="rx-pill">${RX_IC.person}<select data-disc="mode" aria-label="How the service is delivered"><option value="all">All ways</option>${Object.entries(MODE_L).map(([k,l])=>`<option value="${k}" ${D.mode===k?'selected':''}>${l}</option>`).join('')}</select></label>
      <button type="button" class="rx-pill ${D.pinMode?'on':''}" data-act="discPinMode" aria-pressed="${!!D.pinMode}">${RX_IC.pin}${D.pinMode?'Now click the map':'Drop a pin'}</button></div>
    <div id="disc-pcerr" class="ferr" role="alert">${D.geoErr?esc(D.geoErr):''}</div>
    ${D.loc&&!D.geoErr?`<p class="rx-locnote">${D.loc.out?'<b>Outside the pilot area.</b> ':''}${esc(D.loc.src)} · ${esc(D.loc.prec)}</p>`:''}
    ${D.perm==='denied'?'<p class="rx-locnote">Location access is off. Type an address or drop a pin instead; everything still works.</p>':''}
    <button type="button" class="btn rx-go" data-act="discGo" ${D.geo==='busy'?'disabled':''}>${D.geo==='busy'?'Finding the address…':'Search'}</button>
  </form>`}

/** Page layout: panel and results on the left, the map on the right (stacked on small screens). */
function rxLayout(panel,results,overlay){return `<div class="rx">
  <section class="rx-card" aria-label="Get a service">${panel}</section>
  <div class="rx-map"><div id="rx-map-slot" class="rx-slot"></div>${overlay||''}</div>
  <div class="rx-results" aria-live="polite">${results}</div></div>`}

/* ---------- address autocomplete ---------- */
(function(){let timer=null,items=[],active=-1,seq=0;
  const box=()=>document.getElementById('rx-sugg'),inp=()=>document.getElementById('rx-addr');
  const close=()=>{const b=box(),i=inp();items=[];active=-1;if(b){b.hidden=true;b.innerHTML=''}if(i)i.setAttribute('aria-expanded','false')};
  const draw=()=>{const b=box(),i=inp();if(!b||!i)return;if(!items.length){close();return}
    b.innerHTML=items.map((it,k)=>`<li role="option" id="rx-o${k}" class="rx-opt${k===active?' on':''}" aria-selected="${k===active}" data-k="${k}"><span class="rx-optic" aria-hidden="true">${it.pc&&it.sub==='Postcode'?RX_IC.pin:RX_IC.pin}</span><span><b>${esc(it.label)}</b><small>${esc(it.sub||'')}</small></span></li>`).join('');
    b.hidden=false;i.setAttribute('aria-expanded','true');if(active>=0)i.setAttribute('aria-activedescendant','rx-o'+active);else i.removeAttribute('aria-activedescendant')};
  const pick=k=>{const it=items[k];close();if(it)rxPick(it)};
  document.addEventListener('input',e=>{
    if(e.target.id==='disc-q'&&S.disc){S.disc.q=e.target.value;return}
    if(e.target.id!=='rx-addr'||!S.disc)return;const q=e.target.value;S.disc.addrDraft=q;S.disc.geoErr=null;clearTimeout(timer);
    if(q.trim().length<2){close();return}
    timer=setTimeout(async()=>{const my=++seq;let r=[];try{r=await Geo.suggest(q)}catch(_){}if(my!==seq||!inp()||inp().value!==q)return;items=r;active=-1;draw()},250)});
  document.addEventListener('keydown',e=>{
    if(e.target.id==='rx-addr'){const open=items.length>0;
      if(e.key==='ArrowDown'&&open){e.preventDefault();active=(active+1)%items.length;draw();return}
      if(e.key==='ArrowUp'&&open){e.preventDefault();active=(active-1+items.length)%items.length;draw();return}
      if(e.key==='Escape'&&open){e.preventDefault();close();return}
      if(e.key==='Enter'){e.preventDefault();if(open&&active>=0){pick(active);return}close();ACT.discGo();render();return}}
    if(e.target.id==='disc-q'&&e.key==='Enter'){e.preventDefault();ACT.discGo();render()}});
  document.addEventListener('mousedown',e=>{const o=e.target.closest&&e.target.closest('.rx-opt');if(o){e.preventDefault();pick(+o.dataset.k);return}
    if(!(e.target.closest&&e.target.closest('.rx-addr')))close()});})();

/* ---------- actions that change with a real map ---------- */
(function(){const goBase=DISC_ACT.discGo;
Object.assign(DISC_ACT,{
  discGo:()=>{const D=S.disc;D.geoErr=null;goBase();const i=document.getElementById('rx-addr');const t=(i?i.value:D.addrDraft||'').trim();
    if(t&&(!D.loc||t!==D.loc.label)){D.addrDraft=t;rxGeocodeTyped(t);return}
    if(!t&&D.cat&&!D.loc)D.geoErr='Add the address where the service should happen.'},
  discPermAllow:()=>{const D=S.disc;S.modal=null;
    if(!navigator.geolocation){D.perm='denied';return}
    D.geo='busy';navigator.geolocation.getCurrentPosition(p=>{D.perm='granted';D.geo=null;const acc=Math.round(p.coords.accuracy||0);
        rxSetLoc(p.coords.latitude,p.coords.longitude,'Current location',acc?`accurate to about ${acc>=1000?(acc/1000).toFixed(1)+' km':acc+' m'}`:'approximate')},
      ()=>{D.perm='denied';D.geo=null;render()},{enableHighAccuracy:false,timeout:10000,maximumAge:60000})},
  discRecenter:()=>{Object.assign(S.disc,{vb:null,moved:false,bounds:null,boundsSet:false});RelioMap.fitKey=''},
  discBoundsClear:()=>{Object.assign(S.disc,{bounds:null,vb:null,boundsSet:false,moved:false});RelioMap.fitKey=''},
  discSetHere:()=>{const c=RelioMap.map&&RelioMap.map.getCenter();if(!c)return;rxSetLoc(c.lat,c.lng,'Map pin');return false}});
DISC_MODALS.discPerm=()=>({title:'Use your current location?',sub:'Your browser will ask for permission. We use it once, to set the service address. It isn’t stored or shared.',body:'<p class="small">If you’d rather not, type an address or postcode, or drop a pin on the map instead.</p>',foot:'<button class="btn" data-act="discPermDeny">Not now</button><button class="btn primary" data-act="discPermAllow">Use my location</button>'});})();
