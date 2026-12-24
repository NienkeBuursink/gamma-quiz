firebase.initializeApp({
  apiKey: "AIzaSyBcwHZUSQJW8O1BBaSdd-s_w8NgNAvoTwE",
  authDomain: "gamma-quiz-8ea2a.firebaseapp.com",
  databaseURL: "https://gamma-quiz-8ea2a-default-rtdb.europe-west1.firebasedatabase.app",
  projectId: "gamma-quiz-8ea2a",
  appId: "1:1072673150423:web:a9df468848f770830ea792",
});

const db = firebase.database(), auth = firebase.auth(), app = document.getElementById('app');
const rol = new URLSearchParams(location.search).get('rol') || 'team';
if (rol === 'scherm') {
  document.documentElement.classList.add('scherm-mode');
  document.body.classList.add('scherm-mode');
}
const state = { live: null, teams: {}, punten: {}, antwoorden: {}, vragen: [] };
const geladen = new Set();
let offset = 0, mijn = localStorage.getItem('team'), gestart = false, getekend = '', teamsGeladen = false, teamBevestigen = false;
let avatarMigratieGestart = false, avatarMigratieActief = false, avatarMigratieMislukt = false;

const fout = e => alert('Dat lukte niet: ' + e.message);
const nu = () => Date.now() + offset;
const el = (id, root = app) => root.querySelector(`#${id}`);
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => `&#${char.charCodeAt(0)};`);
const view = id => {
  app.replaceChildren(document.getElementById(id).content.cloneNode(true));
  return app;
};

function laadVragen() {
  return fetch('vragen.json').then(response => {
    if (!response.ok) throw new Error(`Vragen laden mislukt (${response.status})`);
    return response.json();
  }).then(vragen => {
    if (!Array.isArray(vragen) || !vragen.length) throw new Error('vragen.json bevat geen vragen');
    state.vragen = vragen;
  });
}

laadVragen().then(() => auth.onAuthStateChanged(user => {
  if (rol === 'team') {
    if (!user) return auth.signInAnonymously().catch(fout);
  } else if (!user || user.isAnonymous) return login();
  if (gestart) return;
  gestart = true;
  db.ref('.info/serverTimeOffset').on('value', s => offset = s.val() || 0);
  const volg = (pad, key) => db.ref(pad).on('value', s => {
    state[key] = s.val() || (key === 'live' ? null : {});
    geladen.add(key);
    if (key === 'teams') teamsGeladen = true;
    teken();
  }, fout);
  volg('live', 'live');
  volg('teams', 'teams');
  volg('punten', 'punten');
  if (rol !== 'team') volg('antwoorden', 'antwoorden');
})).catch(fout);

function login() {
  if (el('login-form')) return;
  view('login');
  el('login-form').addEventListener('submit', event => {
    event.preventDefault();
    auth.signInWithEmailAndPassword(el('email').value, el('password').value).catch(fout);
  });
}

const totaal = team => Object.values(state.punten).reduce((som, vraag) => som + (vraag[team] || 0), 0);
const waardeVan = live => live.punten ?? state.vragen[Number(live.qid.slice(1))]?.punten ?? 1;

function maakStand(container) {
  container.innerHTML = `<div class="team-score-grid">${Object.entries(state.teams).map(([team, gegevens]) => {
    const score = totaal(team);
    return `<article class="team-score-card"><span class="team-avatar" aria-hidden="true">${esc(gegevens.avatar || '⭐')}</span><h2>${esc(gegevens.naam)}</h2><p class="team-score">${score} ${score === 1 ? 'punt' : 'punten'}</p></article>`;
  }).join('')}</div>`;
}

function maakTeamStrip(container, teamIds = Object.keys(state.teams)) {
  container.innerHTML = `<div class="team-roster">${teamIds.map(teamId => state.teams[teamId]).filter(Boolean).map(team =>
    `<span class="team-roster-item"><span aria-hidden="true">${esc(team.avatar || '⭐')}</span>${esc(team.naam)}</span>`
  ).join('')}</div>`;
}

