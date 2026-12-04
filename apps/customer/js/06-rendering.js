/* rendering */
const app=document.getElementById('app');
function render(){try{tphSeed()}catch(_){}
  S.surface=APP_SURFACE;
  NOTICE_DAYS=(S.settings&&S.settings.noticeDays)||7;syncPricing();authInit();setInit();applyTheme();if(S.mkt)pmMigrate();
  app.innerHTML=`${renderBar()}<main id="main">${!S.auth.customer?renderAuth('customer'):renderCustomer()}</main>${S.modal?renderModal():''}`;if(typeof RelioMap!=="undefined")RelioMap.afterRender();
  if(S.modal&&S.modal.type==='mktBook')pmLive();
  save();
}
function renderBar(){
  return `<header class="bar"><div class="bar-in">
    <div class="brand"><img class="brand-logo" src="img/relio-logo.png" alt="Relio" width="97" height="36">
      <div><span>Customer account</span></div></div>
    <div class="bar-meta">${DataStore.demo?'<button class="btn sm ghost" data-act="reset">Reset demo data</button>':''}</div>
  </div></header>`;
}
