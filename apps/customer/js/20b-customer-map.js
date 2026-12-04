/* CUSTOMER MAP (Find services)
 * The real, interactive map behind the Find services results. The screen around it (search,
 * service location, filters, results panel, map buttons) is unchanged; only the map is new.
 *  - Leaflet (vendor/leaflet) draws the map from the tiles set in RELIO_CONFIG.map.
 *  - The service location is the black square. Drag it, or use "Drop a pin", to move it;
 *    the nearest postcode then names it (postcodes.io).
 *  - Numbered pins are the businesses in the results, in the same order. Selecting one draws
 *    the driving route and time from its base to the service location (OSRM).
 *  - Businesses that keep their base private get no pin and no route, as before.
 * discover() still decides who covers the address and in what order. Lookups are cached and
 * only made when the customer picks or moves something.
 */
const MAPC=Object.assign({tiles:'',attribution:'',postcodes:'',routes:''},(window.RELIO_CONFIG||{}).map||{});
const MAP_HOME=[52.64,-0.2];
/* An address further than this from every pilot postcode area is outside coverage. */
const OUT_OF_AREA_KM=15;

/* The marketplace data works in a km grid (kmOf); the map works in latitude and longitude. */
function llOf(p){return p.lat!=null?[p.lat,p.lng]:[52.86-p.y/111.3,p.x/67.6-0.55]}
function kmBetween(a,b){const R=6371,r=Math.PI/180;const dLat=(b[0]-a[0])*r,dLng=(b[1]-a[1])*r;const h=Math.sin(dLat/2)**2+Math.cos(a[0]*r)*Math.cos(b[0]*r)*Math.sin(dLng/2)**2;return 2*R*Math.asin(Math.sqrt(h))}

const MapNet={cache:new Map(),
  async get(url,ms=6000){if(this.cache.has(url))return this.cache.get(url);const c=new AbortController();const t=setTimeout(()=>c.abort(),ms);
    try{const r=await fetch(url,{signal:c.signal});if(!r.ok)throw new Error('HTTP '+r.status);const j=await r.json();this.cache.set(url,j);return j}finally{clearTimeout(t)}},
  /** The nearest postcode to a point, or null. */
  async reverse(lat,lng){if(!MAPC.postcodes)return null;try{const j=await this.get(`${MAPC.postcodes}/postcodes?lon=${lng.toFixed(5)}&lat=${lat.toFixed(5)}&limit=1&radius=1000`);const r=(j.result||[])[0];
    if(r)return {pc:r.postcode,area:r.admin_ward||r.parish||r.admin_district||''}}catch(e){}return null},
  /** Driving route between two [lat,lng] points: {path, min, road}. Falls back to a straight-line estimate. */
  async route(a,b){let r=null;
    try{if(MAPC.routes){const j=await this.get(`${MAPC.routes}/route/v1/driving/${a[1].toFixed(5)},${a[0].toFixed(5)};${b[1].toFixed(5)},${b[0].toFixed(5)}?overview=full&geometries=geojson`,8000);const x=j.routes&&j.routes[0];
      if(x)r={path:x.geometry.coordinates.map(([lng,lat])=>[lat,lng]),min:Math.max(1,Math.round(x.duration/60)),road:true}}}catch(e){}
    if(!r){const km=kmBetween(a,b)*1.3;r={path:[a,b],min:Math.max(1,Math.round(km/40*60)),road:false}}return r}};

