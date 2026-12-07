'use strict';
/* Nova Commesse — le commesse restano aperte; si sceglie quella su cui lavorare (ore, firma cliente, PDF).
   Tutto nel telefono (IndexedDB), funziona offline. La logica del foglio è in ore.js. */

// ---------- archivio locale ----------
const dbp = new Promise((res, rej) => {
  const r = indexedDB.open('nova-commesse', 1);
  r.onupgradeneeded = () => { const d = r.result; d.createObjectStore('blobs'); d.createObjectStore('trips', { keyPath: 'id' }); };
  r.onsuccess = () => res(r.result);
  r.onerror = () => rej(r.error);
});
function tx(store, mode, fn) {
  return dbp.then(db => new Promise((res, rej) => {
    const t = db.transaction(store, mode);
    const req = fn(t.objectStore(store));
    t.oncomplete = () => res(req ? req.result : undefined);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error);
  }));
}
const bGet = k => tx('blobs', 'readonly', s => s.get(k));
const bPut = (k, v) => tx('blobs', 'readwrite', s => s.put(v, k));
const bDel = k => tx('blobs', 'readwrite', s => s.delete(k));
const tGet = id => tx('trips', 'readonly', s => s.get(id));
const tAll = () => tx('trips', 'readonly', s => s.getAll());
const tPut = t => tx('trips', 'readwrite', s => s.put(t));
const tDel = id => tx('trips', 'readwrite', s => s.delete(id));
async function mutate(id, fn) {
  const t = await tGet(id);
  if (!t) return null;
  fn(t); await tPut(t); return t;
}

// ---------- utilità ----------
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clean = n => (n || '').replace(/[^\p{L}\p{N}_\- ]/gu, '').trim().slice(0, 60);
const pad2 = n => String(n).padStart(2, '0');
const busy = on => { $('#busy').hidden = !on; };
const sync = () => {};                       // nessun cloud in questa app
let urls = [];
function thumb(blob) { const u = URL.createObjectURL(blob); urls.push(u); return u; }
const dIso = d => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

// ---------- interfaccia ----------
const ui = { view: 'home', msg: '', oid: null };
const hero = '<div class="hero"><img src="sfondo.jpg" alt="Nova Automation"></div>';
let installEvt = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; if (ui.view === 'home') render(); });

async function render() {
  urls.forEach(URL.revokeObjectURL); urls = [];
  const msg = ui.msg ? `<div class="msg">${esc(ui.msg)}</div>` : '';
  ui.msg = '';
  const h = ui.view === 'ore' ? await ORE.view() : ui.view === 'arch' ? await viewArch() : ui.view === 'srv' ? await SRV.view() : await viewHome();
  $('#app').innerHTML = hero + msg + h;
}

const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = () => window.navigator.standalone === true || (window.matchMedia && matchMedia('(display-mode: standalone)').matches);

const rigaC = (t, chk) => {
  const n = t.ore ? t.ore.giorni.length : 0, tec = t.ore && t.ore.tecnico === 'lorenzo' ? 'Lorenzo' : 'Francesco';
  return `<div class="rowf">${chk ? `<label class="spunta" title="Archivia"><input type="checkbox" data-act="archivia" data-id="${t.id}" ${t.arch ? 'checked' : ''}></label>` : ''}<a class="fld" data-act="ore" data-id="${t.id}">${t.chiusa ? '✅' : '⏱'} ${esc(t.name)} <small>· dal ${new Date(t.created).toLocaleDateString('it-IT')}${n ? ' · ' + n + ' giorni' : ''} · ${tec}${t.ore && t.ore.firma ? ' · firmato' : ''}</small></a><a class="trash" data-act="del" data-id="${t.id}" title="Elimina">🗑</a></div>`;
};
const byMod = (a, b) => (b.mod || b.created) - (a.mod || a.created);

