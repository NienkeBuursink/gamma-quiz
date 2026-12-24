// 1. Plak hier de config uit Firebase (Projectinstellingen > Je apps)
firebase.initializeApp({
  apiKey: "AIzaSyBcwHZUSQJW8O1BBaSdd-s_w8NgNAvoTwE",
  authDomain: "gamma-quiz-8ea2a.firebaseapp.com",  
  databaseURL: "https://gamma-quiz-8ea2a-default-rtdb.europe-west1.firebasedatabase.app",
  projectId: "gamma-quiz-8ea2a",
  appId: "1:1072673150423:web:a9df468848f770830ea792",
});

const db = firebase.database(), auth = firebase.auth(), app = document.getElementById('app');
const rol = new URLSearchParams(location.search).get('rol') || 'team';
const KLEUR = ['#ff8a00', '#e5383b', '#2dc653', '#ffd400', '#b56bff', '#22c7e8'];
const S = { live: null, teams: {}, punten: {}, antwoorden: {}, vragen: [] };
let offset = 0, mijn = localStorage.getItem('team'), gestart = false, getekend = '';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const nu = () => Date.now() + offset;
const fout = e => alert('Dat lukte niet: ' + e.message);

auth.onAuthStateChanged(user => {
  if (rol === 'team') { if (!user) return auth.signInAnonymously().catch(fout); }
  else if (!user || user.isAnonymous) return login();
  if (gestart) return; gestart = true;
  db.ref('.info/serverTimeOffset').on('value', s => offset = s.val() || 0);
  const volg = (pad, k) => db.ref(pad).on('value', s => { S[k] = s.val() || (k === 'live' ? null : {}); teken(); }, fout);
  volg('live', 'live'); volg('teams', 'teams'); volg('punten', 'punten');
  if (rol !== 'team') volg('antwoorden', 'antwoorden');
  if (rol === 'host') db.ref('geheim').on('value', s => { S.vragen = s.val() || []; teken(); });
});

function login() {
  app.innerHTML = `<h1>Quizmaster</h1><input id="m" type="email" placeholder="E-mail"><input id="w" type="password" placeholder="Wachtwoord"><button id="in">Inloggen</button>`;
  document.getElementById('in').onclick = () => auth.signInWithEmailAndPassword(m.value, w.value).catch(fout);
}

const totaal = t => Object.values(S.punten).reduce((n, q) => n + (q[t] || 0), 0);
function blikken() {
  const max = Math.max(10, ...Object.keys(S.teams).map(totaal));
  return `<div class="blikken">${Object.entries(S.teams).map(([t, d]) => `<div class="blik"><div class="emmer"><div class="verf" style="height:${totaal(t) / max * 100}%;background:${KLEUR[t.slice(1) - 1]}"></div></div><h2>${esc(d.naam)}<br>${totaal(t)}</h2></div>`).join('')}</div>`;
}

function teken() {
  const L = S.live;
  if (rol === 'host') return host();
  if (rol === 'scherm') {
    const binnen = L ? Object.keys(S.antwoorden[L.qid] || {}) : [];
    app.innerHTML = !L ? `<h1>Scan en doe mee</h1><h2>${esc(location.origin + location.pathname)}</h2>${blikken()}`
      : L.stand ? `<h1>De stand</h1>${blikken()}`
        : `<h2>${esc(L.ronde)}</h2><h1>${esc(L.vraag)}</h1>${(L.opties || []).map(o => `<h2>${esc(o)}</h2>`).join('')}<div class="maat"></div><p>Binnen: ${binnen.map(t => esc(S.teams[t]?.naam)).join(', ')}</p>${L.antwoord ? `<h1>Antwoord: ${esc(L.antwoord)}</h1>` : ''}`;
    return;
  }
  if (!mijn || !S.teams[mijn] || S.teams[mijn].uid !== auth.currentUser.uid) {
    if (getekend === 'kies') return; getekend = 'kies';
    app.innerHTML = `<h1>Welk team zijn jullie?</h1><select id="nr">${[1, 2, 3, 4, 5, 6].map(n => `<option value="t${n}">Team ${n}</option>`).join('')}</select><input id="naam" maxlength="30" placeholder="Teamnaam"><button id="ok">Meedoen</button>`;
    ok.onclick = () => {
      if (!naam.value.trim()) return; const t = nr.value;
      db.ref('teams/' + t).set({ naam: naam.value.trim(), uid: auth.currentUser.uid })
        .then(() => { mijn = t; localStorage.setItem('team', t); getekend = ''; teken(); })
        .catch(() => alert('Dit team is al bezet. Kies een ander nummer.'));
    };
    return;
  }
  // Alleen opnieuw tekenen bij een nieuwe vraag, zodat typen niet wordt onderbroken
  const sleutel = JSON.stringify([L?.qid, L?.open, L?.einde]);
  if (sleutel === getekend) return; getekend = sleutel;
  if (!L || !L.open) { app.innerHTML = `<h1>${esc(S.teams[mijn].naam)}</h1><p>Kijk naar het grote scherm.</p>`; return; }
  app.innerHTML = `<h2>${esc(L.vraag)}</h2><div class="maat"></div>` + (L.opties
    ? `<div class="opties">${L.opties.map(o => `<button data-a="${esc(o)}">${esc(o)}</button>`).join('')}</div>`
    : `<input id="a" maxlength="200" placeholder="Jullie antwoord"><button id="stuur">Verstuur</button>`) + `<p id="ok" role="status"></p>`;
  const stuur = v => db.ref(`antwoorden/${L.qid}/${mijn}`).set(v)
    .then(() => ok.textContent = 'Verstuurd: ' + v + ' (wijzigen kan tot de tijd om is)')
    .catch(() => ok.textContent = 'Te laat of geen verbinding.');
  app.querySelectorAll('[data-a]').forEach(b => b.onclick = () => stuur(b.dataset.a));
  if (!L.opties) window.stuur.onclick = () => stuur(a.value.trim());
}

