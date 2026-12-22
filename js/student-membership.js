(() => {
 'use strict';
 const el=id=>document.getElementById(id);
 const lobby=el('membership-lobby'), form=el('member-entry');
 if(!lobby||!form)return;
 const key='mu-waste:inline-session:v1', pattern=/^[0-9a-f]{64}$/;
 let session=null, challenge='', intent='login', ready=false, busy=false;
 try{session=JSON.parse(sessionStorage.getItem(key)||'null');}catch{}
 function save(value){
  session=value;
  try{if(value)sessionStorage.setItem(key,JSON.stringify(value));else sessionStorage.removeItem(key);}catch{}
 }
 function token(){
  return typeof session?.token==='string'&&pattern.test(session.token)&&session.expiresAt>Date.now()?session.token:'';
 }
 window.MUMemberToken=token;
 function err(message=''){el('member-entry-error').textContent=message;}
 function report(){
  document.body.dataset.studentEntry='report';
  lobby.hidden=true;form.hidden=true;el('member-active').hidden=false;
  el('student').scrollTop=0;
  if(!ready){ready=true;window.dispatchEvent(new Event('mu-member-verified'));}
 }
 function lock(){
  save(null);
  if(ready){location.reload();return;}
  document.body.dataset.studentEntry='lobby';
  form.hidden=true;lobby.hidden=false;el('member-active').hidden=true;
 }
 window.MUMemberExpired=lock;
 function open(which){
  if(busy)return;
  intent=which;challenge='';
  form.reset();
  el('member-email').readOnly=false;
  el('member-verify-fields').hidden=true;
  el('member-code').required=false;
  el('member-id-wrap').hidden=true;
  el('member-student-id').required=false;
  el('member-entry-title').textContent=which==='register'?'ลงทะเบียนใช้งาน':'เข้าใช้งาน';
  el('member-submit').textContent='ส่งรหัสยืนยัน';
  el('member-switch').hidden=true;
  err();lobby.hidden=true;form.hidden=false;
  el('member-email').focus();
 }
 el('open-sorter').addEventListener('click',()=>open('login'));
 el('enroll-sorter').addEventListener('click',()=>open('register'));
 el('member-entry-close').addEventListener('click',()=>{if(!busy){form.hidden=true;lobby.hidden=false;}});
 el('member-switch').addEventListener('click',()=>{const email=el('member-email').value;open('register');el('member-email').value=email;});
 el('member-logout').addEventListener('click',async ()=>{
  const memberToken=token();save(null);
  try{if(memberToken)await SortingBridge.call('memberLogout',{memberToken});}catch{}
  location.reload();
 });
 form.addEventListener('submit',async event=>{
  event.preventDefault();
  if(busy)return;
  busy=true;el('member-submit').disabled=true;err();
  try{
   if(!challenge){
    const r=await SortingBridge.call('memberStart',{email:el('member-email').value,intent});
    if(!pattern.test(r?.challenge||''))throw Error('ยังส่งรหัสไม่ได้ กรุณาลองใหม่');
    challenge=r.challenge;
    el('member-email').readOnly=true;
    el('member-verify-fields').hidden=false;
    el('member-code').required=true;
    const student=r.student===true&&intent==='register';
    el('member-id-wrap').hidden=!student;el('member-student-id').required=student;
    el('member-submit').textContent='ยืนยันรหัส';
    el('member-code').focus();
   }else{
    const r=await SortingBridge.call('memberFinish',{challenge,code:el('member-code').value,studentId:el('member-student-id').value});
    if(r?.registerRequired===true){
     err('อีเมลนี้ยังไม่อยู่ในทะเบียน กรุณาลงทะเบียนใช้งานก่อน');
     el('member-switch').hidden=false;return;
    }
    if(!pattern.test(r?.token||'')||!Number.isFinite(r.expiresAt))throw Error('ยังยืนยันบัญชีไม่ได้ กรุณาลองใหม่');
    save({token:r.token,expiresAt:r.expiresAt});report();
   }
  }catch(e){err(e?.message||'ระบบไม่พร้อม กรุณาลองใหม่');}
  finally{busy=false;el('member-submit').disabled=false;}
 });
 if(token()){
  el('member-lobby-error').textContent='กำลังตรวจบัญชีมหิดล…';
  el('open-sorter').disabled=true;el('enroll-sorter').disabled=true;
  SortingBridge.call('memberSession',{memberToken:token()}).then(r=>{if(r?.member===true)report();else lock();},lock)
   .finally(()=>{el('member-lobby-error').textContent='';el('open-sorter').disabled=false;el('enroll-sorter').disabled=false;});
 }
})();