function teken() {
  const live = state.live;
  if (rol === 'host') {
    const dataKlaar = ['live', 'teams', 'antwoorden', 'punten'].every(key => geladen.has(key));
    const oudeTeams = Object.keys(state.teams).some(team => /^t(?:[1-9]|1[0-2])$/.test(team));
    if (!avatarMigratieGestart && dataKlaar && !live?.open) {
      avatarMigratieGestart = true;
      if (oudeTeams) {
        avatarMigratieActief = true;
        migreerAvatarSleutels().then(() => {
          avatarMigratieActief = false;
          teken();
        }).catch(error => {
          avatarMigratieActief = false;
          avatarMigratieMislukt = true;
          teken();
          alert('Automatisch migreren naar emoji-sleutels is niet gelukt: ' + error.message);
        });
      }
    }
    return host();
  }
  if (rol === 'scherm') return scherm(live);

  const user = auth.currentUser;
  if (!teamsGeladen || !user) return;
  const bestaand = Object.entries(state.teams).find(([, team]) => team.uid === user.uid);
  if (bestaand) {
    mijn = bestaand[0];
    localStorage.setItem('team', mijn);
  } else if (mijn && state.teams[mijn] && state.teams[mijn].uid !== user.uid) {
    mijn = null;
    localStorage.removeItem('team');
  }
  if (!mijn || !state.teams[mijn] || state.teams[mijn].uid !== user.uid) return kiesTeam();

  if (teamBevestigen) {
    view('team-confirmation');
    el('team-confirm-avatar').textContent = state.teams[mijn].avatar || '⭐';
    el('team-confirm-name').textContent = state.teams[mijn].naam;
    el('team-confirm-continue').addEventListener('click', () => {
      teamBevestigen = false;
      getekend = '';
      teken();
    });
    return;
  }

  const sleutel = JSON.stringify([live?.qid, live?.open, live?.einde]);
  if (sleutel === getekend) return;
  getekend = sleutel;
  if (!live || !live.open) {
    view('team-wait');
    el('team-wait-avatar').textContent = state.teams[mijn].avatar || '⭐';
    el('team-wait-name').textContent = state.teams[mijn].naam;
    return;
  }
  view('team-question');
  el('team-value').textContent = `Deze vraag is ${waardeVan(live)} ${waardeVan(live) === 1 ? 'punt' : 'punten'}`;
  el('team-question-text').textContent = live.vraag;
  const options = el('team-options');
  const form = el('answer-form');
  if (live.opties) {
    options.innerHTML = live.opties.map(option => `<button data-antwoord="${esc(option)}">${esc(option)}</button>`).join('');
    options.querySelectorAll('[data-antwoord]').forEach(button => button.addEventListener('click', () => stuur(button.dataset.antwoord)));
    form.hidden = true;
  } else {
    form.hidden = false;
    form.addEventListener('submit', event => {
      event.preventDefault();
      stuur(el('answer').value.trim());
    });
  }
  function stuur(antwoord) {
    db.ref(`antwoorden/${live.qid}/${mijn}`).set(antwoord)
      .then(() => el('answer-status').textContent = `Verstuurd: ${antwoord} (wijzigen kan tot de tijd om is)`)
      .catch(() => el('answer-status').textContent = 'Te laat of geen verbinding.');
  }
}

