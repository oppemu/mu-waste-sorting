// In-app inbox only. No device permissions, Push endpoint, photos or edit receipts.
window.Notices = (() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const {esc, icon, kg, time} = UI;
  const role = document.body.dataset.role;
  const prefix = UI.mock ? 'mu:v2:' : 'mu:test:v2:';
  const panel = $('notifications'), settings = $('settings');
  const statuses = {sent:'ส่งแล้ว',claimed:'ทีมงานรับทราบแล้ว',going:'กำลังไป',done:'จัดการแล้ว'};
  const progress = ['sent','claimed','going','done'];
  let roundInfo, key, list = [], onlyUnread = false, lastRole = '';

  function read(name, fallback) {
    try { return JSON.parse(localStorage.getItem(name) || 'null') ?? fallback; }
    catch { return fallback; }
  }
  function save(name, value) {
    try { localStorage.setItem(name, JSON.stringify(value)); return true; }
    catch { return false; }
  }
  function loadPrefs() {
    for (const id of ['night','large','eco','haptic']) {
      const autoEco=id==='eco' && (navigator.deviceMemory<=2 || navigator.hardwareConcurrency<=2 || !!navigator.connection?.saveData);
      const on = read(prefix + 'pref:' + id, autoEco) === true;
      document.documentElement.classList.toggle(id, on);
      $(id).setAttribute('aria-checked', String(on));
    }
  }
  for (const id of ['night','large','eco','haptic']) {
    $(id).onclick = () => {
      const value = document.documentElement.classList.toggle(id);
      $(id).setAttribute('aria-checked', String(value));
      save(prefix + 'pref:' + id, value);
    };
  }
  $('haptic').hidden=typeof navigator.vibrate!=='function';
  loadPrefs();
  const connection = () => {
    $('connection-status').textContent = navigator.onLine ? 'ออนไลน์' : 'ออฟไลน์';
    $('connection-status').classList.toggle('offline', !navigator.onLine);
  };
  window.addEventListener('online',connection);
  window.addEventListener('offline',connection);
  connection();
  $('preferences').onclick = () => settings.showModal();
  for (const sheet of [panel,settings]) {
    sheet.querySelector('[data-dismiss]').onclick = () => sheet.close();
    sheet.addEventListener('click', event => {
      if (event.target !== sheet) return;
      const r = sheet.getBoundingClientRect();
      if (event.clientX < r.left || event.clientX > r.right ||
          event.clientY < r.top || event.clientY > r.bottom) sheet.close();
    });
  }

  function stamp(ms) {
    const day = new Date(ms+25200000).toISOString().slice(0,10);
    return (day===UI.today() ? '' : UI.date(day)+' · ') + time(ms) + ' น.';
  }
  function render() {
    const count = list.filter(n => !n.read).length;
    $('bell-count').hidden = !count;
    $('bell-count').textContent = count || '';
    $('bell').setAttribute('aria-label','การแจ้งเตือน'+(count?' ยังไม่อ่าน '+count+' รายการ':''));
    if (!panel.open) return;
    $('read-all').disabled = count === 0;
    $('notice-all').setAttribute('aria-pressed', String(!onlyUnread));
    $('notice-unread').setAttribute('aria-pressed', String(onlyUnread));
    const shown = list.filter(n => !onlyUnread || !n.read);
    const focused = document.activeElement?.dataset?.notice;
    $('notice-list').innerHTML = shown.map(n =>
      '<button type="button" class="notice-item '+(n.read?'':'is-new')+'" data-notice="'+esc(n.key)+'">'+
        '<span class="notice-symbol '+(n.kind==='sos'?'sos':'')+'">'+icon(n.glyph,22)+'</span>'+
        '<span class="notice-body"><strong>'+esc(n.title)+'</strong><span>'+esc(n.detail)+'</span>'+
        '<small>'+esc(stamp(n.when))+'</small></span>'+
        (n.read?icon('chevron',18):'<i class="unread-dot" aria-label="ยังไม่อ่าน"></i>')+
      '</button>').join('') || '<div class="no-notices">'+icon('bell',34)+
        '<strong>'+(onlyUnread?'อ่านครบแล้ว':'ยังไม่มีการแจ้งเตือน')+'</strong></div>';
    if (focused) [...panel.querySelectorAll('[data-notice]')].find(b=>b.dataset.notice===focused)?.focus({preventScroll:true});
  }
  function reload() {
    const saved = key && read(key,[]);
    list = Array.isArray(saved) ? saved : [];
    render();
  }
  function persist() {
    list.sort((a,b)=>b.when-a.when);
    list = list.slice(0,50);
    if (key) save(key,list);
    render();
  }
  function add(batch) {
    if (!key || !batch.length) return;
    let changed = false;
    for (const n of batch) {
      const previous = list.find(x=>x.key===n.key);
      // A later poll can finish before an earlier one. Never roll the case back.
      if (previous && (previous.rev||0) >= (n.rev||0)) continue;
      if (!previous && list.length>=50 && list[list.length-1].when >= n.when) continue;
      if (previous) list.splice(list.indexOf(previous),1);
      list.unshift({...n,eventId:roundInfo.id,read:false});
      changed = true;
    }
    if (changed) persist();
  }
  function round(ev, actor='') {
    if (!ev) return;
    const previous = roundInfo;
    roundInfo = {...ev};
    if (!previous || previous.id!==ev.id || actor!==lastRole) {
      lastRole=actor;
      key = prefix+'inbox5:'+role+':'+ev.id+':'+actor;
      reload();
    } else if (previous.open !== ev.open) {
      const now=Date.now();
      add([{key:'round',id:ev.id,kind:'round',rev:now,when:now,glyph:'calendar',
        title:ev.open?'เปิดรอบแล้ว':'ปิดรอบแล้ว',detail:ev.name}]);
    }
  }
  function record(r,point) {
    if (r.eventId!==roundInfo?.id) return;
    const g=Object.values(r.weights).reduce((v,n)=>v+Math.round(n*1000),0);
    add([{key:'weight:'+r.id+':'+r.version,id:r.id,kind:'weight',pointId:point.id,
      title:r.version===1?'บันทึกน้ำหนักแล้ว':'แก้ไขน้ำหนักแล้ว',detail:point.name+' · '+kg(g/1000)+' กก.',
      when:r.version===1?r.createdAt:Date.now(),glyph:r.version===1?'scale':'edit'}]);
  }
  function photo(p,point) {
    if (!p.linked || p.eventId!==roundInfo?.id) return;
    add([{key:'photo:'+p.id,id:p.id,kind:'photo',pointId:point.id,glyph:'camera',
      title:'ส่งหลักฐาน AT แล้ว',detail:point.name,when:p.createdAt}]);
  }
  function cases(rows) {
    if (!roundInfo) return;
    const batch=[];
    for(const c of rows){
      if(c.eventId!==roundInfo.id || c.kind!=='sos'|| !progress.includes(c.status)) continue;
      const point=roundInfo.points.find(p=>p.id===c.pointId);
      if(!point) continue;
      const reminder=role!=='student' && c.status==='sent' && !!c.remindedAt;
      const status=(c.status==='sent' && role!=='student') ?
        (reminder?'ยังไม่มีผู้รับเรื่อง':'รอรับเรื่อง') : statuses[c.status];
      const details=point.name+' · '+c.reason;
      const student=role==='student';
      if(student&&c.claimedAt){
        batch.push({key:'ack:'+c.id,id:c.id,kind:'sos',pointId:point.id,glyph:'check',
          title:'ทีมงานรับทราบแล้ว',detail:details,when:c.claimedAt,rev:1});
      }
      // Acknowledgement is its own one-time notification. Opening the inbox
      // or polling again must not recreate an unread item.
      if(student&&c.status==='claimed')continue;
      batch.push({key:'case:'+c.id,id:c.id,kind:'sos',pointId:point.id,status:c.status,
        glyph:'help',title:details,detail:status,
        rev:progress.indexOf(c.status)*2+Number(reminder),
        when:reminder?c.remindedAt:c.updatedAt||c.createdAt});
    }
    if(role==='student'){
      const ack=new Set(rows.filter(c=>c.claimedAt).map(c=>'case:'+c.id));
      list=list.filter(n=>!ack.has(n.key)||n.status!=='sent');
    }
    add(batch);
  }
  function clearStaff(){
    if(role==='student')return;
    key=null;roundInfo=null;list=[];lastRole='';
    if(panel.open)panel.close();
    render();
  }
  function staff(data) {
    if (role==='student') return;
    if (!data.enrolled||!data.actor)return clearStaff();
    const ev=data.events.find(item=>item.id===data.currentId);
    if(!ev)return clearStaff();
    round(ev,data.actor);
    cases(data.cases);
  }
  $('bell').onclick=()=>{
    onlyUnread=false;
    panel.showModal();
    render();
    $('notice-list').scrollTop=0;
  };
  $('notice-all').onclick=()=>{onlyUnread=false;render();};
  $('notice-unread').onclick=()=>{onlyUnread=true;render();};
  $('read-all').onclick=()=>{
    list.forEach(n=>n.read=true);
    persist();
  };
  $('notice-list').addEventListener('click',event=>{
    const item=event.target.closest('[data-notice]');
    if (!item) return;
    const n=list.find(x=>x.key===item.dataset.notice);
    if (!n) return;
    n.read=true;
    panel.close();
    persist();
    if(role==='student') document.dispatchEvent(new CustomEvent('mu:notice',{detail:n}));
    else if(n.kind==='sos') document.dispatchEvent(new CustomEvent('mu:case',{detail:{id:n.id}}));
  });
  window.addEventListener('storage',e=>{
    if(key && e.key===key) reload();
    if(e.key?.startsWith(prefix+'pref:')) loadPrefs();
  });
  function pendingPoints(){
    return [...new Set(list.filter(n=>n.status&&n.status!=='done').map(n=>n.pointId))];
  }
  return Object.freeze({round,record,photo,cases,staff,clearStaff,pendingPoints});
})();
