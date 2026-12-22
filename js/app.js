(() => {
  'use strict';
  const {esc,icon,kg,call,toast,uuid,today,mock}=UI;
  const sortingLive=window.MU_SORTING_LIVE===true;
  let photosEnabled=!sortingLive;
  const $=id=>document.getElementById(id);
  const text=(id,value)=>{
    const e=$(id);
    if(e&&e.textContent!==value)e.textContent=value;
    if((id==='weight-error'||id==='operation-state'||id==='sortNote')&&$('draft-state'))
      $('draft-state').hidden=!!($('operation-state')?.textContent||$('weight-error')?.textContent||$('sortNote')?.textContent);
  };
  const show=(id,visible)=>$(id).hidden=!visible;
  const role=document.body.dataset.role;
  const reportOnly=document.body.dataset.reportOnly==='true';
  // The form and confirmed writes do not depend on graphics or a notification widget.
  function scene(action,...args){
    try{return window.MUClay?.[action]?.(...args);}catch{return undefined;}
  }
  function notify(action,...args){
    try{window.Notices?.[action]?.(...args);}catch{console.warn('แสดงการแจ้งเตือนไม่ได้');}
  }
  const paintIcons=()=>document.querySelectorAll('[data-icon]').forEach(el=>el.innerHTML=icon(el.dataset.icon,el.classList.contains('mark')?29:20));
  paintIcons();
  text('mode',mock?'ข้อมูลจำลอง':sortingLive?'MU Waste Sorting':'โครงการทดสอบ');
  if(mock && typeof PreviewSession !== 'undefined' && PreviewSession.temporary){
    text('mode','จำลองชั่วคราว');
    $('mode').title='ข้อมูลจะหายเมื่อปิดหรือโหลดหน้าใหม่';
  }
  function connection() {
    show('network',!navigator.onLine);
    text('network',navigator.onLine?'':'ออฟไลน์ · ยังไม่ส่งข้อมูล');
  }
  connection();
  for(const e of ['online','offline']) window.addEventListener(e,connection);
  if(role!=='student') { Staff.start(role); return; }

  const prefix=mock?'mu:v2:':'mu:test:v2:';
  let ev,materials,issues,point,draft,pane='entry',busy=false,restored=false,previewURL='',pendingAction=false;
  let setup=false;
  const welcoming=()=>!reportOnly && pane==='entry' && setup;
  let confirmedReporter='', preferredRoundPoint='';
  const enteringReporter=()=>reportOnly && !confirmedReporter;
  const selectingRoundPoint=()=>reportOnly && !!confirmedReporter && pane==='entry' && setup;
  let roundPointPurpose='entry';
  const hasShortcuts=()=>ev.open && ev.points.length>0 && ev.points.length<=10;
  const scoped=name=>prefix+name+':'+ev.id+':'+point.id+(reportOnly?':reporter:'+encodeURIComponent(confirmedReporter):'');
  const get=(key,fallback)=>{
    try{return JSON.parse(localStorage.getItem(key)||'null')??fallback;}
    catch{return fallback;}
  };
  const put=(key,v)=>{
    try { if(v==null)localStorage.removeItem(key); else localStorage.setItem(key,JSON.stringify(v)); return true; }
    catch { toast('พื้นที่เก็บข้อมูลไม่พอ อย่าเพิ่งปิดหน้านี้'); return false; }
  };
  const cat=id=>materials.find(m=>m.id===id);
  const statusNames={sent:'ส่งแล้ว',claimed:'ทีมงานรับทราบแล้ว',going:'กำลังไป',done:'จัดการแล้ว'};
  const displayName=id=>id==='landfill'?'ขยะไปหลุมฝังกลบ':cat(id)?.name||id;
  const unit=id=>cat(id)?.unit||'kg';
  const unitText=id=>unit(id)==='kg'?'กก.':/^(l|liter|litre)$/i.test(unit(id))?'ลิตร':unit(id);
  const inputName=id=>displayName(id)+(id==='landfill'?' · '+cat(id).name:'')+' '+(unit(id)==='kg'?'กิโลกรัม':unitText(id));
  const modelIds=new Set(['pet','glass','plastic','skewer','cutlery','fibre','food','water','landfill']);
  // The scale and numerical aggregate are for kilograms only.
  function mass(weights){
    const entries=Object.entries(weights).filter(([id])=>unit(id)==='kg');
    return entries.length?entries.reduce((s,[,n])=>s+Math.round(Number(String(n).replace(',','.'))*1000),0)/1000:null;
  }
  function operation(message=''){
    text('operation-state',message);
    if($('operation-state'))$('operation-state').dataset.state=message==='ส่งไม่สำเร็จ'?'error':message==='บันทึกแล้ว'?'success':'';
  }
  const vars=new URLSearchParams(location.search);
  const param=k=>window.GAS_TEST!==true ? vars.get(k) : window['START_'+k.toUpperCase()];
  function selected() { return ev?.points.find(pt=>pt.id===$('point').value); }
  const newDraft=()=>({id:uuid(),token:UI.random(),date:$('date').value,recorder:$('recorder').value,weights:{}});
  function note(msg='') { text('sortNote',msg); }
  function clearErrors() {
    text('detail-error',''); text('weight-error',''); note();operation();
    document.querySelectorAll('#frame [aria-invalid]').forEach(n=>n.removeAttribute('aria-invalid'));
  }
  function invalid(id,message,field) {
    scene('react','error');
    text(id,message);
    if(field) { field.setAttribute('aria-invalid','true'); field.focus(); }
    return false;
  }
  function pointOK() {
    if(!ev?.open) return invalid('detail-error','ขณะนี้ยังไม่รับข้อมูล');
    if(!point || point.id!==selected()?.id) {
      const field=$('point-field').hidden ? $('shortcuts').querySelector('button') : $('point');
      return invalid('detail-error','เลือกจุดคัดแยก',field);
    }
    return true;
  }
  function detailsOK() {
    clearErrors();
    if(!/^[1-9]\d{3}-\d{2}-\d{2}$/.test($('date').value) || !$('date').validity.valid) return invalid('detail-error','กรุณาระบุวันที่',$('date'));
    if(!pointOK())return false;
    if(reportOnly && !confirmedReporter)return false;
    if(!$('recorder').value.trim())return invalid('detail-error','กรุณากรอกชื่อผู้บันทึก',$('recorder'));
    return true;
  }
  function valid(raw) {
    const v=raw.trim().replace(',','.');
    return /^(?:\d{1,6}(?:\.\d{1,3})?|\.\d{1,3})$/.test(v)&&(ev.allowZero||Number(v)>0);
  }
  function weightMessage(raw='') {
    const v=String(raw).trim().replace(',','.');
    if(/^-/u.test(v))return 'กรอกค่าที่ไม่ติดลบ';
    if(/^\d*\.\d{4,}$/.test(v))return 'ใช้ทศนิยมไม่เกิน 3 ตำแหน่ง';
    if(/^\d{7,}/.test(v))return 'กรอกตัวเลขไม่เกิน 6 หลัก';
    if(!ev.allowZero&&v&&Number(v)===0)return 'กรอกค่ามากกว่า 0 หรือเว้นว่าง';
    return 'กรอกตัวเลขให้ถูกต้อง';
  }
  const tileFields=()=>[...document.querySelectorAll('[data-weight]')];
  function renderDate() {
    const value=$('date').value;
    text('thai-date',value?UI.date(value):'');
    $('date').classList.toggle('localized',!!value);
  }
  function renderTotal() {
    renderDate();
    const fields=tileFields(),weights={};
    let bad=false;
    for(const el of fields) {
      const v=el.value.trim(),ok=!!v&&valid(v);
      el.closest('label').classList.toggle('filled',ok);
      if(v&&!ok){bad=true;continue;}
      if(ok)weights[el.dataset.weight]=v;
    }
    const total=bad?null:mass(weights);
    text('total',total===null?'–':kg(total));
    scene('weigh',total??0);
    text('count-filled',Object.keys(weights).length+' / '+fields.length+' ประเภท');
    text('draft-state',draft&&!draft.unsaved?'ร่างในเครื่อง':'');
    show('clear',!!draft);
    text('submit-label',busy?'กำลังส่ง…':draft&&(restored||draft.tried)?'ส่งอีกครั้ง':'บันทึกน้ำหนัก');
  }
  function storeDraft() {
    renderDate();clearErrors();
    if(!point||busy)return;
    const raw=tileFields().filter(el=>el.value.trim());
    if(!raw.length && !draft?.tried) {draft=null;restored=false;}
    else{
      if (!draft) draft = newDraft();
      draft.weights=Object.fromEntries(raw.map(el=>[el.dataset.weight,el.value]));
      draft.date=$('date').value;
      draft.recorder=$('recorder').value;
      if(!navigator.onLine)restored=true;
    }
    if(draft)delete draft.unsaved;
    if(!put(scoped('draft'),draft)){
      if(draft)draft.unsaved=true;
      text('weight-error','เก็บร่างไม่ได้ อย่าปิดหน้า');
    }
    renderTotal();
  }
  function shortPoints() {
    const visible=hasShortcuts() && welcoming();
    show('shortcuts',visible);
    show('quick-points',visible);
    $('shortcuts').innerHTML=visible ? ev.points.map((p,i)=>{
      const name=p.name==='จุดคัดแยก '+(i+1)?String(i+1).padStart(2,'0'):p.name;
      return '<button type="button" data-choose="'+esc(p.id)+'" aria-pressed="'+(p.id===point?.id)+'" aria-label="'+esc(p.name)+'"><span>'+esc(name)+'</span></button>';
    }).join('') : '';
    $('shortcuts').classList.toggle('named',ev.points.some((p,i)=>p.name!=='จุดคัดแยก '+(i+1)));
    for(const b of document.querySelectorAll('[data-choose]')) b.onclick=()=>{
      if(busy)return;
      $('point').value=b.dataset.choose;changePoint();
      const target=[...document.querySelectorAll('[data-choose]')].find(el=>el.dataset.choose===point?.id);
      scene('point',target || $('point'));
      (target || $('point')).focus({preventScroll:true});
    };
  }
  function renderTypes() {
    shortPoints();
    const categories=point ? point.categories : [];
    show('entry',pane==='entry'&&!setup&&!!categories.length&&ev.open);
    $('types').innerHTML='<div class="tiles">'+categories.map(id=>{
      const m=cat(id);
      const model=modelIds.has(id)?' data-model="'+esc(id)+'"':'';
      const glyph=id==='cap'?'caps':m?.icon||id;
      return '<label class="tile" data-type="'+esc(id)+'"><span class="surface"><span class="tile-head"><span class="material-icon"'+model+'>'+icon(glyph,24)+'</span><strong title="'+esc(m?.name||id)+'">'+esc(displayName(id)).replace(/อื่น ๆ/g,'<span class="phrase">$&</span>')+'</strong></span>'+
        '<span class="input-row"><input type="text" inputmode="decimal" autocomplete="off" maxlength="16" data-weight="'+esc(id)+'" aria-label="'+esc(inputName(id))+'" aria-describedby="weight-error" placeholder="—" value="'+esc(draft?.weights?.[id]??'')+'"><span>'+esc(unitText(id))+'</span></span></span></label>';
    }).join('')+'</div>';
    for(const input of tileFields()) input.disabled=!point||!ev.open;
    for(const el of tileFields()){
      el.oninput=storeDraft;
      el.onfocus=()=>ensureVisible(el);
      el.onblur=()=>{if(el.value.trim()&&!valid(el.value)) {el.setAttribute('aria-invalid','true'); text('weight-error',weightMessage(el.value));}};
    }
  }
  // Wait for final keyboard geometry before adjusting the scroll position.
  let revealTimer;
  function ensureVisible(target){
    if(!target?.matches?.('[data-weight]'))return;
    clearTimeout(revealTimer);
    revealTimer=setTimeout(()=>{
      if(document.activeElement!==target)return;
      const viewport=window.visualViewport,top=viewport?.offsetTop||0;
      const rail=$('savebar').getBoundingClientRect(),bounds=target.getBoundingClientRect();
      const floor=rail.left<bounds.right&&rail.right>bounds.left?rail.top:Infinity;
      const bottom=Math.min(top+(viewport?.height||window.innerHeight),floor);
      if(bounds.top<top+8||bounds.bottom>bottom-8)
        ($('student')?.parentElement?.classList?.contains('mu-app-card') ? $('student') : window)
          .scrollBy(0,(bounds.top+bounds.bottom-top-Math.max(bottom,top+64))/2);
    },110);
  }
  window.visualViewport?.addEventListener('resize',()=>ensureVisible(document.activeElement));
  function changePoint(initial=false) {
    clearErrors();
    const prev=point;
    point=selected();

    text('active-code', point ? point.id : '');
    text('point-name',point ? point.name : '');
    text('photo-status','');text('request-status','');$('receipt').innerHTML='';
    if(!initial && prev && prev.id!==point?.id && draft){ $('date').value=today(); $('recorder').value=''; }
    draft=point && !enteringReporter()?get(scoped('draft'),null):null;
    restored=!!draft;
    if(reportOnly)$('recorder').value=confirmedReporter;
    if(draft){
      if(!reportOnly)$('recorder').value=draft.recorder;
      $('date').value=draft.date;
    }
    if(point || !initial)put(prefix+'point:'+ev.id,point?.id);
    if(!initial && mock && (vars.has('point')||vars.has('event')) && location.protocol!=='file:'){
      const url=new URL(location.href); url.searchParams.delete('point');url.searchParams.delete('event');
      history.replaceState(null,'',url);
    }
    renderTypes();renderTotal();setAvailability();renderTickets();readRequests();
  }
  function renderRoundPointPicker(visible) {
    const picker=$('round-point-picker');
    if(!picker)return;
    const naming=enteringReporter();
    show('round-name-form',naming);
    show('round-point-picker',visible);
    show('details',!visible&&!naming);
    if(!visible)return;
    text('round-point-intro',roundPointPurpose==='sos'?'เลือกจุดที่ต้องการแจ้งเหตุ':'เลือกจุดที่ต้องการบันทึกน้ำหนัก');
    const list=$('round-point-list');
    const rows=ev.points.map(p=>`<li><button type="button" data-round-point="${esc(p.id)}" ${busy||!ev.open?'disabled':''}>
      <span class="round-point-pin" aria-hidden="true">${icon('pin',20)}</span>
      <strong>${esc(p.name)}${p.id===preferredRoundPoint?' <small class="round-link-mark">จุดจากลิงก์</small>':''}</strong><span class="round-point-arrow" aria-hidden="true">${icon('arrow',18)}</span>
    </button></li>`).join('');
    if(list.dataset.rendered!==rows) { list.innerHTML=rows; list.dataset.rendered=rows; }
  }
  function setAvailability() {
    for(const id of ['point','date','recorder','sort','photo','begin']) $(id).disabled=busy||!ev?.open;
    document.querySelectorAll('#reasons button').forEach(n=>n.disabled=busy||!ev?.open);
    for(const n of tileFields())n.disabled=busy||!ev.open||!point;
    const welcome=welcoming(), choose=hasShortcuts() && welcome, picking=selectingRoundPoint(), naming=enteringReporter();
    const from=scene('capture');
    $('student').classList.toggle('setup',welcome);
    $('student').classList.toggle('service',pane!=='entry');
    $('student').classList.toggle('choose-point',!point);
    $('student').classList.toggle('weighing',!welcome && pane==='entry' && !!point && ev.open);
    document.documentElement.classList.toggle('home',welcome);
    text('title',naming?'ยืนยันชื่อผู้คัดแยก':picking?'เลือกจุดคัดแยกขยะ':welcome?'ยินดีต้อนรับ':pane==='entry'?(reportOnly?'รายงานการคัดแยกขยะ':'บันทึกขยะ'):'ขอความช่วยเหลือ');
    renderRoundPointPicker(picking);
    show('begin',welcome);
    if($('start-slot'))show('start-slot',welcome);
    const canGoBack=reportOnly ? !naming&&(picking||!!point) : !picking&&!welcome&&pane==='entry';
    if(reportOnly)$('back').setAttribute('aria-label',picking?'กลับไปยืนยันชื่อ':'กลับไปเลือกจุด');
    show('back',!reportOnly || canGoBack);
    if($('back').style)$('back').style.visibility=canGoBack?'visible':'hidden';
    $('back').setAttribute('aria-hidden',String(!canGoBack));
    $('back').disabled=busy||!canGoBack;
    show('point-field',!(welcome && choose));
    show('point-name',!!point&&point.name.length>18&&pane==='entry'&&!setup);
    show('entry',!naming&&!picking&&!welcome && pane==='entry'&&!!tileFields().length&&ev.open);
    show('shortcuts',choose);
    show('quick-points',choose);
    for(const id of ['latest','clear','entryTab','sosTab'])$(id).disabled=busy;
    if(reportOnly)for(const id of ['entryTab','sosTab'])$(id).disabled=busy||!ev.open;
    show('savebar',!naming&&!picking&&!welcome&&pane==='entry'&&!!point&&!!ev.open);
    if(!ev.open)text('detail-error','ขณะนี้ยังไม่รับข้อมูล');
    show('photo',photosEnabled&&!welcome&&pane==='entry'&&!!point&&!!ev.open);
    show('latest',!welcome&&pane==='entry'&&!!point);
    $('latest').disabled=busy||!point;
    show('date-field',pane==='entry'); show('recorder-field',pane==='entry');
    scene('mode',welcome?'welcome':pane,from);
  }
  function roundBanner() {
    notify('round',ev);
    text('open',ev.open?'เปิดรอบ':'ยังไม่เปิดรอบ');
    $('open').classList.toggle('closed',!ev.open);
    text('eventName',ev.name);text('eventDate',UI.date(ev.date)+(ev.endDate&&ev.endDate!==ev.date?' – '+UI.date(ev.endDate):''));
  }
  function tab(k) {
    if(busy || (reportOnly && pendingAction))return;
    if(reportOnly && (!confirmedReporter || setup || !point)) {
      setup=true;roundPointPurpose=k;pane='entry';
    } else pane=k;
    clearErrors();
    for(const id of ['entry','sos']) {
      $(id+'Tab').setAttribute('aria-pressed',String(k===id));
      show(id==='entry'?'entry':id+'Card',pane===id);
    }
    if(!reportOnly && k==='entry' && !point) setup=true;
    shortPoints();
    $('frame').classList.toggle('secondary',pane!=='entry');
    show('requests',pane!=='entry');text('request-status','');$('receipt').innerHTML='';
    setAvailability();renderTickets();readRequests();
    ($('student')?.parentElement?.classList?.contains('mu-app-card') ? $('student') : window).scrollTo(0,0);
    $('title').focus({preventScroll:true});
  }
  async function save() {
    if(busy||pendingAction||!detailsOK())return;
    const fields=tileFields();
    for(const el of fields)if(el.value.trim()&&!valid(el.value))return invalid('weight-error',weightMessage(el.value),el);
    if(!fields.some(el=>el.value.trim()))return invalid('weight-error','กรอกน้ำหนักอย่างน้อย 1 ประเภท',fields[0]);
    storeDraft();
    draft.tried=true;
    const key=scoped('draft');
    if(!put(key,draft)){operation('ส่งไม่สำเร็จ');return;}
    busy=true;operation('กำลังส่ง');setAvailability();renderTotal();
    try {
      const {id,token,date,recorder,weights}=draft;
      const r=await call('record',{id,token,eventId:ev.id,pointId:point.id,date,recorder,weights});
      if(r?.id!==id||r.eventId!==ev.id||r.pointId!==point.id||!r.weights||!r.version)throw new Error('ยังไม่ยืนยันผล ลองส่งด้วยรหัสเดิม');
      if(!put(scoped('latest'),{id,token,expiresAt:r.expiresAt})) {
        operation('บันทึกแล้ว');text('weight-error','เก็บใบรับไม่ได้ ลองส่งอีกครั้ง');return;
      }
      if(get(key,null)?.id===id)put(key,null);
      draft=null;restored=false;
      // Keep the actual inputs and their labels mounted during confirmation.
      for(const input of fields)input.value='';
      operation('บันทึกแล้ว');
      const saved=mass(r.weights);
      note(saved===null?'':kg(saved)+' กก.');
      notify('record',r,point);
      scene('react','success');
    } catch(e){operation('ส่งไม่สำเร็จ');text('weight-error',e.message);scene('react','error');}
    finally{busy=false;setAvailability();renderTotal();}
  }

  const dialog=$('dialog');
  function cleanup() {
    if(previewURL)URL.revokeObjectURL(previewURL);
    previewURL='';dialog.innerHTML='';
  }
  dialog.oncancel=e=>{if(pendingAction)e.preventDefault();};
  dialog.onclose=()=>{if(!dialog.open)cleanup();};
  function modal(title,body) {
    cleanup();
    dialog.innerHTML='<div class="section-title"><h2 id="dialog-title">'+esc(title)+'</h2><button class="x" aria-label="ปิด" id="x">'+icon('close')+'</button></div>'+body+'<p role="alert" class="error" id="modal-error"></p>';
    $('x').onclick=()=>dialog.close();
    if($('cancel'))$('cancel').onclick=()=>dialog.close();
    if(!dialog.open)dialog.showModal();
  }
  const actions=(id,label,cls='')=>'<div class="actions"><button id="cancel" class="btn light"><span>ยกเลิก</span></button><button id="'+id+'" class="btn '+cls+'"><span>'+label+'</span></button></div>';
  function blockModal(state) {
    pendingAction=state;
    dialog.querySelectorAll('button,input').forEach(n=>n.disabled=state);
  }
  const who=()=>'<p class="modal-sub">'+esc(ev.name)+' · '+esc(point.name)+'</p>';
  function clearDraft() {
    modal('ล้างร่างที่ยังไม่ส่ง?',who()+actions('confirm-clear','ล้างร่าง'));
    $('confirm-clear').onclick=()=>{
      if(put(scoped('draft'),null)){
        draft=null;restored=false;$('recorder').value=reportOnly?confirmedReporter:'';$('date').value=today();
        clearErrors();renderTypes();renderTotal();dialog.close();
      }
    };
  }
  async function latest() {
    if(!point)return invalid('detail-error','เลือกจุดเพื่อดูรายการล่าสุด',$('point'));
    const receipt=get(scoped('latest'),null);
    if(!receipt || receipt.expiresAt<=Date.now()) {
      if(receipt)put(scoped('latest'),null);
      modal('รายการล่าสุด',who()+'<p>'+(receipt?'หมดเวลาแก้ไขแล้ว กรุณาติดต่อทีมงาน':'ยังไม่มีใบรับที่แก้ไขได้ในเครื่องนี้')+'</p>');return;
    }
    modal('รายการล่าสุด','<p>กำลังตรวจสอบใบรับ…</p>');
    blockModal(true);
    try{
      const r=await call('latest',receipt);
      if(r.eventId!==ev.id||r.pointId!==point.id)throw new Error('ใบรับไม่ตรงกับจุดนี้');
      const header=who()+'<p>'+UI.date(r.date)+' · '+esc(r.recorder)+' · '+UI.time(r.createdAt)+' น.</p>';
      const rows=edit=>Object.entries(r.weights).map(([id,value])=>'<label class="detail-row"><span>'+esc(displayName(id))+'</span>'+
        (edit?'<input inputmode="decimal" data-edit="'+esc(id)+'" value="'+esc(value)+'" aria-label="'+esc(inputName(id))+'">':'<b>'+kg(value)+' '+esc(unitText(id))+'</b>')+'</label>').join('');
      const ok=r.expiresAt>Date.now()&&ev.open;
      modal('รายการล่าสุด',header+rows(false)+'<p class="hint">'+(ok?'แก้ไขได้ถึง '+UI.time(r.expiresAt)+' น.':'กรุณาติดต่อทีมงานเพื่อแก้ไข')+'</p>'+
        (ok?'<button class="btn full" id="edit"><span>'+icon('edit')+'แก้รายการ</span></button>':''));
      if(ok)$('edit').onclick=()=>{
        const requestId=uuid();
        modal('แก้รายการ',header+rows(true)+actions('save-edit','บันทึกการแก้ไข'));
        $('save-edit').onclick=async()=>{
          const weights={};
          for(const input of dialog.querySelectorAll('[data-edit]')){
            if(!valid(input.value))return invalid('modal-error',weightMessage(input.value),input);
            weights[input.dataset.edit]=input.value;
          }
          blockModal(true);
          try {
            const changed=await call('edit',{id:r.id,version:r.version,token:receipt.token,weights,requestId});
            if(changed?.id!==r.id||changed.version!==r.version+1)throw new Error('ยังไม่ยืนยันการแก้ไข');
            notify('record',changed,point);
            dialog.close();operation('บันทึกแล้ว');note('แก้ไขเรียบร้อย');scene('react','edited');
          }catch(e){text('modal-error',e.message);}
          finally {blockModal(false);}
        };
      };
    }catch(e){text('modal-error',e.message); dialog.querySelector('p').textContent='เปิดรายการไม่ได้';}
    finally{blockModal(false);}
  }

  function photo() {
    if(!detailsOK())return;
    const context={eventId:ev.id,pointId:point.id,recorder:$('recorder').value.trim(),date:$('date').value};
    modal('ถ่ายรูปหมู่ (หลักฐาน AT)',who()+'<p>'+UI.date(context.date)+' · '+esc(context.recorder)+'</p>'+
      (sortingLive?'<p class="hint">แนบเฉพาะภาพหลักฐานของกิจกรรมที่ได้รับอนุญาต</p>':'<p class="hint">ใช้รูปทดสอบเท่านั้น</p>')+
      '<div class="actions"><button class="btn light" id="take"><span>'+icon('camera')+'ถ่ายรูป</span></button><button class="btn light" id="browse"><span>เลือกจากเครื่อง</span></button></div>'+
      '<input type="file" id="gallery" accept="image/jpeg,image/png,image/webp" hidden><input type="file" id="camera" accept="image/*" capture="environment" hidden>'+
      '<img alt="ตัวอย่างรูปหมู่" id="preview" hidden>'+
      '<button id="remove-photo" class="text-action" hidden>เอารูปออก</button><progress id="progress" aria-label="กำลังส่งรูป" hidden></progress>'+
      '<p role="status" id="upload-status"></p><button id="upload" class="btn full" hidden><span>'+icon('arrowUpRight')+'ส่งหลักฐาน</span></button>');
    let file,id;
    $('take').onclick=()=>$('camera').click();
    $('browse').onclick=()=>$('gallery').click();
    function remove() {
      file=null;id=null;
      if(previewURL)URL.revokeObjectURL(previewURL);
      previewURL='';
      $('preview').removeAttribute('src');
      for(const key of ['preview','remove-photo','upload','progress'])show(key,false);
      for(const key of ['modal-error','upload-status'])text(key,'');
    }
    $('remove-photo').onclick=remove;
    for(const k of ['gallery','camera'])$(k).onchange=async e=>{
      const next=e.target.files[0];e.target.value='';
      if(!next)return;
      remove();
      if(!['image/jpeg','image/png','image/webp'].includes(next.type)||next.size>5242880||!next.size){
        text('modal-error','ใช้ JPEG, PNG หรือ WebP ไม่เกิน 5 MB หากเป็น HEIC ให้แปลงก่อน');return;
      }
      const url=previewURL=URL.createObjectURL(next);
      // Some mobile engines defer decode() while an image is hidden.
      // Its native load event also confirms this local preview is usable.
      const image=$('preview');
      const ready=new Promise((resolve,reject)=>{
        image.onload=()=>image.naturalWidth>0?resolve():reject(new Error('ภาพไม่สมบูรณ์'));
        image.onerror=()=>reject(new Error('เปิดรูปไม่ได้'));
      });
      text('upload-status','กำลังเปิดรูป…');
      try {
        image.src=url;
        if(typeof image.decode==='function')await Promise.race([ready,image.decode()]);
        else await ready;
        if(previewURL!==url)return;
        text('upload-status','');
        file=next;id=uuid();
        for(const key of ['preview','remove-photo','upload'])show(key,true);
      }catch { if(previewURL===url){remove();text('modal-error','เปิดรูปไม่ได้ กรุณาเลือกไฟล์ใหม่');} }
      finally { if(image.src===url||!image.src)image.onload=image.onerror=null; }
    };
    $('upload').onclick=async()=>{
      if(!file||pendingAction)return;
      blockModal(true);show('progress',true);text('modal-error','');text('upload-status','กำลังอ่านไฟล์…');
      try{
        const base64=await new Promise((resolve,reject)=>{
          const reader=new FileReader();
          reader.onload=()=>resolve(reader.result.split(',')[1]);
          reader.onerror=()=>reject(new Error('อ่านรูปไม่ได้'));
          reader.readAsDataURL(file);
        });
        text('upload-status','กำลังตรวจหลักฐาน…');
        const result=await call('photo',{id,...context,mime:file.type,size:file.size,base64});
        if(result?.linked!==true||result.id!==id||result.pointId!==context.pointId||result.eventId!==context.eventId||result.recorder!==context.recorder||result.date!==context.date)
          throw new Error('ยังไม่ยืนยันหลักฐาน ลองอีกครั้ง');
        notify('photo',result,point);
        text('photo-status','ส่งหลักฐาน AT แล้ว');
        dialog.close();
      }catch(e){text('modal-error',e.message);text('upload-status','ยังไม่ยืนยันหลักฐาน');show('progress',false);}
      finally{blockModal(false);}
    };
  }
  // Only this browser's private receipts can resolve SOS tickets. A pending
  // receipt allows a read-only recovery after a dropped confirmation. Reopening
  // the app or reconnecting never calls the request action.
  const receiptKey=prefix+'sos-receipts';
  const receipts=()=>{
    const list=get(receiptKey,[]);
    return Array.isArray(list)?list.filter(c=>c?.id&&c.eventId&&c.pointId&&/^[a-f0-9]{64}$/.test(c.token)):[];
  };
  const matching=(r,c)=>c?.id===r.id&&c.kind==='sos'&&c.eventId===r.eventId&&
    typeof c.pointId==='string'&&issues.includes(c.reason)&&Object.keys(statusNames).includes(c.status)&&Number.isFinite(c.createdAt);
  let previousTickets='';
  function renderTickets(){
    if(pane!=='sos')return;
    const cards=receipts().filter(c=>c.status&&!c.unavailable)
      .sort((a,b)=>b.createdAt-a.createdAt).map(c=>{
        const prior=c.eventId!==ev.id;
        const place=prior?c.pointName:ev.points.find(p=>p.id===c.pointId)?.name||c.pointName;
        const at=c.updatedAt||c.claimedAt||c.createdAt;
        return '<article class="ticket" data-status="'+esc(c.status)+'"><strong>'+esc(place)+' · '+esc(c.reason)+'</strong>'+
          '<span>'+esc(statusNames[c.status])+'</span><small>'+(prior?esc(c.eventName)+' · ':'')+
          esc(UI.date(new Date(at+25200000).toISOString().slice(0,10)))+' · '+esc(UI.time(at))+' น.</small></article>';
      }).join('');
    if(cards!==previousTickets||!$('receipt').innerHTML)$('receipt').innerHTML=cards;
    previousTickets=cards;
  }
  // Keep the private token out of the bell, DOM, URLs and alert payloads.
  function applyStatus(requested,answers,verifiedList=false){
    const current=receipts(),confirmed=[],toAcknowledge=[];
    let changed=false;
    for(const request of requested){
      const row=current.find(c=>c.id===request.id&&c.token===request.token);
      if(!row)continue;
      const item=answers.find(c=>matching(row,c));
      if(!item){
        if(verifiedList&&row.status&&!row.unavailable&&row.status===request.status){
          row.unavailable=true;changed=true;
        }
        continue;
      }
      if((item.updatedAt||item.createdAt)<(row.updatedAt||0))continue;
      // A verified receipt follows the ticket if an admin corrects the point or reason.
      const pointName=(item.eventId===ev.id&&ev.points.find(p=>p.id===item.pointId)?.name)||
        (row.pointId===item.pointId?row.pointName:item.pointId);
      const update={pointName,pointId:item.pointId,reason:item.reason,
        status:item.status,createdAt:item.createdAt,updatedAt:item.updatedAt||item.createdAt,
        claimedAt:item.claimedAt||null,unavailable:false};
      if(Object.keys(update).some(k=>row[k]!==update[k])){
        Object.assign(row,update);changed=true;
      }
      if(row.eventId===ev.id)confirmed.push(item);
      if(row.claimedAt&&!row.ackSeen&&!document.hidden){
        row.ackSeen=true;changed=true;toAcknowledge.push(row);
      }
    }
    if(changed&&!put(receiptKey,current))return;
    if(confirmed.length)notify('cases',confirmed);
    if(toAcknowledge.length)toast('ทีมงานรับทราบแล้ว');
    renderTickets();
  }
  // Automatic polls share one read. A deliberate refresh waits for older
  // responses, then reads again so it cannot miss a just-confirmed handoff.
  let statusRead=null;
  async function readRequests(fresh=false){
    if(statusRead){
      if(fresh!==true)return statusRead;
      await statusRead;
      return readRequests();
    }
    if(!navigator.onLine||!ev||document.hidden||pendingAction)return;
    const all=receipts();
    if(!all.length)return;
    statusRead=pollReceipts(all);
    try { await statusRead; } finally { statusRead=null; }
  }
  async function pollReceipts(all){
    try {
      // Never use a public ticket ID on its own. Verify at most 100 at a time.
      for(const eventId of new Set(all.map(r=>r.eventId))){
        const group=all.filter(r=>r.eventId===eventId);
        for(let i=0;i<group.length;i+=100){
          const chunk=group.slice(i,i+100);
          const answers=await call('status',{eventId,receipts:chunk.map(({id,token})=>({id,token}))});
          if(!Array.isArray(answers))throw new Error('ยังตรวจสอบสถานะไม่ได้');
          if(pendingAction)continue;
          const merge=()=>applyStatus(chunk,answers,true);
          // Serialize the check and acknowledgement across tabs of the same browser.
          if(navigator.locks?.request)await navigator.locks.request(prefix+'db',merge);else merge();
        }
      }
      if($('request-status').textContent==='ยังตรวจสอบสถานะไม่ได้')text('request-status','');
    }catch{
      if(pane==='sos')text('request-status','ยังตรวจสอบสถานะไม่ได้');
    }
  }
  function request(reason) {
    if(!pointOK()||pendingAction||dialog.open||!issues.includes(reason))return;
    clearErrors();
    const pointId=point.id,eventId=ev.id;
    modal('แจ้งขอความช่วยเหลือ','<p class="confirm">'+esc(point.name)+' '+esc(reason)+'?</p><p class="hint">'+
      esc(ev.name)+' · '+(mock?'ข้อมูลจำลอง':sortingLive?'MU Waste Sorting':'โครงการทดสอบ')+'</p>'+actions('confirm','ยืนยันส่ง','red'));
    $('confirm').onclick=async()=>{
      if(pendingAction||!dialog.open||pointId!==point?.id||eventId!==ev?.id)return;
      blockModal(true);
      text('modal-error','');
      try{
        const local=receipts();
        let receipt=local.find(c=>c.eventId===eventId&&c.pointId===pointId&&c.reason===reason&&!c.status);
        if(!receipt){
          receipt={id:uuid(),token:UI.random(),eventId,pointId,reason,eventName:ev.name,pointName:point.name};
          if(!put(receiptKey,[...local,receipt]))throw new Error('เก็บใบรับไม่ได้ กรุณาตรวจพื้นที่ว่าง');
        }
        const {id,token}=receipt;
        const answer=await call('request',{id,token,eventId,pointId,kind:'sos',reason});
        if(answer?.duplicate===true){
          put(receiptKey,receipts().filter(c=>c.id!==id));
          dialog.close();text('request-status','มีการแจ้งเหตุนี้แล้ว');
          return;
        }
        if(!matching(receipt,answer))throw new Error('ยังไม่ยืนยันการแจ้งเหตุ');
        applyStatus([receipt],[answer]);
        dialog.close();text('request-status','แจ้งทีมแล้ว');
        scene('react','sent');
      }catch(e){text('modal-error',e.message);}
      finally{blockModal(false);}
    };
  }
  let refreshing=false;
  async function refresh() {
    if(!navigator.onLine||!ev||busy||pendingAction||document.hidden||refreshing)return false;
    refreshing=true;
    try{
      const init=await call('bootstrap'),updated=init.event;
      if(pendingAction||busy)return false;
      const paused = $('intake-paused');
      const samePoints = updated && ev.id===updated.id && JSON.stringify(updated.points)===JSON.stringify(ev.points);
      if (paused && !updated?.open) {
        ev.open=false;setAvailability();roundBanner();dialog.close();
        show('fatal',false);
        if (draft?.unsaved) {
          text('detail-error','เก็บร่างในเครื่องไม่ได้ กรุณาอย่าเพิ่งปิดหน้านี้');
        } else {
          show('frame',false);show('intake-paused',true);
        }
        return true;
      }
      if(JSON.stringify(ev)!==JSON.stringify(updated)||JSON.stringify(materials)!==JSON.stringify(init.materials)){
        if(samePoints){
          ev=updated;materials=init.materials;roundBanner();setAvailability();
          if(!ev.open) {dialog.close();text('detail-error','ขณะนี้ยังไม่รับข้อมูล');}
          else {
            if (paused) show('intake-paused',false);
            show('frame',true);clearErrors();renderTypes();renderTotal();
          }
        }else{
          ev.open=false;setAvailability();roundBanner();dialog.close();
          if (!draft?.unsaved) {
            location.reload();
            return true;
          }
          text('detail-error','เก็บร่างในเครื่องไม่ได้ กรุณาอย่าเพิ่งปิดหน้านี้');
          return false;
        }
      }
      await readRequests(true);
      return true;
    }catch(e){text('detail-error',e.message);return false;}
    finally{refreshing=false;}
  }
  window.refreshWaste=refresh;
  async function start() {
    try{
      const init=await call('bootstrap');
      ev=init.event;materials=init.materials;issues=init.issues;
      if(sortingLive)photosEnabled=init.photosEnabled===true;
      if(!ev) {
        text('open','ยังไม่เปิดรอบ');
        $('open').classList.add('closed');
        if ($('intake-paused')) show('intake-paused',true);
        const waitForRound = async () => {
          try {
            if(!document.hidden && navigator.onLine && (await call('bootstrap')).event?.open) {
              location.reload();
              return;
            }
          } catch { /* Still waiting; keep the last confirmed state. */ }
          setTimeout(waitForRound,30000);
        };
        setTimeout(waitForRound,30000);
        return;
      }
      roundBanner();
      $('date').value=today();
      const fromLink=param('point'), round=param('event');
      const malformed=window.GAS_TEST!==true&&['point','event'].some(k=>vars.has(k)&&(!vars.get(k)||vars.getAll(k).length!==1));
      const mismatch=malformed||(round&&round!==ev.id);
      const savedPoint = reportOnly ? '' : get(prefix+'point:'+ev.id,'');
      const initial=mismatch?'':fromLink||(ev.points.some(p=>p.id===savedPoint)?savedPoint:'');
      for(const pt of ev.points) {
        const key=prefix+'latest:'+ev.id+':'+pt.id;
        const old=get(key,null);
        if(old&&old.expiresAt<=Date.now())put(key,null);
      }
      $('point').innerHTML='<option value="">เลือกจุดคัดแยก</option>'+ev.points.map(p=>'<option value="'+esc(p.id)+'">'+esc(p.name)+'</option>').join('');
      const validInitial=ev.points.some(p=>p.id===initial)?initial:'';
      if(reportOnly)preferredRoundPoint=validInitial;
      $('point').value=reportOnly?'':validInitial;
      setup=!$('point').value;
      $('round-name-form')?.addEventListener('submit',event=>{
        event.preventDefault();
        if(!ev?.open || busy || pendingAction)return;
        const input=$('reporter-name');
        const reporter=input.value.normalize('NFC').trim();
        if(!reporter){
          text('round-name-error','กรุณากรอกชื่อผู้คัดแยก');input.focus();return;
        }
        if(reporter.length>80 || /[\u0000-\u001f\u007f]/.test(reporter)){
          text('round-name-error','กรุณากรอกชื่อไม่เกิน 80 ตัวอักษร');input.focus();return;
        }
        text('round-name-error','');
        confirmedReporter=reporter;
        $('recorder').value=confirmedReporter;
        setup=true;
        tab(roundPointPurpose);
      });
      $('point').onchange=()=>{
        if(pane==='entry' && !$('point').value)setup=true;
        changePoint();
        if(point)scene('point',$('point'));
      };
      $('round-point-list')?.addEventListener('click',event=>{
        const chosen=event.target.closest('button[data-round-point]');
        if(!chosen || busy || pendingAction || !ev?.open || !selectingRoundPoint())return;
        if(!ev.points.some(p=>p.id===chosen.dataset.roundPoint))return;
        if(draft?.unsaved && point?.id!==chosen.dataset.roundPoint){toast('เก็บร่างในเครื่องไม่ได้ กรุณาบันทึกก่อนเปลี่ยนจุด');return;}
        $('point').value=chosen.dataset.roundPoint;
        text('round-picker-error','');
        setup=false;
        changePoint();
        tab(roundPointPurpose);
      });
      $('begin').onclick=()=>{
        if(!welcoming() || !detailsOK())return;
        setup=false;
        put(prefix+'point:'+ev.id,point.id);
        tab('entry');
      };
      $('back').onclick=()=>{
        if(busy || pendingAction)return;
        const previous = selectingRoundPoint()?roundPointPurpose:pane;
        if(selectingRoundPoint()){
          if(draft?.unsaved){toast('เก็บร่างในเครื่องไม่ได้ กรุณาบันทึกก่อนเปลี่ยนชื่อ');return;}
          confirmedReporter='';
          $('point').value='';
          $('recorder').value='';
          $('date').value=today();
          point=null;draft=null;restored=false;
          renderTypes();renderTotal();
        }
        setup=true;
        tab(reportOnly ? previous : 'entry');
      };
      $('recorder').oninput=storeDraft;$('date').oninput=storeDraft;
      $('clear').onclick=clearDraft;$('sort').onclick=save;$('latest').onclick=latest;$('photo').onclick=photo;
      $('reasons').innerHTML=issues.map((reason,i)=>'<button class="issue"><span>'+'<i data-model="'+['landfill','cutlery','beacon'][i]+'">'+icon(['trash','box','help'][i],29)+'</i>'+'<strong>'+esc(reason)+'</strong>'+icon('arrow')+'</span></button>').join('');
      [...$('reasons').children].forEach((b,i)=>b.onclick=()=>request(issues[i]));
      for(const k of ['entry','sos'])$(k+'Tab').onclick=()=>tab(k);
      show('frame',true);changePoint(true);
      document.addEventListener('mu:notice', e=>{
        const n=e.detail;
        if(!n||busy||pendingAction||enteringReporter()||n.eventId!==ev.id)return;
        if(n.pointId)setup=false;
        if(n.pointId&&n.pointId!==point?.id){
          if(!ev.points.some(p=>p.id===n.pointId))return;
          $('point').value=n.pointId; changePoint();
        }
        tab(n.kind==='sos'?'sos':'entry');
        if(n.kind==='weight'&&point&&get(scoped('latest'),null)?.id===n.id)latest();
        else if(n.kind==='photo') text('photo-status',n.title+' · '+point.name);
        else if(n.kind==='weight') note(n.title+' · '+n.detail);
      });
      if(mismatch||(fromLink&&!validInitial))text(reportOnly?'round-picker-error':'detail-error','ลิงก์ไม่ตรงกับรอบนี้ กรุณาเลือกจุดใหม่');
      window.addEventListener('online',()=>{if(draft){restored=true;renderTotal();}refresh();});
      window.addEventListener('offline',()=>{if(draft){restored=true;renderTotal();}});
      window.addEventListener('storage',e=>{
        if(mock&&e.key==='mu:v2:db')refresh();
        if(e.key===receiptKey)renderTickets();
      });
      document.addEventListener('visibilitychange',refresh);
      setInterval(refresh,mock?15000:30000);
      setInterval(readRequests,3000);
    }catch(e){show('fatal',true);text('fatal','เปิดแบบฟอร์มไม่ได้ · '+e.message);text('open','ยังไม่พร้อม');}
  }
  if(sortingLive && document.getElementById('membership-lobby')){
    window.addEventListener('mu-member-verified',start,{once:true});
  }else start();
})();