// Nakijken
const norm = s => String(s).toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '');
function afstand(a, b) {
  let r = [...Array(b.length + 1).keys()];
  for (let i = 1; i <= a.length; i++) {
    const n = [i];
    for (let j = 1; j <= b.length; j++) n[j] = Math.min(n[j - 1] + 1, r[j] + 1, r[j - 1] + (a[i - 1] !== b[j - 1]));
    r = n;
  }
  return r[b.length];
}
const goed = (antw, lijst) => lijst.some(g => {
  const a = norm(antw), b = norm(g);
  return a === b || (!/\d/.test(b) && b.length > 3 && afstand(a, b) <= (b.length > 7 ? 2 : 1));
});
const getal = s => parseFloat(String(s).replace(/[^\d,-]/g, '').replace(',', '.'));

function sluit() {
  const L = S.live, v = S.vragen[L.qid.slice(1)];
  const ans = Object.entries(S.antwoorden[L.qid] || {}), p = {};
  if (v.schat) {
    const d = ans.map(([t, a]) => [t, Math.abs(getal(a) - getal(v.antwoord[0]))]).filter(x => !isNaN(x[1]));
    const best = Math.min(...d.map(x => x[1]));
    d.forEach(([t, x]) => p[t] = x === best ? 2 : 0);
  } else ans.forEach(([t, a]) => p[t] = goed(a, v.antwoord) ? 1 : 0);
  db.ref('punten/' + L.qid).set(p); db.ref('live/open').set(false);
}

function host() {
  const L = S.live, i = L ? +L.qid.slice(1) : -1, v = S.vragen[i];
  const rijen = L ? Object.entries(S.antwoorden[L.qid] || {}).map(([t, a]) => `<tr><td>${esc(S.teams[t]?.naam)}</td><td>${esc(a)}</td><td><button data-p="${t}">${S.punten[L.qid]?.[t] ?? '?'} punt</button></td></tr>`).join('') : '';
  app.innerHTML = `<input type="file" id="f" accept=".json"><select id="kies">${S.vragen.map((q, n) => `<option value="${n}" ${n === i ? 'selected' : ''}>${n + 1}. ${esc(q.vraag)}</option>`).join('')}</select>
  <button id="start">Start vraag</button> <button id="volg">Volgende</button> <button id="dicht" ${L?.open ? '' : 'disabled'}>Sluit en kijk na</button>
  <button id="toon" ${L && !L.open ? '' : 'disabled'}>Toon antwoord</button> <button id="stand">Stand aan/uit</button>
  ${v ? `<h2>Goed: ${esc(v.antwoord.join(' / '))}</h2>` : ''}<table>${rijen}</table><p><button id="reset">Wis de hele quiz</button></p>`;
  f.onchange = async () => { try { await db.ref('geheim').set(JSON.parse(await f.files[0].text())); } catch (e) { fout(e); } };
  const open = n => {
    const q = S.vragen[n]; if (!q) return;
    db.ref('live').set({ qid: 'q' + n, ronde: q.ronde, vraag: q.vraag, opties: q.opties || null, open: true, einde: nu() + (q.tijd || 45) * 1000 }).catch(fout);
  };
  start.onclick = () => open(+kies.value); volg.onclick = () => open(i + 1);
  dicht.onclick = sluit; toon.onclick = () => db.ref('live/antwoord').set(v.antwoord[0]);
  stand.onclick = () => L && db.ref('live/stand').set(!L.stand);
  reset.onclick = () => confirm('Alle teams, antwoorden en punten wissen?') && ['live', 'teams', 'antwoorden', 'punten'].forEach(p => db.ref(p).remove());
  app.querySelectorAll('[data-p]').forEach(b => b.onclick = () => {
    const r = db.ref(`punten/${L.qid}/${b.dataset.p}`); r.set(((S.punten[L.qid]?.[b.dataset.p] || 0) + 1) % 3);
  });
}

// Rolmaat-timer
setInterval(() => {
  const m = document.querySelector('.maat'), L = S.live; if (!m || !L) return;
  const rest = L.open ? Math.max(0, L.einde - nu()) : 0;
  m.style.transform = `scaleX(${Math.min(1, rest / 45000)})`;
  if (rol === 'team' && !rest) app.querySelectorAll('button,#a').forEach(e => e.disabled = true);
}, 200);
