/* PROFILE PHOTO
 * Lets the signed-in person add, change or remove their own profile photo from their account
 * section. The photo is cropped to a square and made small (320 px JPEG) in the browser before
 * it's kept, so it loads fast and never carries the original file's location data.
 * Demo mode keeps it in this browser with the rest of the state. In API mode, DataStore.action
 * receives "ppSet" with { photo } (a JPEG data URL) and "ppRemove": send them to
 * POST /me/avatar (multipart field "photo") and DELETE /me/avatar.
 */
const PP_MAX_BYTES=10*1024*1024;
function ppKey(){return APP_SURFACE==='customer'?'cu:'+S.cu.persona:'biz:'+(((S.auth||{}).business||{}).email||'me')}
function ppGet(k){return (S.photos||{})[k||ppKey()]||null}
function ppInitials(name){return esc(String(name||'?').split(/\s+/).filter(Boolean).map(x=>x[0]).join('').slice(0,2).toUpperCase())}
/** The person's avatar: their photo if they've added one, otherwise their initials. */
function ppAvatar(name,cls,k){const u=ppGet(k);return `<span class="${cls}${u?' pp-has':''}" aria-hidden="true">${u?`<img src="${u}" alt="">`:ppInitials(name)}</span>`}
/** The block on the account page for adding, changing or removing the photo. */
function ppEditor(name,id){const u=ppGet();return `<div class="pp-edit">${ppAvatar(name,'pp-av lg')}
  <div class="stack tight"><b>Profile photo</b><span class="small muted">${u?'Shown to the people you work with on '+PLATFORM+'.':'Add a clear photo of your face. JPG or PNG, up to 10 MB.'}</span>
    <div class="row" style="gap:8px"><label class="btn sm ${u?'':'primary'} pp-pick">${u?'Change photo':'Upload photo'}<input type="file" accept="image/jpeg,image/png,image/webp" data-ppimg="1" class="sr" aria-describedby="${id||'pp-err'}"></label>${u?'<button class="btn sm ghost" data-act="ppRemove">Remove</button>':''}</div>
    <div id="${id||'pp-err'}" class="ferr" role="alert"></div></div></div>`}
/** Crops the centre square and shrinks it to 320 px. */
function ppCrop(file,cb){if(!file)return;if(!/^image\/(jpeg|png|webp|gif)$/.test(file.type)){cb(null,'Choose a JPG or PNG image.');return}if(file.size>PP_MAX_BYTES){cb(null,'That image is over 10 MB. Choose a smaller one.');return}
  const r=new FileReader();r.onload=()=>{const im=new Image();im.onload=()=>{const s=Math.min(im.width,im.height);if(s<64){cb(null,'That image is too small. Use one at least 64 × 64 pixels.');return}
      const n=Math.min(320,s);const c=document.createElement('canvas');c.width=c.height=n;const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,n,n);
      g.drawImage(im,(im.width-s)/2,(im.height-s)/2,s,s,0,0,n,n);cb(c.toDataURL('image/jpeg',0.85))};
    im.onerror=()=>cb(null,'We couldn’t read that image. Try a JPG or PNG.');im.src=r.result};
  r.onerror=()=>cb(null,'We couldn’t read that file.');r.readAsDataURL(file)}
Object.assign(ACT,{
  ppSet:e=>{S.photos=S.photos||{};S.photos[ppKey()]=e.photo;toast('Profile photo updated.')},
  ppRemove:()=>{if(S.photos)delete S.photos[ppKey()];toast('Profile photo removed.')}});
document.addEventListener('change',ev=>{const el=ev.target;if(!el.dataset||!el.dataset.ppimg)return;const f=el.files&&el.files[0];
  ppCrop(f,(url,err)=>{if(!url){const e=document.getElementById(el.getAttribute('aria-describedby')||'pp-err');if(e)e.textContent=err;el.value='';return}ACT.ppSet({photo:url});render()})});