function kiesTeam() {
  if (getekend === 'kies') {
    updateAvatarAvailability();
    return;
  }
  getekend = 'kies';
  view('team-choice');
  updateAvatarAvailability();
  el('team-form').addEventListener('submit', event => {
    event.preventDefault();
    const form = el('team-form');
    const keuze = form.querySelector('input[name="avatar"]:checked');
    const naam = el('team-name').value.trim();
    if (!naam) return;
    if (!keuze || keuze.disabled || state.teams[keuze.value]) {
      updateAvatarAvailability();
      return;
    }
    const bestaand = Object.entries(state.teams).find(([, team]) => team.uid === auth.currentUser.uid);
    if (bestaand) {
      mijn = bestaand[0];
      localStorage.setItem('team', mijn);
      teamBevestigen = true;
      getekend = '';
      teken();
      return;
    }
    const team = keuze.value, avatar = keuze.value;
    el('team-submit').disabled = true;
    db.ref(`teams/${team}`).set({ naam, avatar, uid: auth.currentUser.uid })
      .then(() => {
        state.teams[team] = { naam, avatar, uid: auth.currentUser.uid };
        mijn = team;
        localStorage.setItem('team', team);
        teamBevestigen = true;
        getekend = '';
        teken();
      })
      .catch(error => {
        updateAvatarAvailability();
        alert('Team aanmelden is niet gelukt: ' + error.message);
      });
  });
}

function updateAvatarAvailability() {
  const form = el('team-form');
  if (!form) return;
  const avatars = [...form.querySelectorAll('input[name="avatar"]')];
  const gebruikteAvatars = new Set(Object.entries(state.teams).map(([id, team]) => team.avatar || id));
  const beschikbaar = avatars.filter(avatar => !gebruikteAvatars.has(avatar.value));
  avatars.forEach(avatar => {
    avatar.disabled = Boolean(state.teams[avatar.value]);
    if (avatar.disabled) avatar.checked = false;
  });
  if (!avatars.some(avatar => avatar.checked) && beschikbaar.length) beschikbaar[0].checked = true;
  el('avatar-status').textContent = beschikbaar.length
    ? `${beschikbaar.length} avatar${beschikbaar.length === 1 ? '' : 's'} beschikbaar. Elke avatar is één teamplek.`
    : 'Alle teamplekken zijn bezet.';
  el('team-submit').disabled = beschikbaar.length === 0;
}

function scherm(live) {
  if (!live) {
    view('screen-home');
    el('join-url').textContent = location.origin + location.pathname;
    maakTeamStrip(el('home-teams'));
    new QRCode(el('qr'), { text: location.origin + location.pathname, width: 260, height: 260 });
  } else if (live.stand) {
    view('screen-scores');
    maakStand(el('standings'));
  } else {
    view('screen-question');
    const aantalAntwoorden = Object.keys(state.antwoorden[live.qid] || {}).length;
    el('screen-round').textContent = live.ronde;
    el('screen-value').textContent = `${waardeVan(live)} ${waardeVan(live) === 1 ? 'punt' : 'punten'}`;
    el('screen-question-text').textContent = live.vraag;
    el('screen-options').innerHTML = (live.opties || []).map(option => `<h2>${esc(option)}</h2>`).join('');
    el('answer-count').textContent = `Antwoorden binnen: ${aantalAntwoorden} ${aantalAntwoorden === 1 ? 'team' : 'teams'}`;
    maakTeamStrip(el('screen-teams'), Object.keys(state.antwoorden[live.qid] || {}));
    el('screen-answer').textContent = live.antwoord ? `Antwoord: ${live.antwoord}` : '';
  }
}

const norm = text => String(text).toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '');
function afstand(a, b) {
  let rij = [...Array(b.length + 1).keys()];
  for (let i = 1; i <= a.length; i++) {
    const volgend = [i];
    for (let j = 1; j <= b.length; j++) volgend[j] = Math.min(volgend[j - 1] + 1, rij[j] + 1, rij[j - 1] + (a[i - 1] !== b[j - 1]));
    rij = volgend;
  }
  return rij[b.length];
}
const goed = (antwoord, lijst) => lijst.some(juist => {
  const a = norm(antwoord), b = norm(juist);
  return a === b || (!/\d/.test(b) && b.length > 3 && afstand(a, b) <= (b.length > 7 ? 2 : 1));
});
const getal = text => parseFloat(String(text).replace(/[^\d,-]/g, '').replace(',', '.'));

