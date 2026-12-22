// The UI, receipts, SOS and settings do not depend on WebGL or this optional script.
(() => {
  const start=()=>{
    if (document.hidden) {
      document.addEventListener('visibilitychange',start,{once:true});
      return;
    }
    const s=document.createElement('script');
    s.src='js/clay.min.js';s.async=true;
    document.body.appendChild(s);
  };
  requestAnimationFrame(()=>requestAnimationFrame(()=>window.requestIdleCallback?
    requestIdleCallback(start,{timeout:900}):setTimeout(start,32)));
})();
