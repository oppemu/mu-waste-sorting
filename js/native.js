// Progressive enhancements only. The form and its write handlers remain in app.js.
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const frame = $('frame'), staff = $('staff'), host = frame ? $('student') : staff;
  if (!host || $('mu-pull')) return;

  // A fast local bootstrap should never flash placeholders. Observe only the first load.
  function loading() {
    if (frame) {
      const fatal = $('fatal'), state = $('open');
      return frame.hidden && (!fatal || fatal.hidden) && (!state || state.textContent.startsWith('กำลังโหลด'));
    }
    const pane = $('op-pane'), state = $('op-connection');
    return !pane?.firstElementChild && (!state || state.textContent.startsWith('กำลังโหลด'));
  }
  if (loading()) setTimeout(() => {
    if (!loading()) return;
    const skeleton = document.createElement('div');
    skeleton.className = 'mu-skeleton';
    skeleton.setAttribute('aria-hidden', 'true');
    skeleton.innerHTML = frame
      ? '<div class="mu-fields"><i></i><i></i></div><div class="mu-keys">' +
        '<i></i>'.repeat(10) + '</div><i class="mu-action"></i>'
      : '<div class="mu-counts"><i></i><i></i><i></i></div><i></i><i></i><i></i>';
    host.appendChild(skeleton);
    const observer = new MutationObserver(() => {
      if (loading()) return;
      observer.disconnect();
      skeleton.remove();
    });
    observer.observe(host, {subtree:true, childList:true, characterData:true, attributes:true, attributeFilter:['hidden']});
  }, 140);

  // Only a deliberate touch may generate feedback. The operating system can decline it.
  function pulse(ms) {
    if (typeof navigator.vibrate !== 'function' || document.hidden) return;
    try {
      const opt = $('haptic');
      const enabled = opt ? opt.getAttribute('aria-checked') === 'true'
        : localStorage.getItem('mu:v2:pref:haptic') === 'true';
      if (enabled) navigator.vibrate(ms);
    } catch { /* Storage and vibration may be restricted in an embedded preview. */ }
  }
  const control = target => target?.closest?.('button,summary,input[type="checkbox"],[role="switch"]');
  let lastTouch = null;
  document.addEventListener('click', event => {
    const target = control(event.target), tap = lastTouch;
    lastTouch = null;
    if (!event.isTrusted || !target || target.disabled || target.getAttribute('aria-disabled') === 'true') return;
    const touch = event.pointerType ? event.pointerType === 'touch'
      : event.sourceCapabilities?.firesTouchEvents || (event.detail && tap && tap.target === target && Date.now() - tap.time < 900);
    // Capture before handlers replace a point picker or disable a pending write.
    // Read the haptic switch itself only after its handler commits the new state.
    if (touch) {
      if (target.id === 'haptic') setTimeout(() => pulse(8), 0);
      else pulse(8);
    }
  }, true);

  // One non-interactive live region, visible only for the duration of a pull.
  const indicator = document.createElement('div');
  indicator.id = 'mu-pull';
  indicator.setAttribute('role', 'status');
  indicator.setAttribute('aria-atomic', 'true');
  document.body.appendChild(indicator);
  let gesture = null, refreshing = false, dismissTimer, clearTimer;
  function show(phase, message) {
    if (indicator.dataset.phase !== phase) {
      indicator.dataset.phase = phase;
      indicator.textContent = message;
    }
    indicator.classList.add('shown');
  }
  function dismiss() {
    clearTimeout(dismissTimer);
    clearTimeout(clearTimer);
    indicator.classList.remove('dragging', 'shown');
    clearTimer = setTimeout(() => {
      indicator.textContent = '';
      delete indicator.dataset.phase;
    }, 200);
  }
  function available() {
    return typeof window.refreshWaste === 'function' && !refreshing && !document.hidden &&
      window.pageYOffset <= 1 && (!window.visualViewport || window.visualViewport.scale <= 1.01) &&
      !loading() && !document.querySelector('dialog[open],#staff[aria-busy=true],#fatal:not([hidden])') &&
      !document.activeElement?.matches('input,textarea,select,[contenteditable=true]') &&
      !(frame && $('point')?.disabled && !$('open')?.classList.contains('closed'));
  }
  function release() {
    const pull = gesture;
    gesture = null;
    document.removeEventListener('touchmove', move);
    indicator.classList.remove('dragging');
    return pull;
  }
  function cancel() {
    if (release()?.active) dismiss();
  }
  async function refresh(trusted) {
    refreshing = true;
    indicator.style.setProperty('--pull-y', '0px');
    show('busy', 'กำลังรีเฟรช');
    if (trusted) pulse(10);
    try {
      if (navigator.onLine === false) {
        show('offline', 'ออฟไลน์อยู่');
        return;
      }
      // Fetch the current view only. No navigation, form submits or draft replay.
      const result = await window.refreshWaste?.();
      if (result === false || $('op-connection')?.textContent.startsWith('อัปเดตไม่ได้')) {
        show('error', 'รีเฟรชไม่สำเร็จ');
      } else {
        show('done', 'รีเฟรชแล้ว');
      }
    } catch {
      show('error', 'รีเฟรชไม่สำเร็จ');
    } finally {
      refreshing = false;
      dismissTimer = setTimeout(dismiss, 1050);
    }
  }

  function move(event) {
    const p = gesture, finger = event.touches[0];
    if (!p || event.touches.length !== 1 || finger.identifier !== p.id ||
        !event.cancelable || event.defaultPrevented || !available()) return cancel();
    const dx = Math.abs(finger.clientX - p.x), dy = finger.clientY - p.y;
    if (!p.active && Math.max(dx, Math.abs(dy)) < 4) return;
    if (dy <= 0 || (!p.active && dx > dy * .8)) return cancel();
    event.preventDefault();
    if (!p.active) {
      clearTimeout(dismissTimer);
      clearTimeout(clearTimer);
      indicator.classList.add('dragging');
      p.active = true;
    }
    // A little resistance once armed, so the hint stays clear of the user's hand.
    const ratio = dy / p.threshold;
    const y = ratio < 1 ? (ratio - 1) * 56 : Math.min(13, (ratio - 1) * 14);
    indicator.style.setProperty('--pull-y', Math.round(y) + 'px');
    p.armed = dy >= p.threshold;
    if (p.armed) show('ready', 'ปล่อยเพื่อรีเฟรช');
    else show('pull', 'ดึงลงเพื่อรีเฟรช');
  }
  document.addEventListener('touchstart', event => {
    cancel();
    lastTouch = null;
    if (event.touches.length !== 1 || event.defaultPrevented) return;
    const target = event.target;
    if (event.isTrusted) lastTouch = {target:control(target), time:Date.now()};
    if (!available() || target.closest?.('dialog,button,input,select,textarea,summary,a,canvas,[contenteditable=true],[data-no-pull]')) return;
    document.documentElement.classList.add('mu-pull-enabled');
    for (let node = target; node && node !== document.body; node = node.parentElement) {
      if (node.scrollTop > 0) return;
    }
    const finger = event.touches[0];
    gesture = {id:finger.identifier, x:finger.clientX, y:finger.clientY,
      threshold: Math.min(92, Math.max(66, window.innerHeight * .11))};
    // Avoid non-passive scroll listeners anywhere except a candidate top-edge gesture.
    document.addEventListener('touchmove', move, {passive:false});
  }, {passive:true});
  document.addEventListener('touchend', event => {
    const p = release();
    if (!p?.active) return;
    if (!p.armed || event.touches.length || !available()) return dismiss();
    if (event.cancelable) event.preventDefault();
    refresh(event.isTrusted);
  }, {passive:false});
  document.addEventListener('touchcancel', cancel, {passive:true});
  document.addEventListener('visibilitychange', cancel);
  window.addEventListener('pagehide', cancel);
  if (typeof window.refreshWaste === 'function') document.documentElement.classList.add('mu-pull-enabled');
})();

// Keep the action dock above a software keyboard even when only the visual
// viewport resizes. Never suppress zoom or rely on a particular phone model.
(()=>{
  const viewport=window.visualViewport,root=document.documentElement;
  if(!document.getElementById('student')||!viewport)return;
  function fit(){
    const typing=document.activeElement?.matches('input,textarea')&&!document.querySelector('dialog[open]');
    const lift=typing&&viewport.scale<=1.01?Math.max(0,innerHeight-viewport.height-viewport.offsetTop):0;
    root.style.setProperty('--kb',Math.round(lift)+'px');
    root.classList.toggle('tight',viewport.height<370);
    root.classList.toggle('editing',!!typing&&(lift>80||viewport.height<530));
  }
  viewport.addEventListener('resize',fit,{passive:true});
  viewport.addEventListener('scroll',fit,{passive:true});
  for(const type of ['focusin','focusout'])document.addEventListener(type,()=>requestAnimationFrame(fit));
})();
