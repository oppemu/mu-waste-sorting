(() => {
 'use strict';
 const node=id=>document.getElementById(id);
 const lobby=node('membership-lobby'), sheet=node('member-entry');
 if(!lobby||!sheet)return;
 const login='mu-waste:member:v1', proofKey=login+':handoff';
 const hex64=/^[0-9a-f]{64}$/;
 function get(k){try{return JSON.parse(sessionStorage.getItem(k)||'null');}catch{return null;}}
 function put(k,v){try{if(v===null)sessionStorage.removeItem(k);else sessionStorage.setItem(k,JSON.stringify(v));return true;}catch{return false;}}
 function status(el,message){node(el).textContent=message;}
 function active(){const s=get(login);return s?.member===true&&Number.isFinite(s.until)&&s.until>Date.now();}
 function enter(){
  document.body.dataset.studentEntry='report';
  lobby.hidden=true;
  node('member-active').hidden=!active();
  if(sheet.open)sheet.close();
  node('student').scrollTop=0;
 }
 async function googleMembership(register, where){
  const config=window.MU_MEMBER_URL||window.MU_GAS_URL;
  const key='^https://script\\.google\\.com/(?:a/macros/mahidol\\.ac\\.th/|macros/)s/[A-Za-z0-9_-]+/exec$';
  if(!new RegExp(key).test(config||'')||!window.crypto?.subtle){
   status(where,'ยังไม่พร้อมเข้าสมาชิก เข้าโดยไม่ลงทะเบียนได้');return;
  }
  try{
   const verifier=Array.from(crypto.getRandomValues(new Uint8Array(32)),n=>n.toString(16).padStart(2,'0')).join('');
   const challenge=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier))),n=>n.toString(16).padStart(2,'0')).join('');
   const hint=new URLSearchParams(location.search), keep={};
   for(const k of ['event','point','v']){const v=hint.get(k);if(v&&/^[a-zA-Z0-9-]{1,64}$/.test(v))keep[k]=v;}
   if(!put(proofKey,{verifier,deadline:Date.now()+900000,keep})){
    status(where,'เบราว์เซอร์นี้ไม่เก็บเซสชัน กรุณาใช้หน้าเว็บปกติหรือเข้าโดยไม่ลงทะเบียน');return;
   }
   const url=new URL(config);
   url.searchParams.set('mode','member');
   url.searchParams.set('intent',register?'register':'login');
   url.searchParams.set('challenge',challenge);
   location.assign(url.href);
  }catch{status(where,'ยังเปิดหน้าลงทะเบียนไม่ได้ กรุณาลองอีกครั้ง');}
 }
 async function redeem(){
  const ticket=new URLSearchParams(location.hash.slice(1)).get('mu-member');
  if(!ticket)return;
  const saved=get(proofKey);
  const clean=new URL(location.href);
  clean.hash='';
  if(saved?.keep)for(const k of ['event','point','v'])if(typeof saved.keep[k]==='string'&&/^[a-zA-Z0-9-]{1,64}$/.test(saved.keep[k]))clean.searchParams.set(k,saved.keep[k]);
  history.replaceState(null,'',clean.href);
  if(!saved||Date.now()>saved.deadline||!hex64.test(ticket)||!hex64.test(saved.verifier)){
   put(proofKey,null);status('member-lobby-error','ลิงก์ยืนยันบัญชีหมดอายุ กรุณาเริ่มใหม่');return;
  }
  try{
   const r=await SortingBridge.call('memberRedeem',{ticket,verifier:saved.verifier});
   put(proofKey,null);
   if(r?.member!==true)throw Error('not member');
   if(!put(login,{member:true,until:Date.now()+8*60*60*1000}))throw Error('storage unavailable');
   enter();
  }catch{status('member-lobby-error','ยังยืนยันบัญชีไม่ได้ ลองใหม่หรือเข้าโดยไม่ลงทะเบียน');}
 }
 node('open-sorter').addEventListener('click',()=>active()?enter():sheet.showModal());
 node('enroll-sorter').addEventListener('click',()=>googleMembership(true,'member-lobby-error'));
 node('signin-sorter').addEventListener('click',()=>googleMembership(false,'member-entry-error'));
 node('guest-sorter').addEventListener('click',()=>{put(login,null);enter();});
 node('member-entry-close').addEventListener('click',()=>sheet.close());
 redeem();
})();
