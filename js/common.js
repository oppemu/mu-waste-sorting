const UI = (() => {
  'use strict';
  const mock = window.GAS_TEST !== true && window.MU_SORTING_LIVE !== true;
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
  const bangkok = {timeZone:'Asia/Bangkok'};
  const today = () => new Intl.DateTimeFormat('sv-SE', bangkok).format(new Date());
  const date = iso => iso ? new Date(iso+'T12:00:00+07:00').toLocaleDateString('th-TH', {...bangkok,day:'numeric',month:'short',year:'numeric'}) : '–';
  const time = ms => new Date(ms).toLocaleTimeString('th-TH', {...bangkok,hour:'2-digit',minute:'2-digit',hour12:false});
  const kg = n => n == null ? '–' : Number(n).toLocaleString('th-TH',{maximumFractionDigits:3});
  const hex = bytes => Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
  const random = () => hex(crypto.getRandomValues(new Uint8Array(32)));
  function uuid() {
    if (crypto.randomUUID) return crypto.randomUUID();
    const a = crypto.getRandomValues(new Uint8Array(16));
    a[6]=(a[6]&15)|64; a[8]=(a[8]&63)|128;
    return hex(a).replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/,'$1-$2-$3-$4-$5');
  }
  let timer;
  function toast(message) {
    const el=document.querySelector('#toast');
    clearTimeout(timer);
    el.textContent=message;
    el.hidden=false;
    timer=setTimeout(()=>el.hidden=true,4500);
  }
  async function call(action, payload={}) {
    if (!navigator.onLine && !(mock && action==='bootstrap')) throw new Error('ออฟไลน์อยู่ ยังไม่ส่งข้อมูล');
    return (mock ? Mock : Live).call(action,payload);
  }
  return Object.freeze({mock,call,esc,icon:Icons,today,date,time,kg,uuid,hex,random,toast});
})();
