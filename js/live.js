// Only the isolated, owner-only HTML Service build sets GAS_TEST.
// No network bridge, fallback demo acknowledgement or production endpoint here.
const Live = {
  call(action, payload) {
    return new Promise((resolve,reject)=>{
      if(document.body.dataset.role!=='student'){
        try{
          const key='mu:test:v2:device';
          if(!localStorage.getItem(key))localStorage.setItem(key,UI.uuid());
          payload={...payload,deviceId:localStorage.getItem(key)};
        }catch{
          if(action==='enroll')return reject(new Error('ต้องเปิดพื้นที่เก็บข้อมูลก่อนรับแจ้งเตือน'));
        }
      }
      if(window.MU_SORTING_LIVE===true && window.GAS_TEST!==true){
        SortingBridge.call(action,payload).then(resolve,reject);return;
      }
      if(window.GAS_TEST!==true || !window.google?.script?.run){
        reject(new Error('หน้านี้ไม่ได้เชื่อมกับ Apps Script'));return;
      }
      const timer=setTimeout(()=>reject(new Error('ยังไม่ยืนยันผล ลองส่งอีกครั้งด้วยรหัสเดิม')),45000);
      google.script.run.withSuccessHandler(data=>{ clearTimeout(timer); resolve(data); })
        .withFailureHandler(err=>{
          clearTimeout(timer);
          reject(new Error(String(err?.message||'ยังไม่ยืนยันผล').replace(/^Error: /,'')));
        }).rpc(action,payload);
    });
  }
};
