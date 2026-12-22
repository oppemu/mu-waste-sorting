// Staff pages use the same adapter as the student form. A route is not a permission.
const Staff = (() => {
  'use strict';

  const names = { sent: 'ส่งแล้ว', claimed: 'รับทราบแล้ว', going: 'กำลังไป', done: 'จัดการแล้ว' };
  const reportNames = { missing: 'ยังไม่ส่ง', zero: 'ส่งแล้ว 0 กก.', sent: 'ส่งแล้ว' };
  const byId = (list, id) => list.find(x => x.id === id);
  const pointOf = (event, pointId) => byId(event.points, pointId);
  const validKg = kg => Number.isFinite(kg) && kg >= 0;

  // Compute exclusively from committed records. Null means that no measurement exists.
  function sumKg(values) {
    return values.length ? values.reduce((g, kg) => g + Math.round(1000 * kg), 0) / 1000 : null;
  }

  function summary(data, eventId, date = '', pointId = '') {
    const event = byId(data.events, eventId);
    if (!event) throw new Error('ไม่พบรอบกิจกรรม');
    const roster = event.points.filter(p => !pointId || p.id === pointId);
    const isMass = id => {
      const m = byId(data.materials,id);
      return m && (!m.unit || ['kg','กก.'].includes(m.unit));
    };
    const eligible = new Map(roster.map(p => [p.id, p.categories]));
    const inScope = x => x.eventId === eventId && eligible.has(x.pointId);
    const inPeriod = x => inScope(x) && (!date || date === x.date);
    const committed = new Map();
    for (const r of data.records) {
      if (r.archived || r.archivedAt || !r.id || !inScope(r) || !r.weights || r.draft || r.failed || r.duplicate ||
          (r.status && !['committed','submitted','success','sent'].includes(r.status))) continue;
      const cells = Object.entries(r.weights);
      if (!cells.length || !cells.every(([k, v]) => eligible.get(r.pointId).includes(k) && validKg(v))) continue;
      const old = committed.get(r.id);
      if (!old || old.version < r.version) committed.set(r.id, r);
    }
    const records = [...committed.values()].filter(inPeriod);
    const categories = data.materials.filter(c => roster.some(p => p.categories.includes(c.id))).map(c => {
      const values = isMass(c.id) ? records.map(r => r.weights[c.id]).filter(validKg) : [];
      return { ...c, kg: sumKg(values), count: values.length };
    });
    const points = roster.map(p => {
      const atPoint = records.filter(r => r.pointId === p.id);
      const kg = sumKg(atPoint.flatMap(r => Object.keys(r.weights).filter(isMass).map(k => r.weights[k])));
      return { ...p, count: atPoint.length, kg, status: kg === null ? 'missing' : kg === 0 ? 'zero' : 'sent' };
    });
    // Only historical, completed staff handoffs count in this independent figure.
    const delivered = new Map();
    for (const c of data.cases) {
      if (!c.archived && !c.archivedAt && c.kind === 'pickup' && c.id && c.status === 'done' && validKg(c.net) && inPeriod(c)) delivered.set(c.id, c);
    }
    const pickups = [...delivered.values()];
    const photos = data.photos.filter(p => !p.archived && !p.archivedAt && p.linked && inPeriod(p));
    const ids = new Set(records.map(r => r.id));
    const audit = data.audit.filter(a => ids.has(a.recordId));
    return {
      points, categories, records, pickups, photos, audit,
      total: sumKg(points.map(p => p.kg).filter(validKg)),
      landfill: byId(categories, 'landfill')?.kg ?? null,
      pickup: sumKg(pickups.map(c => c.net))
    };
  }

  // Enrollment belongs to the verified account and the current device. Local sound and vibration reset on logout.
  let host, role, data, pane, busy = false, reading = false, queued = false;
  let filters, activeJob = '', query = '', configBase = '', creating = false;
  let sound = false, vibrating = false, lastAlert = '', seen = new Set(), speaking = false;
  let recordType = 'records', archived = false, editor = null;
  let waitingForLogin = false, manageFilter = '';
  const roles = {super:'ผู้ดูแลสูงสุด', admin:'แอดมิน', sos:'รับแจ้งเตือน SOS'};
  const canEdit = () => ['super','admin'].includes(data?.role);
  const isSuper = () => data?.role === 'super';
  const dateRange = e => UI.date(e.date) + (e.endDate && e.date !== e.endDate ? ' – ' + UI.date(e.endDate) : '');
  const roleName = key => roles[key] || 'ไม่มีสิทธิ์';
  const el = id => document.getElementById(id);
  const current = () => byId(data.events, data.currentId);
  const esc = x => UI.esc(String(x ?? ''));
  const icon = (k, size = 19) => UI.icon(k, size);
  const field = (name, control) => '<label class="field"><span>' + esc(name) + '</span>' + control + '</label>';
  const option = (id, title, selected) => '<option value="' + esc(id) + '"' +
    (selected === id ? ' selected' : '') + '>' + esc(title) + '</option>';
  const empty = text => '<p class="op-empty">' + esc(text) + '</p>';
  const heading = (n, text) => '<h3 class="op-section"><span class="op-index">' + n + '</span>' + esc(text) + '</h3>';
  const quantity = kg => kg === null ? '—' : UI.kg(kg) + ' กก.';
  const when = time => UI.date(new Date(time + 7 * 3600000).toISOString().slice(0, 10)) + ' · ' + UI.time(time) + ' น.';
  const badge = (text, tone = '') => '<span class="op-status ' + tone + '">' + esc(text) + '</span>';
  const button = (action, title, glyph, style = 'light', extra = '') =>
    '<button type="button" class="btn ' + style + '" data-op="' + action + '" ' + extra +
    '><span>' + (glyph ? icon(glyph) : '') + esc(title) + '</span></button>';
  const tab = (id, name) => '<button type="button" data-op="tab" data-tab="' + id +
    '" id="op-tab-' + id + '" aria-pressed="' + (pane === id) + '"><span>' + name + '</span></button>';

  function notify(message, error = false) {
    const n = el('op-feedback');
    n.textContent = message;
    n.classList.toggle('error', error);
    if (error || message) UI.toast(message);
  }

  function updateNotices() {
    // A problem displaying notifications must not turn a committed write into an error.
    try { window.Notices?.staff(data); }
    catch { console.warn('อัปเดตกระดิ่งไม่ได้'); }
  }

  function parkMascot() {
    const mascot = el('staff-landscape');
    if (!mascot) return;
    mascot.hidden = true;
    if (host.contains(mascot)) document.body.appendChild(mascot);
  }

  function mockAccounts() {
    if (!UI.mock) return [];
    try { return Mock.accounts(); } catch { return []; }
  }

  function accountGate(message = '') {
    revision++;
    waitingForLogin = true;
    quiet();
    sound = vibrating = false;
    lastAlert = '';
    seen.clear();
    data = filters = editor = null;
    activeJob = query = manageFilter = '';
    recordType = 'records';
    archived = creating = false;
    pane = 'queue';
    parkMascot();
    window.Notices?.clearStaff?.();
    if (UI.mock) { try { Mock.signOut(); } catch {} }
    const accounts = mockAccounts();
    const preferred = accounts.find(a => a.role === (role === 'team' ? 'sos' : 'super'))?.email;
    const options = accounts.map(a => option(a.email, a.email, preferred)).join('');
    host.innerHTML = `
      <section class="op-login op-stack" id="op-pane" aria-labelledby="op-sign-title">
        <div class="op-tight">
          <span class="op-login-mark">${icon('user', 30)}</span>
          <h1 id="op-sign-title">${role === 'admin' ? 'ผู้ดูแลกิจกรรม' : 'ทีมเก็บขยะ'}</h1>
          <p class="op-caption">${UI.mock ? 'จำลองการเข้าใช้ด้วย Google' : 'ใช้บัญชี Google ที่ได้รับสิทธิ์'}</p>
        </div>
        ${UI.mock && options ? field('บัญชีจำลอง', '<select id="op-account-select">' + options + '</select>') : ''}
        ${UI.mock && !options ? '<p class="error">ไม่มีบัญชีที่ใช้ได้</p>' : ''}
        ${button('sign-in',UI.mock ? 'เข้าสู่ระบบจำลอง' : 'ตรวจสิทธิ์อีกครั้ง','arrow','', 'id="op-sign-in"')}
        <span class="error" role="alert" id="op-login-error">${esc(message)}</span>
      </section>`;
    if (UI.mock && !options) el('op-sign-in').disabled = true;
  }

  function beginSession() {
    waitingForLogin = false;
    host.innerHTML = '<p class="op-caption" id="op-connection" role="status">กำลังตรวจสิทธิ์…</p>';
    refresh();
  }

  function shell() {
    parkMascot();
    host.innerHTML = `
      <div class="op-event op-stack">
        <div class="op-spread">
          <h1 class="op-title">${canEdit() && role === 'admin' ? 'จัดการกิจกรรม' : 'ทีมเก็บขยะ'}</h1>
          ${button('refresh', 'รีเฟรช', 'refresh', 'light', 'id="op-refresh"')}
        </div>
        <div id="op-event"></div>
        <div class="op-account-bar">
          <span class="op-caption">${esc(data.actor)} · ${roleName(data.role)}</span>
          ${UI.mock ? button('sign-out','สลับบัญชี', 'user','light','id="op-sign-out"') : ''}
        </div>
        ${canEdit() ? `<nav class="op-tabs" aria-label="งานเจ้าหน้าที่">
          ${tab('queue', 'คิวงาน')}${tab('summary', 'สรุปผล')}${tab('records', 'ข้อมูล')}${tab('admin', 'ตั้งค่ารอบ')}
          ${isSuper() ? tab('accounts', 'บัญชี') : ''}
        </nav>` : ''}
        <p id="op-connection" role="status" class="op-caption"></p>
        <p id="op-feedback" role="status" class="op-note"></p>
        <div id="op-alert" class="op-note op-urgent" role="status" aria-live="polite"></div>
      </div>
      <section id="op-pane" class="op-stack" aria-label="รายละเอียดงาน"></section>
      <dialog id="op-dialog" aria-labelledby="op-dialog-title"></dialog>`;
    const mascot = el('staff-landscape');
    if (mascot) {
      mascot.classList.add('op-mascot');
      host.querySelector('.op-title').after(mascot);
      mascot.hidden = false;
    }
    el('op-dialog').oncancel = e => {
      if (busy) e.preventDefault();
      else editor = null;
    };
  }

  function showEvent() {
    const e = current();
    el('op-event').innerHTML = `
      <div class="op-spread"><strong>${esc(e.name)}</strong>
        ${badge(e.open ? 'เปิดรอบ' : 'ปิดรอบ', e.open ? 'op-on' : '')}
      </div>
      <p class="op-caption">${dateRange(e)} · ${e.points.length} จุด</p>`;
  }

  // Foreground alerts are device-opted, independent from OS push. Mock never accesses OS audio or vibration.
  function speechMessage(text) {
    const spot = el('op-speech');
    if (spot) spot.textContent = text;
  }

  function quiet() {
    if (!UI.mock && speaking) window.speechSynthesis?.cancel();
    if (!UI.mock && vibrating && navigator.vibrate) {
      try { navigator.vibrate(0); } catch {}
    }
    speaking = false;
    speechMessage('');
  }

  function deliver(text,id) {
    if (document.hidden || !data?.enrolled || !current().open || (!sound && !vibrating)) return;
    if (UI.mock) {
      const modes = [sound && 'เสียง', vibrating && 'สั่น'].filter(Boolean).join('และ');
      speechMessage('จำลอง' + modes + ' · ' + text);
      document.dispatchEvent(new CustomEvent('mu:alert-preview',{detail:{id,text,sound,vibrate:vibrating}}));
      return;
    }
    if (vibrating && navigator.vibrate) {
      try { navigator.vibrate([160,120,160]); } catch { speechMessage('สั่นไม่ได้บนอุปกรณ์นี้'); }
    }
    if (!sound) return;
    const s = window.speechSynthesis;
    if (!s || !window.SpeechSynthesisUtterance) return speechMessage('อุปกรณ์นี้ไม่รองรับเสียงอ่าน');
    const voices = s.getVoices();
    const voice = voices.find(v => /^th([-_]|$)/i.test(v.lang));
    if (voices.length && !voice) return speechMessage('ไม่พบเสียงภาษาไทย');
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'th-TH';
    if (voice) utterance.voice = voice;
    utterance.onerror = ev => {
      if (sound && ev.error !== 'canceled') speechMessage('เล่นเสียงไม่ได้');
    };
    speaking = true;
    s.speak(utterance);
  }

  function updateAlerts() {
    const live = data.enrolled && current().open;
    const alert = el('op-alert');
    if (!live) {
      if (sound || vibrating || lastAlert) quiet();
      sound = vibrating = false;
      seen.clear();
      lastAlert = alert.textContent = '';
      return;
    }
    if (document.hidden) return;
    const waiting = data.cases.filter(c => c.eventId === data.currentId && c.kind === 'sos' && c.status === 'sent');
    if (lastAlert && !waiting.some(c => c.id === lastAlert)) {
      quiet();
      lastAlert = alert.textContent = '';
    }
    for (const c of waiting) {
      const key = c.id + '/' + (c.remindedAt || 0);
      if (seen.has(key)) continue;
      seen.add(key);
      lastAlert = c.id;
      const text = pointOf(current(), c.pointId).name + ' ' + c.reason;
      alert.textContent = (c.remindedAt ? 'เตือนซ้ำ · ' : '') + text;
      deliver(text,c.id);
    }
  }

  function showAudio() {
    const on = data.enrolled;
    const locked = current().open ? '' : 'disabled';
    const canSpeak = UI.mock || (window.speechSynthesis && window.SpeechSynthesisUtterance);
    const canBuzz = UI.mock || !!navigator.vibrate;
    el('op-audio').innerHTML = `
      <div class="op-tools">
        ${button('enroll', on ? 'เลิกรับแจ้งเตือน' : 'รับแจ้งเตือน', 'bell', on ? 'lime' : 'light', 'aria-pressed="' + !!on + '"')}
        ${on && canSpeak ? button('sound', sound ? 'ปิดเสียง' : 'เปิดเสียง', sound ? 'mute' : 'sound', 'light', locked + ' aria-pressed="' + sound + '"') : ''}
        ${on && canBuzz ? button('vibrate', vibrating ? 'ปิดสั่น' : 'เปิดสั่น', '', 'light', locked + ' aria-pressed="' + vibrating + '"') : ''}
        ${on && (sound || vibrating) ? button('test', 'ทดสอบ', 'bell') + button('silence', 'หยุดเตือน', 'mute') : ''}
      </div>
      <p class="op-caption">${UI.mock ? 'จำลองเฉพาะตอนเปิดแอป' : 'รับแจ้งเตือนเมื่อเปิดแอป'} · เครื่องนี้</p>
      <p id="op-speech" class="op-caption" role="status"></p>`;
  }

  function queue() {
    el('op-pane').innerHTML = `
      <h2 class="sr-only">คิวงาน</h2>
      <div id="op-stats" class="op-stats"></div>
      <div id="op-audio" class="op-stack"></div>
      <form id="op-search" class="op-search">
        <input id="job-search" type="search" value="${esc(query)}" autocomplete="off"
          aria-label="รหัสงาน" placeholder="ค้นหารหัสงาน" spellcheck="false">
        <button class="btn" type="submit"><span>${icon('search')}ค้นหา</span></button>
      </form>
      <div id="op-weigh"></div>
      <div id="op-list" class="op-stack"></div>`;
    showAudio();
    showJobs();
    if (activeJob) weighForm();
  }

  function job(c) {
    const e = byId(data.events, c.eventId);
    const p = pointOf(e, c.pointId);
    const urgent = c.remindedAt && c.status === 'sent';
    const pickup = c.kind === 'pickup';
    const id = 'data-id="' + esc(c.id) + '"';
    let action = '';
    if (c.reassignable) action = button('claim','รับงานต่อ','check','lime',id);
    else if (c.status === 'sent') action = button('claim', pickup ? 'รับเรื่อง' : 'รับทราบ', 'check', 'lime', id);
    else if (c.claimedBy === data.actor && c.status === 'claimed') action = button('going', 'กำลังไป', 'truck', '', id);
    else if (c.claimedBy === data.actor && c.status === 'going') {
      action = pickup ? button('weigh', 'ชั่งน้ำหนัก', 'scale', '', id) : button('done', 'จัดการแล้ว', 'checkCircle', '', id);
    }
    return `<article class="op-job ${urgent ? 'op-urgent-job' : ''}">
      <div class="op-spread">
        <div class="op-tools">${badge(p.id, 'op-id')}${badge(names[c.status], c.status === 'sent' ? 'op-on' : '')}
          ${urgent ? badge(e.open ? 'เตือนซ้ำแล้ว' : 'ยังไม่มีผู้รับเรื่อง', 'op-urgent') : ''}
        </div>
        <span class="op-caption">${when(c.createdAt)}</span>
      </div>
      <div class="op-spread">
        <div class="op-tight">
          <h3>${esc(p.name)} ${esc(c.reason)}</h3>
          ${e.id === data.currentId ? '' : '<p class="op-caption">รอบก่อน · ' + esc(e.name) + ' · ' + UI.date(e.date) + '</p>'}
          ${c.claimedBy ? '<p class="op-caption">ผู้รับเรื่อง ' + esc(c.claimedBy) + '</p>' : ''}
          ${!pickup && c.claimedAt ? '<p class="op-caption">รับทราบเมื่อ ' + when(c.claimedAt) + '</p>' : ''}
        </div>
        ${action}
      </div>
      <p class="op-code">${esc(c.id)}</p>
      ${pickup && c.status === 'done' ? `<p class="op-compact">${UI.date(c.date)} · ${esc(c.station)} · รวมภาชนะ ${quantity(c.gross)} · ภาชนะ ${quantity(c.tare)} · <b>สุทธิ ${quantity(c.net)}</b></p>` : ''}
    </article>`;
  }

  function counter(n, name) {
    return '<div class="op-tight"><b class="op-counter">' + n + '</b><span class="op-caption">' + name + '</span></div>';
  }

  function showJobs() {
    const all = data.cases.filter(c => canEdit() || c.kind === 'sos');
    const done = all.filter(c => c.status === 'done').sort((a,b) => b.createdAt - a.createdAt);
    const pending = all.filter(c => c.status !== 'done').sort((a,b) => {
      const priority = c => c.status === 'sent' ? c.remindedAt ? 0 : 1 : 2;
      return priority(a) - priority(b) || a.createdAt - b.createdAt;
    });
    const unclaimed = pending.filter(c => c.status === 'sent').length;
    el('op-stats').innerHTML = counter(unclaimed, 'รอรับเรื่อง') + counter(pending.length - unclaimed, 'กำลังจัดการ') +
      counter(done.length, 'เสร็จแล้ว');
    const list = el('op-list');
    const expanded = list.querySelector('details')?.open;
    if (query) {
      const match = byId(all, query);
      list.innerHTML = `<div class="op-spread"><h3>ผลการค้นหา</h3>${button('clear', 'ดูทั้งหมด', 'back')}</div>
        <div class="op-rows">${match ? job(match) : empty('ไม่พบรหัสนี้')}</div>`;
    } else {
      list.innerHTML = `<h3>งานค้าง · ทุกรอบ</h3>
        <div class="op-rows">${pending.map(job).join('') || empty('ไม่มีงานค้าง')}</div>
        ${done.length ? `<details ${expanded ? 'open' : ''}><summary>จัดการแล้ว ${done.length} งาน</summary>${done.map(job).join('')}</details>` : ''}`;
    }
  }

  function weighForm() {
    const target = el('op-weigh');
    if (!activeJob) { target.innerHTML = ''; return; }
    const c = byId(data.cases, activeJob);
    if (!c || c.kind !== 'pickup' || c.status !== 'going' || c.claimedBy !== data.actor) {
      activeJob = '';
      target.innerHTML = '';
      notify('สถานะงานเปลี่ยนแล้ว', true);
      return;
    }
    const p = pointOf(byId(data.events, c.eventId), c.pointId);
    const mass = id => '<input id="' + id + '" inputmode="decimal" placeholder="กก." autocomplete="off" required>';
    target.innerHTML = `<form id="op-handoff" class="op-stack">
      <h3>ชั่งขยะทั่วไป · ${esc(p.name)}</h3>
      <p class="op-code">${esc(c.id)}</p>
      <div class="op-pair">${field('รวมภาชนะ (กก.)', mass('gross'))}${field('ภาชนะ (กก.)', mass('tare'))}</div>
      <div class="op-net"><b>น้ำหนักสุทธิ</b><output id="op-net" for="gross tare">—</output></div>
      <div class="op-fields">
        ${field('สถานีขยะปลายทาง', '<input id="station" maxlength="120" required>')}
        ${field('วันที่ส่งมอบ', '<input id="weigh-date" type="date" required value="' + UI.today() + '">')}
      </div>
      <p id="op-weigh-err" class="error" role="alert"></p>
      <div class="op-tools">
        <button class="btn" type="submit"><span>${icon('check')}บันทึกส่งมอบ</span></button>
        ${button('cancel-weigh', 'ยกเลิก', 'close')}
      </div>
    </form>`;
    el('gross').focus();
  }

  function netKg() {
    const grams = id => {
      const s = el(id).value.trim().replace(',', '.');
      return /^(?:\d{1,6}(?:\.\d{1,3})?|\.\d{1,3})$/.test(s) ? Math.round(Number(s) * 1000) : NaN;
    };
    const gross = grams('gross'), tare = grams('tare');
    return gross > tare ? (gross - tare) / 1000 : null;
  }

  function report() {
    const e = current();
    if (!filters || !byId(data.events, filters.eventId)) filters = { eventId: e.id, date: e.date, pointId: '' };
    const selected = byId(data.events, filters.eventId);
    const options = [...data.events].reverse().map(ev => option(ev.id, ev.name + ' · ' + dateRange(ev), filters.eventId));
    const optionsPoint = [option('', 'ทุกจุด', filters.pointId), ...selected.points.map(
      p => option(p.id, p.name, filters.pointId))];
    el('op-pane').innerHTML = `
      <h2 class="sr-only">สรุปผล</h2>
      <div class="op-fields">
        ${field('กิจกรรม', '<select id="op-event-select">' + options.join('') + '</select>')}
        ${field('วันที่', '<input type="date" id="op-date" value="' + esc(filters.date) + '">')}
        ${field('บริเวณที่ตั้งจุด', '<select id="op-point-select">' + optionsPoint.join('') + '</select>')}
      </div>
      <div class="op-spread">
        <p class="op-caption" id="op-period"></p>
        ${button('all-dates', 'ดูทุกวัน', 'calendar')}
      </div>
      <div id="op-results" class="op-stack"></div>`;
    reportResults();
  }

  function reportResults() {
    const { eventId, date, pointId } = filters;
    const e = byId(data.events, eventId);
    const result = summary(data, eventId, date, pointId);
    const { points, categories, records, pickups, photos, audit } = result;
    const pointName = x => esc(pointOf(e, x.pointId)?.name || x.pointId);
    const name = id => esc(byId(data.materials, id)?.name || id);
    const row = (label, kg, extra = '') => `<div class="op-row op-line ${extra}"><span>${label}</span>
      <span class="op-mass">${kg === null ? 'ยังไม่ส่ง' : quantity(kg)}</span></div>`;
    const point = p => `<div class="op-row op-line">
      <div class="op-tight"><strong>${esc(p.name)}</strong><span class="op-caption">${esc(p.id)} · ${esc(p.unit)}</span></div>
      <div class="op-right">${badge(reportNames[p.status], p.status === 'missing' ? '' : 'op-on')}
      ${p.status === 'sent' ? '<p class="op-mass">' + quantity(p.kg) + '</p>' : ''}</div></div>`;
    const detail = (key, title, items, mapper) => {
      const open = el(key)?.open ? 'open' : '';
      return `<details id="${key}" ${open}><summary>${title} (${items.length})</summary>
        ${[...items].reverse().map(i => '<div class="op-line op-tight">' + mapper(i) + '</div>').join('') ||
          empty('ไม่มีรายการในช่วงที่เลือก')}</details>`;
    };
    const batch = r => `<strong>${pointName(r)} · ${UI.date(r.date)}</strong>
      <p class="op-caption">ผู้บันทึก ${esc(r.recorder)} · รับเมื่อ ${when(r.createdAt)} · รุ่น ${r.version}</p>
      <p>${Object.entries(r.weights).map(([key, kg]) => name(key) + ' ' + quantity(kg)).join(' · ')}</p>
      <p class="op-code">${esc(r.id)}</p>`;
    const delivery = c => `<strong>${pointName(c)} · ${UI.date(c.date)} · ${esc(c.station)}</strong>
      <p>รวมภาชนะ ${quantity(c.gross)} · ภาชนะ ${quantity(c.tare)} · สุทธิ ${quantity(c.net)}</p>
      <p class="op-code">${esc(c.id)}</p>`;
    const evidence = p => `<strong>${pointName(p)} · ${UI.date(p.date)} · ${esc(p.recorder)}</strong>
      <p class="op-caption">${UI.mock ? 'ข้อมูลจำลอง · ไม่เก็บรูป' : 'เชื่อมแล้ว'} · ${when(p.createdAt)}</p>
      <p class="op-code">${esc(p.id)}</p>${window.MU_SORTING_LIVE?button('get-photo','ดาวน์โหลดรูป','download','light','data-id="'+esc(p.id)+'"'):''}`;
    const changes = a => `<strong>${pointName(a)} · ${when(a.changedAt)} · รุ่น ${a.version}</strong>
      <p>${(a.changes || []).map(c => name(c.categoryId) + ' ' + quantity(c.before) + ' → ' + quantity(c.after)).join(' · ')}</p>
      <p class="op-caption">ผู้แก้ไข ${esc(a.actor)} · ชื่อที่กรอก ${esc(a.recorder)} (ไม่ยืนยันตัวตน)</p>
      <p class="op-code">${esc(a.recordId)}</p>`;
    const missing = points.filter(p => p.status === 'missing').length;
    el('op-period').textContent = (date ? UI.date(date) : 'ทุกวันในรอบ') + ' · ส่งแล้ว ' +
      (points.length - missing) + ' จาก ' + points.length + ' จุด';
    el('op-results').innerHTML = `
      <div class="op-totals">
        <div class="op-tight"><b>น้ำหนักที่จุดคัดแยก</b><strong class="op-counter">${quantity(result.total)}</strong></div>
        <div class="op-tight"><b>แยกไว้ไปฝังกลบ</b><strong>${quantity(result.landfill)}</strong></div>
        <div class="op-tight"><b>ทีมชั่งส่งมอบสุทธิ</b><strong>${quantity(result.pickup)}</strong></div>
      </div>
      <div class="op-summary">
        <section class="op-stack">${heading('01', 'สถานะรายจุด')}
          <div class="op-rows">${points.map(point).join('')}</div>
        </section>
        <section class="op-stack">${heading('02', 'น้ำหนักแยกประเภท')}
          <div class="op-rows">${categories.map(c => row(esc(c.name), c.kg, c.id === 'landfill' ? 'op-landfill' : '')).join('')}</div>
        </section>
      </div>
      <section class="op-stack">
        ${heading('03', 'ตรวจสอบรายการ')}
        <div>
          ${detail('op-records', 'บันทึกน้ำหนัก', records, batch)}
          ${detail('op-pickups', 'ส่งมอบแล้ว', pickups, delivery)}
          ${detail('op-photos', 'หลักฐาน AT', photos, evidence)}
          ${detail('op-audit', 'ประวัติการแก้ไข', audit, changes)}
        </div>
      </section>`;
  }

  // Public organizational names only. Not an employee or access-control directory.
  // https://openhouse.mahidol.ac.th/faculties/
  // https://graduate.mahidol.ac.th/schedule/classschedule.aspx
  // https://muhr.mahidol.ac.th/statistics/op_group.php
  const mahidolUnits = `คณะกายภาพบำบัด|PT
คณะทันตแพทยศาสตร์|DT
คณะเทคนิคการแพทย์|MT
คณะเทคโนโลยีสารสนเทศและการสื่อสาร|ICT
คณะพยาบาลศาสตร์|NS
คณะแพทยศาสตร์โรงพยาบาลรามาธิบดี|รามา|รามาธิบดี|RA|RM
คณะแพทยศาสตร์ศิริราชพยาบาล|ศิริราช|SI
คณะเภสัชศาสตร์|PY
คณะวิทยาศาสตร์|SC
คณะวิศวกรรมศาสตร์|EG
คณะเวชศาสตร์เขตร้อน|TM
คณะศิลปศาสตร์|LA
คณะสังคมศาสตร์และมนุษยศาสตร์|SH
คณะสัตวแพทยศาสตร์|VS
คณะสาธารณสุขศาสตร์|PH
คณะสิ่งแวดล้อมและทรัพยากรศาสตร์|EN
บัณฑิตวิทยาลัย|GR
วิทยาลัยการจัดการ|CMMU
วิทยาลัยดุริยางคศิลป์|MS
วิทยาลัยนานาชาติ|MUIC|IC
วิทยาลัยวิทยาศาสตร์และเทคโนโลยีการกีฬา|SS
วิทยาลัยศาสนศึกษา|CRS
สถาบันชีววิทยาศาสตร์โมเลกุล|MB
สถาบันโภชนาการ|IN
สถาบันนวัตกรรมการเรียนรู้|IL
สถาบันพัฒนาสุขภาพอาเซียน|AIHD
สถาบันวิจัยประชากรและสังคม|IPSR|PR
สถาบันวิจัยภาษาและวัฒนธรรมเอเชีย|RILCA|LC
สถาบันสิทธิมนุษยชนและสันติศึกษา|IHRP
สถาบันแห่งชาติเพื่อการพัฒนาเด็กและครอบครัว|NICFD|CF
สถาบันวิทยาศาสตร์การวิเคราะห์และตรวจสารในการกีฬา|ASDT
หอสมุดและคลังความรู้มหาวิทยาลัยมหิดล|LI|Library
ศูนย์สัตว์ทดลองแห่งชาติ|NLAC
มหาวิทยาลัยมหิดล วิทยาเขตกาญจนบุรี|KA
โครงการจัดตั้งวิทยาเขตนครสวรรค์|NW
โครงการจัดตั้งวิทยาเขตอำนาจเจริญ|AM
สำนักงานอธิการบดี|OP
กองกฎหมาย
กองกายภาพและสิ่งแวดล้อม|กองกายภาพ|OPPE
กองกิจการนักศึกษา
กองคลัง
กองทรัพยากรบุคคล|HR
กองบริหารการศึกษา
กองบริหารงานทั่วไป
กองบริหารงานวิจัย
กองพัฒนาคุณภาพ
กองวิเทศสัมพันธ์
กองเทคโนโลยีสารสนเทศ
กองแผนงาน
ศูนย์จิตตปัญญาศึกษา
ศูนย์ตรวจสอบภายใน
ศูนย์ธรรมาภิบาลข้อมูลและยุทธศาสตร์ข้อมูล
ศูนย์บริหารความปลอดภัย อาชีวอนามัย และสภาพแวดล้อมในการทำงาน|โคเชม|COSHEM
ศูนย์บริหารจัดการความเสี่ยง
ศูนย์บริหารสินทรัพย์
ศูนย์ส่งเสริมการเรียนรู้แบบบูรณาการชีวิต
ศูนย์ส่งเสริมจริยธรรมการวิจัย
ศูนย์อำนวยการด้านข้อมูลส่วนบุคคล มหาวิทยาลัยมหิดล`.split('\n').map(row => row.split('|'));
  const normalizeUnit = s => s.normalize('NFKC').toLowerCase().replace(/[\s.\-]/g, '');
  const unitIndex = mahidolUnits.map(([name, ...aliases]) =>
    ({ name, terms: [name, ...aliases].map(normalizeUnit) }));
  let pointSequence = 0, pointPrefix = 'P', pointWidth = 2;
  function highestPoint(points) {
    return points.reduce((max, p) => {
      const seq = (pointPrefix ? /^P(\d{1,13})$/i : /^(\d{1,13})$/).exec(p.id || '');
      return seq ? Math.max(max, Number(seq[1])) : max;
    }, 0);
  }

  function unitSuggestions(input) {
    const list = el(input.getAttribute('aria-controls'));
    const query = normalizeUnit(input.value);
    const choices = query ? unitIndex.map(({name,terms}) => {
      const score = terms.includes(query) ? 0 : terms.some(t => t.startsWith(query)) ? 1 :
        terms.some(t => t.includes(query)) ? 2 : 3;
      return {name, score};
    }).filter(row => row.score < 3).sort((a,b) => a.score - b.score ||
      a.name.localeCompare(b.name, 'th')).slice(0,6) : [];
    list.innerHTML = choices.map(({name},i) => `<li role="option" aria-selected="false" id="${list.id}-${i}">${esc(name)}</li>`).join('');
    list.hidden = !choices.length;
    input.setAttribute('aria-expanded', String(choices.length > 0));
    input.removeAttribute('aria-activedescendant');
  }

  function closeUnit(input) {
    el(input.getAttribute('aria-controls')).hidden = true;
    input.setAttribute('aria-expanded','false');
    input.removeAttribute('aria-activedescendant');
  }

  function selectUnit(input, option) {
    input.value = option.textContent;
    el('op-config').dataset.dirty = '1';
    closeUnit(input);
  }

  function unitKeys(event) {
    const input = event.target;
    if (!input.matches('[name="point-unit"][role="combobox"]') || event.isComposing) return;
    const list = el(input.getAttribute('aria-controls'));
    if (event.key === 'Escape' && !list.hidden) {
      event.preventDefault();
      closeUnit(input);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (list.hidden) unitSuggestions(input);
      if (list.hidden) return;
      event.preventDefault();
      const options = [...list.children];
      const cur = options.findIndex(x => x.id === input.getAttribute('aria-activedescendant'));
      const next = cur < 0 ? (event.key === 'ArrowDown' ? 0 : options.length - 1)
        : (cur + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length;
      options.forEach((option,i) => option.setAttribute('aria-selected', String(i === next)));
      input.setAttribute('aria-activedescendant', options[next].id);
      options[next].scrollIntoView({block:'nearest'});
    } else if (event.key === 'Enter' && !list.hidden) {
      const option = el(input.getAttribute('aria-activedescendant'));
      if (option) {
        event.preventDefault();
        selectUnit(input,option);
      }
    }
  }

  function pointEditor(p, locked = false, expanded = false) {
    const listId = 'op-unit-' + p.id;
    const input = (title, key, max, extra='') => field(title,
      `<input name="point-${key}" value="${esc(p[key])}" maxlength="${max}" required
        ${locked || key === 'id' ? 'readonly' : ''} ${extra}>`);
    const unit = locked ? input('หน่วยงาน', 'unit', 80) : `
      <div class="op-unit-field">
        ${input('หน่วยงาน', 'unit', 80, `placeholder="พิมพ์ชื่อหรือชื่อย่อ" autocomplete="off" role="combobox"
          aria-autocomplete="list" aria-controls="${esc(listId)}" aria-expanded="false"`)}
        <ul id="${esc(listId)}" class="op-unit-list" aria-label="หน่วยงานมหิดลที่แนะนำ" role="listbox" hidden></ul>
      </div>`;
    const choices = data.materials.map(c => `
      <label class="op-category">
        <input type="checkbox" value="${esc(c.id)}" name="category"
          ${p.categories.includes(c.id) ? 'checked' : ''} ${locked ? 'disabled' : ''}>
        <span>${esc(c.name)}</span>
      </label>`).join('');
    return `<details class="op-editor" ${expanded ? 'open' : ''}>
      <summary>
        <span class="op-point-id">${esc(p.id || 'ใหม่')}</span>
        <strong class="op-point-name">${esc(p.name || 'จุดใหม่')}</strong>
        <span class="op-caption op-count">${p.categories.length} ประเภท</span>
        ${icon('down')}
      </summary>
      <fieldset class="op-point">
        <legend class="sr-only">${esc(p.name || 'จุดใหม่')}</legend>
        <div class="op-fields">${input('รหัสจุด (อัตโนมัติ)', 'id', 16)}${input('บริเวณที่ตั้งจุด', 'name', 120)}${unit}</div>
        <div class="op-ballot">${choices}</div>
        ${locked ? badge('มีข้อมูลแล้ว') : button('remove-point', 'เอาจุดออก', 'trash')}
      </fieldset>
    </details>`;
  }

  function syncPoint(editor) {
    const id = editor.querySelector('[name="point-id"]').value.trim().toUpperCase();
    const name = editor.querySelector('[name="point-name"]').value.trim();
    const count = editor.querySelectorAll('[name="category"]:checked').length;
    editor.querySelector('.op-point-id').textContent = id || 'ใหม่';
    editor.querySelector('.op-point-name').textContent = name || 'จุดใหม่';
    editor.querySelector('.op-count').textContent = count + ' ประเภท';
  }

  function roundSwitch(event) {
    return `<button type="button" class="op-round-switch" role="switch" data-op="toggle"
      aria-label="รับข้อมูลรอบนี้" aria-checked="${event.open}">
      <span class="op-switch-track" aria-hidden="true"><span></span></span>
      <span class="op-switch-status" aria-hidden="true">${event.open ? 'เปิดรอบ' : 'ปิดรอบ'}</span>
    </button>`;
  }

  function admin(newRound = false) {
    creating = newRound;
    const e = current();
    configBase = JSON.stringify(e);
    const numericCodes = e.points.map(p => p.id).filter(id => /^\d{1,13}$/.test(id));
    pointPrefix = numericCodes.length && !e.points.some(p => /^P\d+$/i.test(p.id)) ? '' : 'P';
    pointWidth = pointPrefix ? 2 :
      numericCodes.reduce((n,id) => id.startsWith('0') ? Math.max(n,id.length) : n,1);
    pointSequence = highestPoint(e.points);
    const used = new Set();
    if (!newRound) {
      for (const row of [...data.cases, ...data.records, ...data.photos,...Object.values(data.archived || {}).flat()]) if (row.eventId === e.id) used.add(row.pointId);
    }
    const locked = used.size ? 'readonly' : '';
    const startNew = !newRound && !e.open ? button('new', 'สร้างรอบใหม่', 'plus', 'lime') : '';
    el('op-pane').innerHTML = `
      <form id="op-config" class="op-stack" data-event="${esc(newRound ? UI.uuid() : e.id)}">
        <div class="op-spread op-round-head">
          <h2>${newRound ? 'สร้างรอบใหม่' : 'ตั้งค่ารอบ'}</h2>
          <div class="op-tools">${newRound ? '' : roundSwitch(e)}${startNew}</div>
        </div>
        <div class="op-round-sections">
          <section class="op-round-section op-stack" aria-label="ข้อมูลกิจกรรม">
            ${heading('01', 'กิจกรรม')}
            ${field('ชื่อกิจกรรม', `<input id="event-name" value="${newRound ? '' : esc(e.name)}" maxlength="120" required ${locked}>`)}
            <div class="op-fields op-round-dates">
              ${field('วันเริ่มงาน', `<input type="date" id="event-date" value="${newRound ? UI.today() : esc(e.date)}" required ${locked}>`)}
              ${field('วันสุดท้าย', `<input type="date" id="event-end" value="${newRound ? UI.today() : esc(e.endDate || e.date)}" required ${locked}>`)}
            </div>
            ${field('เตือนซ้ำหลัง (นาที)', `<input id="op-minutes" value="${e.reminderMinutes}" type="number" min="1" max="1440" step="1" required>`)}
            <label class="op-category">
              <input id="op-zero" type="checkbox" ${!newRound && e.allowZero ? 'checked' : ''} ${locked ? 'disabled' : ''}>
              <span>อนุญาตให้ส่ง 0 กก.</span>
            </label>
          </section>
          <section class="op-round-section op-stack" aria-label="จุดและประเภทขยะ">
            <div class="op-spread">${heading('02', 'จุดและประเภทขยะ')}${button('add-point', 'เพิ่มจุด', 'plus')}</div>
            <div id="op-points" class="op-rows">${e.points.map((p,i) => pointEditor(p, used.has(p.id), i === 0)).join('')}</div>
          </section>
          <section class="op-round-section op-stack" aria-label="ลิงก์สำหรับผู้บันทึก">
            ${heading('03','ลิงก์สำหรับผู้บันทึก')}
            ${newRound ? '<p class="op-caption">สร้างรอบก่อน แล้วลิงก์สำหรับส่งให้ผู้บันทึกจะขึ้นตรงนี้</p>' : pointLinks(e)}
          </section>
          <section class="op-round-section op-round-actions op-stack" aria-label="ตรวจทานและบันทึก">
            ${heading('04','ตรวจทานและบันทึก')}
            <p id="op-config-error" class="error" role="alert"></p>
            <div class="op-tools">
              <button class="btn" type="submit"><span>${icon('check')}${newRound ? 'สร้างรอบ' : 'บันทึกการตั้งค่า'}</span></button>
              ${newRound ? button('reset-config', 'ยกเลิก', 'close') : button('reset-config', 'คืนค่าที่บันทึก', 'refresh')}
            </div>
          </section>
        </div>
      </form>`;

  }

  function configPayload(toggle) {
    if (configBase !== JSON.stringify(current())) throw new Error('รอบเปลี่ยนแล้ว กดคืนค่าที่บันทึกก่อนแก้ใหม่');
    const points = [...host.querySelectorAll('.op-point')].map(node => {
      const value = key => node.querySelector('[name="point-' + key + '"]').value.trim();
      const categories = [...node.querySelectorAll('[name="category"]:checked')].map(input => input.value);
      return { id: value('id').toUpperCase(), name: value('name'), unit: value('unit'), categories };
    });
    return { id: el('op-config').dataset.event, name: el('event-name').value.trim(), date: el('event-date').value, endDate: el('event-end').value,
      open: !creating && (toggle ? !current().open : current().open), reminderMinutes: Number(el('op-minutes').value),
      allowZero: el('op-zero').checked, points };
  }

  function pointLinks(event) {
    if ((!UI.mock && !window.MU_ENTRY_URL) || creating) return '';
    const shared = new URL(window.MU_ENTRY_URL || (typeof PreviewSession !== 'undefined' ? '#mu-student' : 'index.html'), location.href);
    shared.search = '';
    const links = event.points.map(p => {
      const url = new URL(shared.href);
      url.searchParams.set('event', event.id);
      url.searchParams.set('point', p.id);
      return `<a class="op-link" target="_blank" rel="noopener" href="${esc(url.href)}">
        <span>${esc(p.id)} · ${esc(p.name)}</span> ${icon('arrowUpRight')}</a>`;
    });
    return `<p class="op-caption">ส่งลิงก์รวมให้ผู้บันทึกเลือกจุดเอง หรือใช้ลิงก์รายจุดสำหรับติดที่จุดคัดแยก</p>
      <a class="op-link" target="_blank" rel="noopener" href="${esc(shared.href)}">ทุกจุด · เลือกเอง ${icon('arrowUpRight')}</a>
      <details><summary>ลิงก์รายจุด (${event.points.length})</summary>${links.join('')}</details>`;
  }

  // All edits use the same adapter as the form. The authority is the server response,
  // never a route, a displayed email or a client-side role switch.
  function modal(title,html) {
    const dialog = el('op-dialog');
    dialog.innerHTML = `<div class="op-spread"><h2 id="op-dialog-title">${esc(title)}</h2>
      ${button('dismiss','ปิด','close','light')}</div>${html}
      <p class="error" id="op-action-error" role="alert"></p>`;
    if (!dialog.open) dialog.showModal();
  }

  function dismiss() {
    el('op-dialog')?.close();
    editor = null;
  }

  function confirmAction(title,details,action,payload,message) {
    editor = {action,payload,message};
    modal(title,`<p class="op-confirm">${esc(details)}</p>
      <div class="op-tools">${button('accept','ยืนยัน','check','')}${button('dismiss','ยกเลิก')}</div>`);
  }

  function listAdmins() {
    if (!isSuper()) return;
    const rightOptions = selected => ['admin','sos'].map(r=>option(r,roleName(r),selected)).join('');
    const members = data.admins.map(a=>{
      const editable = a.role !== 'super';
      const email = 'data-email="' + esc(a.email) + '"';
      const status = a.active ? 'ใช้งานได้' : 'ถอนสิทธิ์แล้ว';
      const enrollment = a.enrolled || a.count ? 'รับ SOS ' + (a.count || 1) + ' เครื่อง' : 'ยังไม่รับ SOS';
      return `<article class="op-line op-member">
        <div class="op-tight"><strong>${esc(a.email)}</strong>
        <div class="op-tools">${badge(roleName(a.role),'op-on')}${badge(status)}</div>
        <p class="op-caption">${enrollment}</p></div>
        ${editable ? `<div class="op-tools">
          ${a.active ? button('change-role','เปลี่ยนบทบาท','edit','light',email) : ''}
          ${button(a.active ? 'revoke' : 'reinstate',a.active ? 'ถอนสิทธิ์' : 'คืนสิทธิ์',a.active ? '' : 'refresh','light',email)}
        </div>` : ''}
      </article>`;
    }).join('');
    el('op-pane').innerHTML = `
      <section class="op-panel op-stack">
        <h2>จัดการแอดมิน</h2>
        <form id="op-member" class="op-member-form">
          ${field('อีเมล Google','<input id="op-email" type="email" maxlength="254" autocapitalize="none" autocomplete="off" required>')}
          ${field('บทบาท','<select id="op-right">' + rightOptions('sos') + '</select>')}
          <button type="submit" class="btn"><span>${icon('plus')}เพิ่มบัญชี</span></button>
        </form>
        <p class="op-caption">ไม่มีการส่งอีเมล ผู้รับต้องเปิดแจ้งเตือนเองในแต่ละเครื่อง</p>
        <div id="op-members">${members}</div>
      </section>
      <details id="op-admin-audit"><summary>ประวัติผู้ดูแล</summary>
        ${[...(data.adminAudit || [])].reverse().map(changeLog).join('') || empty('ยังไม่มีประวัติ')}</details>`;
  }

  const actionLabels = {
    account:'ปรับสิทธิ์',enroll:'ตั้งค่าการแจ้งเตือน',configure:'ตั้งค่ารอบ',transition:'อัปเดตงาน',
    create:'เพิ่ม',archive:'เก็บเข้าคลัง',restore:'กู้คืน',update:'แก้ไข',manage:'จัดการข้อมูล',
    records:'น้ำหนัก',photos:'หลักฐาน AT',cases:'เหตุ SOS',admin:'แอดมิน',claimed:'รับทราบ',going:'กำลังไป',done:'จัดการแล้ว',
    grant:'เพิ่มสิทธิ์',revoke:'ถอนสิทธิ์',role:'บทบาท',status:'สถานะ',enabled:'รับแจ้งเตือน',
    id:'รหัส',name:'ชื่อ',date:'วันที่',recorder:'ผู้บันทึก',weights:'น้ำหนัก',pointId:'รหัสจุด',
    device:'อุปกรณ์',remove:'ยกเลิก',event:'กิจกรรม',case:'เหตุ SOS',reassign:'เปลี่ยนผู้รับเรื่อง',eventId:'รอบ',reason:'เหตุ',email:'อีเมล',active:'เปิดใช้งาน',version:'รุ่น',open:'เปิดรอบ',
    points:'จุด',categories:'ประเภทขยะ',unit:'หน่วยงาน',endDate:'วันสุดท้าย',allowZero:'รับค่า 0',
    reminderMinutes:'เตือนซ้ำ (นาที)',archived:'ในคลัง',sent:'รอรับเรื่อง',kind:'ประเภท',
    actor:'ผู้ทำรายการ',claimedBy:'ผู้รับเรื่อง',linked:'เชื่อมแล้ว',deviceId:'เครื่อง',
    enrolled:'รับแจ้งเตือน',count:'จำนวนเครื่อง',sos:'แจ้งเหตุ',archivedBy:'ผู้เก็บเข้าคลัง'
  };

  function changeLog(a) {
    const label = key => actionLabels[key] || byId(data.materials,key)?.name;
    const detail = (value,key) => {
      if (value === null || value === undefined) return '—';
      if (typeof value === 'boolean') return value ? 'ใช่' : 'ไม่';
      if (Array.isArray(value)) return value.map(v=>detail(v,key)).join(' · ');
      if (typeof value === 'object') return Object.entries(value)
        .filter(([k])=>label(k) && k!=='deviceId')
        .map(([k,v])=>esc(label(k)) + ' ' + detail(v,k)).join(' · ') || '—';
      if (key === 'role') return esc(roleName(value));
      if (key === 'status' || key === 'kind' || key === 'categories') return esc(label(value) || value);
      return esc(value);
    };
    const type = String(a.action || '').split(/[.:/\s_-]/).map(label).filter(Boolean).join(' · ') || 'ปรับข้อมูล';
    return `<details class="op-audit-item"><summary>${esc(type)} · ${when(a.changedAt)}<br>
      <span class="op-caption">${esc(a.actor)}</span></summary>
      <div class="op-tight"><p><strong>ก่อน</strong> ${detail(a.before)}</p>
      <p><strong>หลัง</strong> ${detail(a.after)}</p></div></details>`;
  }

  function saveMember() {
    if (!isSuper()) return;
    const email = el('op-email').value.trim().toLowerCase();
    if (data.admins.some(a=>a.email===email)) return notify('มีบัญชีนี้แล้ว เลือกแก้ไขหรือคืนสิทธิ์',true);
    confirmAction('เพิ่มบัญชีนี้?',email + ' · ' + roleName(el('op-right').value),'account',
      {email,role:el('op-right').value,active:true},'เพิ่มบัญชีแล้ว');
  }

  function changeMember(email,op) {
    if (!isSuper()) return;
    const a = data.admins.find(item=>item.email===email);
    if (!a || a.role==='super') return;
    const role = op === 'change-role' ? (a.role==='admin' ? 'sos' : 'admin') : a.role;
    const active = op !== 'revoke';
    const title = op === 'change-role' ? 'เปลี่ยนบทบาท?' : active ? 'คืนสิทธิ์?' : 'ถอนสิทธิ์?';
    confirmAction(title,email + ' · ' + roleName(role),'account',{email,role,active},active ? 'บันทึกสิทธิ์แล้ว' : 'ถอนสิทธิ์แล้ว');
  }

  const collectionNames = {records:'น้ำหนัก',cases:'เหตุ SOS',photos:'หลักฐาน AT'};
  const rows = () => (archived ? data.archived?.[recordType] : data[recordType]) || [];
  const recordEvent = item => byId(data.events,item.eventId);
  const titleFor = item => {
    const event = recordEvent(item);
    const point = event && pointOf(event,item.pointId);
    return (point?.name || item.pointId) + ' · ' + (item.recorder || item.reason || 'หลักฐาน AT');
  };

  function collection() {
    el('op-pane').innerHTML = `
      <div class="op-spread">
        <h2>จัดการข้อมูล</h2>
        ${!archived && recordType !== 'photos' && current().open ? button('create-row','เพิ่ม' + collectionNames[recordType],'plus','') : ''}
      </div>
      <div class="op-tools op-types">${Object.keys(collectionNames).map(key=>button('collection',collectionNames[key],'',
        key===recordType?'lime':'light','data-collection="' + key + '" aria-pressed="' + (recordType===key) + '"')).join('')}</div>
      <div class="op-search">
        <input id="op-record-search" type="search" placeholder="ค้นหาจุด ชื่อ หรือรหัส" aria-label="ค้นหาข้อมูล" value="${esc(manageFilter)}">
        ${button('archive-view',archived ? 'ดูรายการปัจจุบัน' : 'คลังเก็บ','box',archived ? 'lime':'light','aria-pressed="' + archived + '"')}
      </div>
      <div id="op-collection"></div>`;
    showCollection();
  }

  function showCollection() {
    const items = [...rows()].reverse().filter(item=>{
      if (recordType==='cases' && item.kind!=='sos') return false;
      return [titleFor(item), item.pointId, item.id,recordEvent(item)?.name].join(' ').toLowerCase().includes(manageFilter.trim().toLowerCase());
    });
    const card = item => {
      const event = recordEvent(item);
      const id = 'data-id="' + esc(item.id) + '"';
      const isTicket = recordType === 'cases';
      const canChange = !archived && event?.id===data.currentId && event.open && (!isTicket || item.status==='sent');
      const canStore = !isTicket || ['done','sent'].includes(item.status);
      const detail = recordType === 'records'
        ? Object.entries(item.weights).map(([k,v])=>esc(byId(data.materials,k)?.name || k) + ' ' + quantity(v)).join(' · ')
        : isTicket ? badge(names[item.status]) : badge('เชื่อมแล้ว');
      return `<article class="op-line op-tight">
        <h3>${esc(titleFor(item))}</h3>
        <p class="op-caption">${esc(event?.name)} · ${item.date ? UI.date(item.date) : when(item.createdAt)}</p>
        <p>${detail}</p><p class="op-code">${esc(item.id)}</p>
        <div class="op-tools">
          ${canChange ? button('edit-row', 'แก้ไข','edit','light',id) : ''}
          ${archived ? button('restore-row','กู้คืน','refresh','lime',id)
            : canStore ? button('archive-row','เก็บเข้าคลัง','box','light',id)
            : button('show-job','ดูงาน','arrow','light',id)}
        </div></article>`;
    };
    el('op-collection').innerHTML = `<section class="op-panel">
      <h3>${archived ? 'คลังเก็บ' : 'รายการทุกรอบ'} · ${items.length}</h3>
      ${items.map(card).join('') || empty('ไม่มีรายการ')}</section>`;
  }

  function openEditor(item) {
    const e = current();
    const isTicket = recordType === 'cases';
    if (archived || !e.open || !canEdit() || (!item && recordType==='photos')) return;
    editor = {collection:recordType,id:item?.id || UI.uuid(),op:item?'update':'create',eventId:e.id};
    if (item) editor.version = item.version;
    const points = e.points.map(p=>option(p.id,p.name,item?.pointId)).join('');
    const issues = data.issues.map(reason=>option(reason,reason,item?.reason)).join('');
    const title = (item ? 'แก้ไข' : 'เพิ่ม') + collectionNames[recordType];
    modal(title, `<form class="op-stack" id="op-edit">
      <strong>${esc(e.name)}</strong>
      ${field('บริเวณที่ตั้งจุด','<select id="op-edit-point" required>' + points + '</select>')}
      ${isTicket ? field('เหตุ','<select id="op-edit-reason" required>' + issues + '</select>')
        : `<div class="op-fields">
              ${field('ผู้บันทึก','<input id="op-edit-name" required maxlength="80" value="' + esc(item?.recorder) + '">')}
              ${field('วันที่','<input id="op-edit-date" type="date" required value="' + esc(item?.date || UI.today()) + '">')}
            </div>`}
      ${recordType === 'records' ? '<div id="op-edit-weights"></div>' : ''}
      <div class="op-tools">
        <button class="btn" type="submit"><span>${icon('check')}${isTicket && !item ? 'ยืนยันแจ้งเหตุ' : 'บันทึก'}</span></button>
        ${button('dismiss','ยกเลิก')}
      </div></form>`);
    if (recordType === 'records') weightFields(item?.weights || {});
  }

  function getWeights() {
    const values = {};
    for (const input of host.querySelectorAll('[data-op-mass]')) {
      if (input.value.trim()) values[input.dataset.opMass] = input.value.trim();
    }
    return values;
  }

  function weightFields(initial) {
    const values = initial || getWeights();
    const event = byId(data.events,editor.eventId);
    const point = pointOf(event,el('op-edit-point').value);
    el('op-edit-weights').innerHTML = point.categories.map(id=>{
      const m = byId(data.materials,id);
      return `<label><span>${esc(m.name)} (กก.)</span><input inputmode="decimal" data-op-mass="${esc(id)}"
                value="${esc(values[id])}" placeholder="—" autocomplete="off"></label>`;
    }).join('');
  }

  function saveEditor() {
    if (!editor || !canEdit()) return;
    const p = {...editor,pointId:el('op-edit-point').value};
    if (recordType === 'cases') p.reason = el('op-edit-reason').value;
    else {
      p.recorder = el('op-edit-name').value.trim();
      p.date = el('op-edit-date').value;
      if (recordType === 'records') p.weights = getWeights();
    }
    write('manage',p,'บันทึกแล้ว');
  }

  function manageRow(id,op) {
    const row = byId(rows(),id);
    if (!row || !canEdit()) return;
    if (op === 'edit-row') return openEditor(row);
    const restore = op === 'restore-row';
    confirmAction(restore ? 'กู้คืนรายการ?' : 'เก็บเข้าคลัง?',titleFor(row) + (restore ? '' : ' · กู้คืนได้'),
      'manage',{id,collection:recordType,version:row.version,op:restore?'restore':'archive'},
      restore ? 'กู้คืนแล้ว' : 'เก็บเข้าคลังแล้ว');
  }

  function renderPane() {
    for (const t of host.querySelectorAll('[data-tab]')) t.setAttribute('aria-pressed', String(t.dataset.tab === pane));
    if (pane === 'queue') return queue();
    if (!canEdit()) return;
    if (pane === 'summary') report();
    if (pane === 'admin') admin();
    if (pane === 'records') collection();
    if (pane === 'accounts') listAdmins();
  }

  function reconcile(previous,force=false) {
    showEvent();
    updateAlerts();
    if (!previous || force) { renderPane(); return; }
    // Never clear typed input in an active form during a poll.
    const roundChanged = JSON.stringify(byId(previous.events,previous.currentId)) !== JSON.stringify(current());
    if (pane === 'queue') {
      if (roundChanged || data.enrolled !== previous.enrolled) showAudio();
      const focused = document.activeElement?.dataset?.id;
      if (roundChanged || JSON.stringify(previous.cases)!==JSON.stringify(data.cases)) showJobs();
      if (focused) [...host.querySelectorAll('[data-id]')].find(b=>b.dataset.id===focused)?.focus({preventScroll:true});
      if (activeJob && byId(data.cases,activeJob)?.status !== 'going') weighForm();
    } else if (pane === 'summary') {
      if (roundChanged) {
        if (!byId(data.events,filters.eventId)?.points.some(p=>p.id===filters.pointId)) filters.pointId = '';
        report();
      } else reportResults();
    } else if (pane === 'admin' && configBase!==JSON.stringify(current())) {
      el('op-config-error').textContent='รอบเปลี่ยนแล้ว กดคืนค่าที่บันทึกก่อน';
    } else if (pane === 'records') {
      if (roundChanged && !editor) collection();
      else showCollection();
    } else if (pane === 'accounts') {
      const email = el('op-email').value, right = el('op-right').value;
      const focused = document.activeElement?.id;
      const opened = el('op-admin-audit').open;
      listAdmins();
      el('op-email').value = email;
      el('op-right').value = right;
      el('op-admin-audit').open = opened;
      if (['op-email','op-right'].includes(focused)) el(focused).focus({preventScroll:true});
    }
  }

  function authorize(next,force) {
    if (!next?.actor || !['super','admin','sos'].includes(next.role)) throw Error('ไม่มีสิทธิ์ทำรายการนี้');
    if (!data || data.actor!==next.actor || data.role!==next.role) {
      if (data) {
        quiet();
        sound = vibrating = false;
        seen.clear();
        window.Notices?.clearStaff?.();
        dismiss();
      }
      data = next;
      pane = role === 'admin' && canEdit() ? 'admin' : 'queue';
      activeJob = query = manageFilter = '';
      filters = null;
      archived = creating = false;
      shell();
      updateNotices();
      reconcile(null);
    } else {
      const prior = data;
      data = next;
      updateNotices();
      if (force || JSON.stringify(prior)!==JSON.stringify(data)) reconcile(prior,force);
      else updateAlerts();
    }
    el('op-connection').textContent = '';
  }

  let revision = 0;
  const denied = err => /ไม่มีสิทธิ์|ถอนสิทธิ์|บัญชี Google|ตรวจสอบสิทธิ์|เข้าสู่ระบบ/.test(err.message);
  async function refresh(force=false) {
    if (waitingForLogin) return false;
    if (busy || reading) { queued = true; return; }
    const generation = revision;
    reading = true;
    try {
      const next = await UI.call('staff',{});
      if (generation !== revision) return;
      authorize(next,force);
      return true;
    } catch (err) {
      if (generation !== revision) return false;
      if (denied(err) || !data) accountGate(err.message);
      else {
        quiet();
        el('op-connection').textContent = 'อัปเดตไม่ได้ · ' + err.message;
      }
      return false;
    } finally {
      reading = false;
      if (queued && !busy) { queued = false; refresh(); }
    }
  }

  async function write(action,payload,message,roundToggle=false) {
    if (busy || waitingForLogin) return;
    busy = true;
    const generation = ++revision;
    host.setAttribute('aria-busy','true');
    const controls = [...host.querySelectorAll('button:enabled, input:enabled, select:enabled')];
    controls.forEach(b=>{b.disabled=true});
    el('op-feedback').textContent='';
    const modalError = el('op-action-error');
    if (modalError) modalError.textContent = '';
    try {
      const result = await UI.call(action,payload);
      if (generation !== revision) return;
      if (!result) throw Error('ยังไม่ยืนยันผล');
      if (action==='transition' && result.claimedBy && result.claimedBy!==data.actor) message='มีผู้รับเรื่องแล้ว';
      if (action==='configure') filters=null;
      if (action==='transition' && activeJob===result.id) { activeJob=''; weighForm(); }
      if (editor) dismiss();
      el('op-feedback').textContent='';
      if (action!=='configure') UI.toast(message);
      // Read authoritative membership, records, and alert status back after mutation.
      const latest = await UI.call('staff',{});
      if (generation!==revision) return;
      authorize(latest,['configure','account','manage'].includes(action));
      if (action==='configure') {
        const confirmed = byId(latest.events,latest.currentId);
        if (confirmed?.id!==payload.event.id || confirmed?.open!==payload.event.open)
          throw Error('สถานะรอบเปลี่ยน กรุณาตรวจสถานะล่าสุด');
        UI.toast(message);
        if (roundToggle) host.querySelector('[data-op="toggle"]')?.focus({preventScroll:true});
      }
      if (action==='transition') {
        const next = [...host.querySelectorAll('[data-id]')].find(b=>b.dataset.id===result.id);
        next?.focus({preventScroll:true});
      }
      if (action==='enroll') host.querySelector('[data-op=enroll]')?.focus({preventScroll:true});
    } catch(err) {
      if (generation!==revision) return;
      if (denied(err)) return accountGate(err.message);
      if (action==='transition') queued=true;
      const issue = editor ? modalError : action==='configure' ? el('op-config-error') : el('op-weigh-err');
      if (issue) issue.textContent=err.message;
      el('op-feedback').textContent='';
      if (!issue) notify(err.message,true);
    } finally {
      controls.forEach(b=>{ b.disabled=false; });
      busy=false;
      host.removeAttribute('aria-busy');
      if (queued) { queued=false; refresh(); }
    }
  }

  function configure(toggle) {
    const form = el('op-config');
    if (!canEdit() || !form) return;
    if (toggle && form.dataset.dirty) {
      el('op-config-error').textContent='บันทึกการตั้งค่าหรือคืนค่าที่บันทึกก่อนเปลี่ยนสถานะรอบ';
      return;
    }
    if (!form.reportValidity()) return;
    try {
      const event = configPayload(toggle);
      if (toggle && !event.open && !window.confirm('ปิดรอบนี้และหยุดรับข้อมูลใหม่จากนักศึกษา?')) return;
      const message = toggle ? (event.open ? 'เปิดรอบแล้ว' : 'ปิดรอบแล้ว') :
        creating ? 'สร้างรอบแล้ว · ยังไม่เปิดรอบ' : 'บันทึกการตั้งค่าแล้ว';
      write('configure', { event }, message, toggle);
    } catch (err) {
      el('op-config-error').textContent = err.message;
      notify(err.message, true);
    }
  }

  function handleButton(event) {
    const b = event.target.closest('button[data-op]');
    if (!b || busy) return;
    const { op, id, tab } = b.dataset;
    if (op==='sign-in' && waitingForLogin) {
      try {
        if (UI.mock) Mock.signIn(el('op-account-select').value);
        beginSession();
      } catch(err) { el('op-login-error').textContent=err.message; }
      return;
    }
    if (op==='refresh') { refresh(); return; }
    if (!data) return;
    switch (op) {
      case 'sign-out':
      case 'tab':
        if (op==='tab' && (pane===tab || !canEdit() || (tab==='accounts' && !isSuper()))) return;
        if (activeJob && !window.confirm('ออกจากหน้าชั่งโดยไม่บันทึกน้ำหนัก?')) return;
        if (pane==='admin' && (creating || el('op-config').dataset.dirty) && !window.confirm('ออกโดยไม่บันทึกการตั้งค่า?')) return;
        if (op==='sign-out') return accountGate();
        activeJob='';
        pane=tab;
        el('op-feedback').textContent='';
        renderPane();
        break;
      case 'dismiss': if (!busy) dismiss(); break;
      case 'accept':
        if (editor?.action) write(editor.action,editor.payload,editor.message);
        break;
      case 'change-role': case 'revoke': case 'reinstate':
        changeMember(b.dataset.email,op); break;
      case 'collection':
        if (canEdit() && Object.hasOwnProperty.call(collectionNames,b.dataset.collection)) {
          recordType = b.dataset.collection;
          manageFilter='';
          collection();
          host.querySelector('[data-collection="' + recordType + '"]')?.focus({preventScroll:true});
        }
        break;
      case 'archive-view':
        archived = !archived; manageFilter=''; collection(); break;
      case 'create-row': openEditor(); break;
      case 'edit-row': case 'archive-row': case 'restore-row': manageRow(id,op); break;
      case 'get-photo':
        UI.call('readPhoto',{id}).then(result=>{
          if(!['image/jpeg','image/png','image/webp'].includes(result.mime)||!/^[-a-zA-Z0-9+/=]+$/.test(result.base64))throw new Error('รูปไม่ถูกต้อง');
          const a=document.createElement('a');
          a.href='data:'+result.mime+';base64,'+result.base64;
          a.download='AT-'+id+'.'+{'image/jpeg':'jpg','image/png':'png','image/webp':'webp'}[result.mime];
          document.body.append(a);a.click();a.remove();
        }).catch(e=>notify(e.message,true));
        break;
      case 'show-job': openCase({detail:{id}}); break;
      case 'enroll':
        write('enroll',{enabled:!data.enrolled},data.enrolled ? 'หยุดรับแจ้งเตือนแล้ว' : 'เปิดรับแจ้งเตือนแล้ว');
        break;
      case 'sound': case 'vibrate': case 'silence':
        if (!data.enrolled) return;
        quiet();
        if (op==='sound') sound=!sound;
        if (op==='vibrate') vibrating=!vibrating;
        if (op==='silence') sound=vibrating=false;
        showAudio();
        host.querySelector('[data-op="' + op + '"]')?.focus({preventScroll:true});
        break;
      case 'test': {
        const c=data.cases.find(c=>c.eventId===data.currentId && c.kind==='sos' && c.status==='sent');
        const p=c ? pointOf(current(),c.pointId) : current().points[0];
        deliver('ทดสอบ · ' + p.name + ' ' + (c?.reason || data.issues[0]),c?.id || '');
        break;
      }
      case 'claim': case 'going': case 'done': {
        const status = op === 'claim' ? 'claimed' : op;
        write('transition', { id, status }, names[status]);
        break;
      }
      case 'weigh':
        if (activeJob === id) { el('gross').focus(); break; }
        if (activeJob && !window.confirm('เปลี่ยนรายการโดยไม่บันทึกน้ำหนักเดิม?')) return;
        activeJob = id;
        weighForm();
        break;
      case 'cancel-weigh': activeJob = ''; weighForm(); break;
      case 'clear': query = ''; el('job-search').value = ''; showJobs(); break;
      case 'all-dates': filters.date = ''; el('op-date').value = ''; reportResults(); break;
      case 'add-point': {
        const group = el('op-points');
        if (group.children.length >= 200) { notify('เพิ่มได้ไม่เกิน 200 จุดต่อรอบ', true); break; }
        const id = pointPrefix + String(++pointSequence).padStart(pointWidth,'0');
        group.insertAdjacentHTML('beforeend', pointEditor({ id, name:'', unit:'', categories: ['landfill'] }, false, true));
        el('op-config').dataset.dirty = '1';
        group.lastElementChild.querySelector('[name="point-name"]').focus();
        break;
      }
      case 'remove-point':
        if (host.querySelectorAll('.op-point').length < 2) { notify('ต้องมีอย่างน้อยหนึ่งจุด', true); break; }
        b.closest('.op-editor').remove();
        el('op-config').dataset.dirty = '1';
        break;
      case 'toggle': configure(true); break;
      case 'reset-config': admin(); break;
      case 'new':
        if (el('op-config').dataset.dirty && !window.confirm('สร้างรอบจากค่าที่บันทึกไว้โดยละทิ้งการแก้ไข?')) break;
        admin(true);
        el('event-name').focus();
        break;
    }
  }

  function handleSubmit(event) {
    event.preventDefault();
    if (busy) return;
    if (event.target === el('op-config')) configure(false);
    if (event.target === el('op-member')) saveMember(event.target);
    if (event.target === el('op-edit')) saveEditor(event.target);
    if (event.target === el('op-search')) {
      query = el('job-search').value.trim();
      showJobs();
    }
    if (event.target === el('op-handoff') && activeJob) {
      if (netKg() === null || !el('station').value.trim()) {
        el('op-weigh-err').textContent = 'ตรวจสถานีและน้ำหนัก ทศนิยมไม่เกิน 3 ตำแหน่ง น้ำหนักรวมต้องมากกว่าภาชนะ';
        return;
      }
      write('transition', { id: activeJob, status: 'done', gross: el('gross').value, tare: el('tare').value,
        station: el('station').value.trim(), date: el('weigh-date').value }, 'บันทึกส่งมอบแล้ว');
    }
  }

  function openCase(event) {
    const id = event.detail?.id;
    if (!data || busy || editor || !['team', 'admin'].includes(role) || typeof id !== 'string') return;
    if (!byId(data.cases, id)) return notify('ไม่พบงานนี้', true);
    if (pane === 'admin' && (creating || el('op-config').dataset.dirty)) {
      return notify('บันทึกหรือยกเลิกการตั้งค่าก่อน', true);
    }
    if (activeJob) {
      if (activeJob !== id) return notify('บันทึกหรือยกเลิกการชั่งก่อน', true);
      el('op-handoff')?.scrollIntoView({ block: 'nearest' });
      return;
    }
    const search = el('job-search');
    if (search?.value && search.value.trim() !== query && search.value.trim() !== id) {
      return notify('ค้นหาหรือล้างรหัสที่กรอกก่อน', true);
    }
    el('op-feedback').textContent = '';
    query = id;
    if (pane !== 'queue') {
      pane = 'queue';
      renderPane();
    } else {
      search.value = id;
      showJobs();
    }
    const selected = el('op-list').querySelector('.op-job');
    if (selected) {
      selected.tabIndex = -1;
      selected.focus({ preventScroll: true });
      selected.scrollIntoView({ block: 'nearest' });
    }
  }

  function start(requestedRole) {
    role = requestedRole;
    host = el('staff');
    host.classList.add('ops');
    pane = 'queue';
    host.addEventListener('click', event => {
      const option = event.target.closest('.op-unit-list [role="option"]');
      if (option) selectUnit(option.closest('.op-unit-field').querySelector('input'),option);
    });
    host.addEventListener('mousedown', event => {
      if (event.target.closest('.op-unit-list [role="option"]')) event.preventDefault();
    });
    host.addEventListener('focusout', event => {
      if (event.target.matches('[name="point-unit"][role="combobox"]')) closeUnit(event.target);
    });
    host.addEventListener('keydown', unitKeys);
    host.addEventListener('compositionend', event => {
      if (event.target.matches('[name="point-unit"][role="combobox"]')) unitSuggestions(event.target);
    });
    host.addEventListener('click', handleButton);
    host.addEventListener('submit', handleSubmit);
    document.addEventListener('mu:case', openCase);
    host.addEventListener('invalid', event => {
      const editor = event.target.closest('.op-editor');
      if (editor) editor.open = true;
    }, true);
    host.addEventListener('input', event => {
      const { id } = event.target;
      if (id === 'gross' || id === 'tare') {
        el('op-net').textContent = quantity(netKg());
        el('op-weigh-err').textContent = '';
      } else if (id === 'job-search' && !event.target.value && query) {
        query = '';
        showJobs();
      }
      if (id === 'event-date' && el('event-end').value < event.target.value) el('event-end').value = event.target.value;
      if (id === 'op-record-search') { manageFilter = event.target.value; showCollection(); }
      if (pane === 'admin' && event.target.closest('#op-config')) {
        el('op-config').dataset.dirty = '1';
        const editor = event.target.closest('.op-editor');
        if (editor) syncPoint(editor);
        if (event.target.matches('[name="point-unit"][role="combobox"]') && !event.isComposing) unitSuggestions(event.target);
      }
    });
    host.addEventListener('change', event => {
      const { id, value } = event.target;
      if (id === 'op-edit-point' && editor && recordType === 'records') weightFields();
      if (id === 'op-event-select') {
        filters = { eventId: value, date: byId(data.events, value).date, pointId: '' };
        report();
        el('op-event-select').focus({ preventScroll: true });
      }
      if (id === 'op-date') { filters.date = value; reportResults(); }
      if (id === 'op-point-select') { filters.pointId = value; reportResults(); }
    });
    window.refreshWaste=()=>waitingForLogin||busy||reading||!navigator.onLine?false:refresh();
    const visibleRefresh = () => { if (!document.hidden && navigator.onLine && !waitingForLogin) refresh(); };
    window.addEventListener('online', visibleRefresh);
    window.addEventListener('offline', () => { el('op-connection').textContent = 'ออฟไลน์'; });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) quiet();
      else visibleRefresh();
    });
    if (UI.mock) window.addEventListener('storage', visibleRefresh);
    setInterval(visibleRefresh, UI.mock ? 2500 : 6500);
    if (UI.mock) {
      try { if (!Mock.identity()) return accountGate(); }
      catch { return accountGate('เปิดผ่านเบราว์เซอร์ที่อนุญาตให้เก็บข้อมูล'); }
    }
    beginSession();
  }

  return Object.freeze({ start, summary });
})();