const RelioMap={map:null,el:null,g:null,view:{pins:[],sel:null},fitKey:'',prog:false,routeKey:'',
  ensure(){if(this.map)return;const el=this.el=document.createElement('div');el.className='rx-canvas';el.style.cssText='position:absolute;inset:0';
    const map=this.map=L.map(el,{zoomControl:false,center:MAP_HOME,zoom:10,minZoom:6,maxZoom:18});
    L.tileLayer(MAPC.tiles,{attribution:MAPC.attribution,subdomains:'abcd',maxZoom:19}).addTo(map);
    map.attributionControl.setPrefix(false);map.attributionControl.addAttribution('No private bases shown');
    this.g={route:L.layerGroup().addTo(map),pins:L.layerGroup().addTo(map),loc:null};
    map.on('click',e=>{const D=S.disc;if(D&&D.pinMode){D.pinMode=false;rxSetLoc(e.latlng.lat,e.latlng.lng)}});
    map.on('moveend',()=>{if(this.prog)return;const D=S.disc;if(!D||!D.cat||!D.loc)return;const b=map.getBounds();const nw=kmOf(b.getNorth(),b.getWest()),se=kmOf(b.getSouth(),b.getEast());
      D.vb=[+nw.x.toFixed(2),+nw.y.toFixed(2),+(se.x-nw.x).toFixed(2),+(se.y-nw.y).toFixed(2)];if(!D.moved){D.moved=true;D.boundsSet=false;render()}})},
  /** Called after every render: puts the one map back on the page and brings its layers up to date. */
  afterRender(){const slot=document.getElementById('rx-map-slot');if(!slot)return;
    if(typeof L==='undefined'){slot.innerHTML='<p class="rx-mapfail">The map couldn’t load. The results list still works.</p>';return}
    this.ensure();slot.appendChild(this.el);this.quiet(()=>this.map.invalidateSize({pan:false}));this.sync()},
  quiet(fn){this.prog=true;try{fn()}finally{this.prog=false}},
  sync(){const D=S.disc,V=this.view,map=this.map;this.el.classList.toggle('rx-pinning',!!D.pinMode);
    if(D.loc){const ll=llOf(D.loc);if(!this.g.loc){this.g.loc=L.marker(ll,{icon:L.divIcon({className:'rx-locmk',html:'<span></span>',iconSize:[22,22],iconAnchor:[11,11]}),draggable:true,keyboard:false,zIndexOffset:1000,title:'Service location. Drag to move'}).addTo(map);
        this.g.loc.on('dragend',e=>{const p=e.target.getLatLng();rxSetLoc(p.lat,p.lng)})}
      else this.g.loc.setLatLng(ll)}
    else if(this.g.loc){this.g.loc.remove();this.g.loc=null}
    this.g.pins.clearLayers();
    V.pins.forEach(p=>L.marker(llOf(p),{icon:L.divIcon({className:'',html:`<div class="rx-pin${p.sel?' sel':''}${p.kind==='cluster'?' cl':''}">${p.n}</div>`,iconSize:[30,30],iconAnchor:[15,15]}),title:p.title,riseOnHover:true,zIndexOffset:p.sel?500:0})
      .on('click',()=>{ACT.discSel({v:p.id});render()}).addTo(this.g.pins));
    const fk=JSON.stringify([D.cat,D.svcq,D.mode,D.date,D.time,D.loc&&llOf(D.loc),V.pins.map(p=>p.id)]);
    if(!D.vb&&!D.moved&&fk!==this.fitKey){this.fitKey=fk;this.fit()}
    this.drawRoute()},
  /** Fits the service location and the pins, leaving room for the results panel on wide screens. */
  fit(){const D=S.disc;const pts=[...(D.loc?[llOf(D.loc)]:[]),...this.view.pins.map(llOf)];
    const panel=document.querySelector('.mstage .mpanel');const side=panel&&getComputedStyle(panel).position==='absolute'?panel.offsetWidth+32:0;
    this.quiet(()=>{if(pts.length>1)this.map.fitBounds(pts,{paddingTopLeft:[side+50,60],paddingBottomRight:[70,50],maxZoom:14,animate:false});
      else if(pts.length===1)this.map.setView(pts[0],13,{animate:false});else this.map.setView(MAP_HOME,10,{animate:false})})},
  drawRoute(){const D=S.disc,s=this.view.sel;const key=s&&D.loc?JSON.stringify([s.ll,llOf(D.loc)]):'';if(key===this.routeKey)return;this.routeKey=key;this.g.route.clearLayers();
    if(this.g.loc)this.g.loc.unbindTooltip();if(!key)return;
    MapNet.route(s.ll,llOf(D.loc)).then(r=>{if(this.routeKey!==key)return;
      L.polyline(r.path,{color:'#fff',weight:7,opacity:.9,interactive:false}).addTo(this.g.route);
      L.polyline(r.path,{color:'#F05D23',weight:4,dashArray:r.road?null:'6 8',interactive:false}).addTo(this.g.route);
      if(this.g.loc)this.g.loc.bindTooltip(`About <b>${r.min} min</b> by road from ${esc(s.name)}${r.road?'':' (estimate)'}`,{permanent:true,direction:'right',offset:[14,0],className:'rx-tip'}).openTooltip()})}};

/** Sets the service location from a point on the map (pin, drag, current location), then names it. */
function rxSetLoc(lat,lng,src,prec){const D=S.disc;const k=kmOf(lat,lng);const d=nearestDistrict(k);
  const loc={x:+k.x.toFixed(2),y:+k.y.toFixed(2),lat:+lat.toFixed(6),lng:+lng.toFixed(6),d,out:dist2(k,DXY[d])>OUT_OF_AREA_KM,
    label:`Pinned location near ${GEO[d][2]} (${d})`,src:src||'Map pin',prec:prec||'about 50 m, confirm the address before booking'};
  D.loc=loc;Object.assign(D,{sel:null,vb:null,bounds:null,boundsSet:false,moved:false});discLogSearch();render();
  MapNet.reverse(lat,lng).then(r=>{if(!r||S.disc.loc!==loc)return;loc.label=`${r.pc}${r.area?', '+r.area:''}`;loc.pc=r.pc;render()})}

/* The map buttons that used to move the drawn map now move the real one. */
Object.assign(DISC_ACT,{
  discZoom:e=>{if(RelioMap.map){e.v==='in'?RelioMap.map.zoomIn():RelioMap.map.zoomOut()}return false},
  discRecenter:()=>{Object.assign(S.disc,{vb:null,moved:false,bounds:null,boundsSet:false});RelioMap.fitKey=''},
  discBoundsClear:()=>{Object.assign(S.disc,{bounds:null,vb:null,boundsSet:false,moved:false});RelioMap.fitKey=''},
  discSetHere:()=>{const c=RelioMap.map&&RelioMap.map.getCenter();if(c)rxSetLoc(c.lat,c.lng);return false},
  discPermAllow:()=>{const D=S.disc;S.modal=null;if(!navigator.geolocation){D.perm='denied';return}
    navigator.geolocation.getCurrentPosition(p=>{D.perm='granted';const acc=Math.round(p.coords.accuracy||0);
        rxSetLoc(p.coords.latitude,p.coords.longitude,'Device location',acc?`accurate to about ${acc>=1000?(acc/1000).toFixed(1)+' km':acc+' m'}`:'approximate')},
      ()=>{D.perm='denied';render()},{timeout:10000,maximumAge:60000})}});
