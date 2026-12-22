/* Public GitHub Pages client. Credentials and the authorization decision stay behind Apps Script. */
const SortingBridge = (() => {
  'use strict';
  const googleOrigin = o => /^https:\/\/(?:script\.google\.com|[a-z0-9-]+-script\.googleusercontent\.com)$/.test(o);
  const student = document.body?.dataset?.role === 'student' && Boolean(window.MU_PUBLIC_STUDENT_GAS_URL);
  const endpoint = student ? window.MU_PUBLIC_STUDENT_GAS_URL : window.MU_GAS_URL;
  const exec = /^https:\/\/script\.google\.com\/(?:a\/macros\/[a-z.-]+\/|macros\/)s\/[A-Za-z0-9_-]+\/exec$/;
  let connection=null, peer=null, peerOrigin='';
  const requests=new Map();
  let serial=0;
  function connect() {
    if (connection) return connection;
    if (!exec.test(endpoint||'')) return Promise.reject(new Error('ยังไม่เชื่อม Apps Script'));
    connection=new Promise((resolve,reject)=>{
      const nonce=Array.from(crypto.getRandomValues(new Uint8Array(24)),n=>n.toString(16).padStart(2,'0')).join('');
      const frame=document.createElement('iframe');
      const url=new URL(endpoint);
      url.searchParams.set('mode',student ? 'student' : 'bridge');
      url.searchParams.set('nonce',nonce);
      frame.hidden=true;
      frame.title='การเชื่อมต่อกับระบบบันทึก MU Waste';
      frame.referrerPolicy='no-referrer';
      const unlink=()=>{
        window.removeEventListener('message',receive);
        frame.remove();
        connection=null;peer=null;peerOrigin='';
      };
      const timer=setTimeout(()=>{
        unlink();
        reject(new Error(student ? 'ยังเชื่อมฟอร์มไม่ได้ ลองเปิดหน้าใหม่อีกครั้ง' : 'ยังเชื่อมไม่ได้ ลองลงชื่อเข้าบัญชี Google มหิดล แล้วเปิดแอปอีกครั้ง'));
      },12000);
      function receive(event) {
        const msg=event.data;
        if(!msg || msg.channel!=='mu-waste-v1' || msg.nonce!==nonce || !googleOrigin(event.origin) || !event.source)return;
        if(!peer && msg.type==='ready'){
          peer=event.source;peerOrigin=event.origin;
          clearTimeout(timer);resolve(nonce);return;
        }
        if(event.source!==peer||event.origin!==peerOrigin||msg.type!=='result')return;
        const task=requests.get(msg.id);
        if(!task)return;
        requests.delete(msg.id);clearTimeout(task.timer);
        if(msg.ok===true)task.resolve(msg.data);
        else {
          const reason=typeof msg.error==='string'?msg.error:'ยังไม่ยืนยันผล';
          if(task.action!=='memberSession' && reason==='กรุณาเข้าสู่ระบบ MU Waste ใหม่')window.MUMemberExpired?.();
          task.reject(new Error(reason));
        }
      }
      window.addEventListener('message',receive);
      frame.src=url.href;document.body.appendChild(frame);
    });
    return connection;
  }
  async function call(action,payload) {
    const accountAction=['memberStart','memberFinish','memberLogout','memberSession'].includes(action);
    if(student && !accountAction){
      const memberToken=window.MUMemberToken?.();
      if(!memberToken){window.MUMemberExpired?.();throw new Error('กรุณาเข้าสู่ระบบ MU Waste ใหม่');}
      payload={...payload,memberToken};
    }
    const nonce=await connect();
    const id=String(++serial);
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{
        requests.delete(id);
        reject(new Error('ยังไม่ยืนยันผล ลองส่งอีกครั้งด้วยรหัสเดิม'));
      },45000);
      requests.set(id,{resolve,reject,timer,action});
      peer.postMessage({channel:'mu-waste-v1',nonce,type:'request',id,action,payload},peerOrigin);
    });
  }
  return {call};
})();