function sluit() {
  const live = state.live, vraag = state.vragen[Number(live.qid.slice(1))];
  const antwoorden = Object.entries(state.antwoorden[live.qid] || {}), punten = {};
  const updates = [db.ref('live/open').set(false)];
  if (!vraag.open) {
    if (vraag.schat) {
      const verschillen = antwoorden.map(([team, antwoord]) => [team, Math.abs(getal(antwoord) - getal(vraag.antwoord[0]))]).filter(x => !isNaN(x[1]));
      const beste = Math.min(...verschillen.map(x => x[1]));
      verschillen.forEach(([team, verschil]) => punten[team] = verschil === beste ? vraag.punten : 0);
    } else antwoorden.forEach(([team, antwoord]) => punten[team] = goed(antwoord, vraag.antwoord) ? vraag.punten : 0);
    updates.push(db.ref('punten/' + live.qid).set(punten));
  }
  Promise.all(updates).catch(fout);
}

function host() {
  const live = state.live;
  const index = live ? Number(live.qid.slice(1)) : -1;
  const vraag = live ? state.vragen[index] : null;
  view('host');
  const advance = el('advance');
  advance.textContent = live ? 'Volgende vraag' : 'Start quiz';
  if (avatarMigratieActief) advance.textContent = 'Teams klaarmaken…';
  if (avatarMigratieMislukt) advance.textContent = 'Herlaad na het bijwerken van Firebase-regels';
  advance.disabled = Boolean(live?.open) || index >= state.vragen.length - 1 || avatarMigratieActief || avatarMigratieMislukt;
  advance.addEventListener('click', () => openVraag(index + 1));
  el('close-question').disabled = !live?.open;
  el('close-question').addEventListener('click', sluit);
  el('show-answer').disabled = !live || live.open;
  el('show-answer').addEventListener('click', () => {
    if (vraag) db.ref('live/antwoord').set(vraag.antwoord[0]).catch(fout);
  });
  el('toggle-stand').addEventListener('click', () => {
    if (live) db.ref('live/stand').set(!live.stand).catch(fout);
  });
  el('reset-quiz').addEventListener('click', () => {
    if (confirm('Alle teams, antwoorden en punten wissen?')) {
      Promise.all(['live', 'teams', 'antwoorden', 'punten'].map(path => db.ref(path).remove())).catch(fout);
    }
  });
  el('host-progress').textContent = live ? `Vraag ${index + 1} van ${state.vragen.length}` : `${state.vragen.length} vragen klaar`;
  el('host-value').textContent = vraag ? `Deze vraag is ${vraag.punten} ${vraag.punten === 1 ? 'punt' : 'punten'}` : '';
  el('correct-answer').textContent = vraag ? `Goede antwoord: ${vraag.antwoord.join(' / ')}` : '';
  const scoringHelp = el('host-scoring-help');
  scoringHelp.hidden = !vraag?.open;
  scoringHelp.textContent = vraag?.open
    ? live.open
      ? 'Sluit eerst de vraag; daarna kun je per team punten toekennen.'
      : `Ken per team 0 t/m ${vraag.punten} punten toe in de tabel.`
    : '';
  const rows = state.antwoorden[live?.qid] || {};
  el('host-answers').innerHTML = Object.entries(rows).map(([team, antwoord]) => {
    const score = state.punten[live.qid]?.[team];
    const gegevens = state.teams[team];
    const teamNaam = gegevens?.naam || team;
    const puntenCel = vraag.open
      ? `<select data-punt="${esc(team)}" aria-label="Punten voor ${esc(teamNaam)}" ${live.open ? 'disabled' : ''}>
          <option value="" disabled ${score == null ? 'selected' : ''}>${live.open ? 'Wacht tot sluiten' : 'Nakijken'}</option>
          ${Array.from({ length: vraag.punten + 1 }, (_, aantal) => `<option value="${aantal}" ${score === aantal ? 'selected' : ''}>${aantal} / ${vraag.punten}</option>`).join('')}
        </select>`
      : `${live.open ? 'Nog open' : score ?? 0} / ${vraag.punten}`;
    return `<tr><td><span class="host-team-identity"><span class="host-team-avatar" aria-hidden="true">${esc(gegevens?.avatar || '⭐')}</span>${esc(teamNaam)}</span></td><td>${esc(antwoord)}</td><td>${puntenCel}</td></tr>`;
  }).join('');
  el('host-answers').querySelectorAll('[data-punt]').forEach(button => {
    button.addEventListener('change', () => {
      const team = button.dataset.punt, ref = db.ref(`punten/${live.qid}/${team}`);
      ref.set(Number(button.value)).catch(fout);
    });
  });
}

