// Installation is separate from signing in, opting in to SOS and enabling sound.
(()=>{
  const $=id=>document.getElementById(id);
  const controls=[$('welcome-install'),$('install')].filter(Boolean);
  const mode=matchMedia('(display-mode: standalone)');
  const apple=/iP(?:hone|ad|od)/i.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
  const local=['localhost','127.0.0.1','[::1]'].includes(location.hostname);
  const eligible=!window.GAS_TEST && typeof PreviewSession==='undefined' && window===top &&
    (location.protocol==='https:'||local&&location.protocol==='http:') && window.isSecureContext;
  let offer=null,pending=false,installed=false;
  const standalone=()=>installed||mode.matches||navigator.standalone===true;
  const refresh=()=>{
    for(const b of controls){
      b.disabled=pending||standalone();
      b.querySelector('.install-label').textContent=standalone()?'ติดตั้งแล้ว':'ติดตั้งแอป';
    }
  };
  const info=$('install-info');
  function tell(message){
    $('install-message').textContent=message;
    if(!info.open)info.showModal();
  }
  info.querySelector('[data-dismiss]').onclick=()=>info.close();
  window.addEventListener('appinstalled',()=>{installed=true;offer=null;refresh()});
  window.addEventListener('beforeinstallprompt',e=>{
    if(!eligible||standalone())return;
    e.preventDefault();offer=e;refresh();
  });
  mode.addListener?.(refresh);
  window.addEventListener('pageshow',refresh);
  for(const b of controls)b.onclick=async()=>{
    if(standalone()||pending)return;
    if(!eligible)return tell('ติดตั้งจากหน้าเว็บแอปที่เปิดผ่าน HTTPS หรือ localhost ในเบราว์เซอร์');
    if(apple)return tell(/Safari/i.test(navigator.userAgent)&&!/CriOS|FxiOS|EdgiOS/i.test(navigator.userAgent)?
      'แชร์ → เพิ่มไปยังหน้าจอโฮม':'เปิดใน Safari แล้วแตะ แชร์ → เพิ่มไปยังหน้าจอโฮม');
    if(!offer)return tell('เปิดเมนูเบราว์เซอร์ แล้วเลือก “ติดตั้งแอป” หรือ “เพิ่มไปยังหน้าจอหลัก” หากมี');
    const prompt=offer;offer=null;pending=true;refresh();
    try{
      await prompt.prompt();
      const answer=await prompt.userChoice;
      if(answer?.outcome==='dismissed')UI.toast('ยกเลิกการติดตั้งแล้ว');
      // The user accepting a prompt is not a completed installation.
    }catch{tell('เปิดหน้าติดตั้งไม่ได้ ลองใช้เมนูเบราว์เซอร์')}
    finally{pending=false;refresh()}
  };
  refresh();
  if(!eligible||!('serviceWorker' in navigator))return;
  (async()=>{
    const base=new URL('./',location.href);
    const worker=new URL('sw.js',base);
    const regs=await navigator.serviceWorker.getRegistrations();
    const existing=regs.find(r=>r.scope===base.href);
    if(existing&&[existing.active,existing.waiting,existing.installing].some(s=>s&&s.scriptURL!==worker.href))return;
    // A cached app can open with an active controller while the server
    // is offline. A failed update does not invalidate that working version.
    let reg;
    try {
      reg=await navigator.serviceWorker.register(worker.href,{scope:base.href,updateViaCache:'none'});
    } catch (error) {
      if(existing?.active?.scriptURL===worker.href)return;
      throw error;
    }
    if(reg.scope!==base.href)throw Error('scope');
  })().catch(()=>console.warn('เก็บแอปออฟไลน์ไม่ได้ กรุณาเปิดผ่าน HTTPS หรือ localhost'));
})();