async function viewHome() {
  const all = (await tAll()).sort(byMod);
  const aperte = all.filter(t => !t.chiusa), chiuse = all.filter(t => t.chiusa && !t.arch), arch = all.filter(t => t.chiusa && t.arch);
  const list = aperte.length ? `<div class="box"><small>Commesse aperte — tocca per lavorarci</small>${aperte.map(t => rigaC(t, false)).join('')}</div>` : '<div class="box"><small>Nessuna commessa aperta. Creane una qui sotto.</small></div>';
  const listC = chiuse.length ? `<h1 style="margin-top:18px">Commesse chiuse</h1><div class="box"><small>Spunta per spostare la commessa tra le archiviate</small>${chiuse.map(t => rigaC(t, true)).join('')}</div>` : '';
  const guida = isIOS && !standalone()
    ? `<div class="box guida"><b>Installa su iPhone</b><br>Apri questa pagina con <b>Safari</b>, tocca il tasto Condividi (il quadrato con la freccia), poi <b>Aggiungi alla schermata Home</b>.</div>` : '';
  return `<h1>Commesse</h1>
  ${list}
  <h1 style="margin-top:18px">Nuova commessa</h1>
  <input type="text" id="nome" placeholder="Customer (nome della commessa)" autocapitalize="words" autocomplete="off">
  <label>Primo giorno<input type="date" id="inizio" value="${dIso(new Date())}" max="${dIso(new Date())}"></label>
  <button data-act="nuovo">Crea commessa</button>
  ${listC}
  ${installEvt ? '<button class="sec" data-act="install">📲 Installa l\'app</button>' : ''}
  ${guida}
  <button class="sec" data-act="srvopen" style="margin-top:18px">💻 Server personale: ${esc(await SRV.label())}</button>
  <button class="sec" data-act="vaiarch">📦 Commesse archiviate (${arch.length})</button>`;
}

async function viewArch() {
  const arch = (await tAll()).filter(t => t.chiusa && t.arch).sort(byMod);
  return `<h1>Commesse archiviate</h1>
  <div class="box">${arch.length ? '<small>Togli la spunta per riportare la commessa tra le chiuse</small>' + arch.map(t => rigaC(t, true)).join('') : '<small>Nessuna commessa archiviata.</small>'}</div>
  <button class="sec" data-act="oreback">← Tutte le commesse</button>`;
}

// ---------- azioni ----------
const actions = {
  ...ORE.actions,
  ...SRV.actions,
  async nuovo() {
    const nome = clean($('#nome').value);
    if (!nome) { ui.msg = 'Scrivi il nome della commessa.'; return; }
    const [y, m, d] = ($('#inizio').value || dIso(new Date())).split('-').map(Number);
    const t = { id: 't' + Date.now() + Math.random().toString(36).slice(2, 6), name: nome, status: 'open', created: new Date(y, m - 1, d, 12, 0, 0).getTime(), mod: Date.now() };
    await tPut(t);
    ui.oid = t.id; ui.view = 'ore';
  },
  async del(el) {
    const t = await tGet(el.dataset.id);
    if (!t || !confirm(`Eliminare la commessa «${t.name}» con tutte le sue ore? Non si può annullare.`)) return false;
    if (t.rep) await bDel(t.rep.key);
    if (t.ore && t.ore.firma) await bDel(t.ore.firma);
    await tDel(t.id); ui.view = 'home';
  },
  async archivia(el) { const v = el.checked; await mutate(el.dataset.id, t => { t.arch = v; t.mod = Date.now(); }); },
  vaiarch() { ui.view = 'arch'; },
  async chiudi() { await mutate(ui.oid, t => { t.chiusa = true; t.arch = false; t.mod = Date.now(); }); ui.view = 'home'; ui.msg = 'Commessa chiusa.'; },
  async riapri() { await mutate(ui.oid, t => { t.chiusa = false; t.arch = false; t.mod = Date.now(); }); ui.msg = 'Commessa riaperta.'; },
  install() { if (installEvt) { installEvt.prompt(); installEvt = null; } return false; }
};

document.addEventListener('click', async ev => {
  const el = ev.target.closest('[data-act]');
  if (!el) return;
  ev.preventDefault();
  const f = actions[el.dataset.act];
  if (!f) return;
  try { if ((await f(el)) === false) return; } catch (e) { ui.msg = 'Errore: ' + (e.message || e); }
  render();
});

// ---------- avvio ----------
(async () => {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  if (SRV.fromHash()) ui.msg = 'Server collegato.';
  await render();
  SRV.sync();
})();