async function migreerAvatarSleutels() {
  const oudeTeams = Object.entries(state.teams).filter(([team]) => /^t(?:[1-9]|1[0-2])$/.test(team));
  if (!oudeTeams.length) return;

  const avatarIds = new Set([...document.getElementById('team-choice').content.querySelectorAll('input[name="avatar"]')].map(input => input.value));
  const vertaling = new Map();
  for (const [oudId, team] of oudeTeams) {
    const avatar = team.avatar;
    if (!avatarIds.has(avatar)) throw new Error(`Team ${oudId} heeft geen geldige avatar.`);
    if (state.teams[avatar]) throw new Error(`Avatar ${avatar} is al als team opgeslagen.`);
    if ([...vertaling.values()].includes(avatar)) throw new Error(`Avatar ${avatar} komt bij meerdere teams voor.`);
    vertaling.set(oudId, avatar);
  }

  const updates = {};
  for (const [oudId, avatar] of vertaling) {
    updates[`teams/${avatar}`] = { ...state.teams[oudId], avatar };
    updates[`teams/${oudId}`] = null;
  }
  for (const [pad, antwoordenOfPunten] of [['antwoorden', state.antwoorden], ['punten', state.punten]]) {
    for (const [qid, records] of Object.entries(antwoordenOfPunten)) {
      if (!records || typeof records !== 'object') continue;
      for (const [oudId, avatar] of vertaling) {
        if (!Object.prototype.hasOwnProperty.call(records, oudId)) continue;
        if (Object.prototype.hasOwnProperty.call(records, avatar)) {
          throw new Error(`Er bestaat al een ${pad}-record voor avatar ${avatar} bij ${qid}.`);
        }
        updates[`${pad}/${qid}/${avatar}`] = records[oudId];
        updates[`${pad}/${qid}/${oudId}`] = null;
      }
    }
  }

  await db.ref().update(updates);
  for (const [oudId, avatar] of vertaling) {
    state.teams[avatar] = updates[`teams/${avatar}`];
    delete state.teams[oudId];
  }
  for (const recordsByQuestion of [state.antwoorden, state.punten]) {
    for (const records of Object.values(recordsByQuestion)) {
      if (!records || typeof records !== 'object') continue;
      for (const [oudId, avatar] of vertaling) {
        if (!Object.prototype.hasOwnProperty.call(records, oudId)) continue;
        records[avatar] = records[oudId];
        delete records[oudId];
      }
    }
  }
}

function openVraag(index) {
  const vraag = state.vragen[index];
  if (!vraag) return;
  db.ref('live').set({
    qid: 'q' + index,
    ronde: vraag.ronde,
    vraag: vraag.vraag,
    punten: vraag.punten,
    opties: vraag.opties || null,
    open: true,
    einde: nu() + (vraag.tijd || 45) * 1000,
  }).catch(fout);
}

setInterval(() => {
  const maat = document.querySelector('.maat'), live = state.live;
  if (!maat || !live) return;
  const rest = live.open ? Math.max(0, live.einde - nu()) : 0;
  maat.style.setProperty('--resterend', `${Math.min(1, rest / 45000) * 100}%`);
  if (rol === 'team' && !rest) app.querySelectorAll('button,#answer').forEach(element => element.disabled = true);
}, 200);
