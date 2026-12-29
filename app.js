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
let offset = 0, mijn = localStorage.getItem('team'), gestart = false, getekend = '', teamsGeladen = false;
let avatarMigratieGestart = false, avatarMigratieActief = false, avatarMigratieMislukt = false;
let musicPlayer = null, musicQid = null;
let ownListRef = null, ownListHandler = null, ownListQid = null, ownListNames = [];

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
    const volgende = s.val() || (key === 'live' ? null : {});
    if (key === 'live' && musicPlayer && (
      volgende?.qid !== musicQid || (volgende?.buzzer && state.live?.qid === volgende.qid && !state.live?.buzzer)
    )) stopMusic();
    state[key] = volgende;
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
  const teams = Object.entries(state.teams)
    .map(([id, gegevens]) => ({ id, gegevens, score: totaal(id) }))
    .sort((a, b) => b.score - a.score || a.gegevens.naam.localeCompare(b.gegevens.naam, 'nl'));
  const kaart = ({ gegevens, score }) =>
    `<article class="team-score-card"><span class="team-avatar" aria-hidden="true">${esc(gegevens.avatar || '⭐')}</span><h2>${esc(gegevens.naam)}</h2><p class="team-score">${score} ${score === 1 ? 'punt' : 'punten'}</p></article>`;
  const podium = [
    { team: teams[1], plaats: 2, medaille: '🥈' },
    { team: teams[0], plaats: 1, medaille: '🥇' },
    { team: teams[2], plaats: 3, medaille: '🥉' },
  ].filter(item => item.team);
  const overigeTeams = teams.slice(3);

  container.innerHTML = `<div class="standings">
    <div class="standings-podium">${podium.map(({ team, plaats, medaille }) =>
      `<div class="podium-place podium-place-${plaats}"><p class="podium-label">${medaille} ${plaats}e plaats</p>${kaart(team)}</div>`
    ).join('')}</div>
    <div class="team-score-grid">${overigeTeams.map(team => kaart(team)).join('')}</div>
  </div>`;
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
  if (!live?.lijst && ownListRef) stopListSubscription();

  const sleutel = JSON.stringify([live?.qid, live?.open, live?.einde, live?.buzzer]);
  if (sleutel === getekend) return;
  getekend = sleutel;
  if (!live || !live.open) {
    if (ownListRef) stopListSubscription();
    view('team-wait');
    el('team-wait-avatar').textContent = state.teams[mijn].avatar || '⭐';
    el('team-wait-name').textContent = state.teams[mijn].naam;
    return;
  }
  view('team-question');
  el('team-value').textContent = `Deze vraag is ${waardeVan(live)} ${waardeVan(live) === 1 ? 'punt' : 'punten'}`;
  el('team-question-text').textContent = live.vraag;
  el('team-timer').hidden = Boolean(live.buzzerVraag);
  const options = el('team-options');
  const form = el('answer-form');
  const buzzer = el('team-buzzer');
  const answerInput = el('answer');
  buzzer.hidden = !live.buzzerVraag;
  options.hidden = Boolean(live.buzzerVraag || live.lijst);
  answerInput.hidden = Boolean(live.buzzerVraag || live.lijst);
  answerInput.required = !answerInput.hidden;
  if (live.buzzerVraag) {
    if (!live.buzzer) {
      if (live.buzzered?.[mijn]) {
        buzzer.innerHTML = '<p role="status">Jullie hebben al gebuzzerd. Wacht op de volgende vraag.</p>';
      } else {
        buzzer.innerHTML = '<button type="button" id="buzz-in">BUZZER!</button><p id="buzzer-status" role="status"></p>';
        el('buzz-in').addEventListener('click', () => {
          el('buzz-in').disabled = true;
          db.ref('live/buzzer').transaction(current => current || mijn).then(result => {
            if (!result.committed && el('buzzer-status')) el('buzzer-status').textContent = 'Een ander team was eerder, of de vraag is gesloten.';
          }).catch(fout);
        });
      }
      form.hidden = true;
    } else if (live.buzzer === mijn) {
      buzzer.innerHTML = '<p class="buzzer-winner" role="status">Jullie waren als eerste! Roep jullie antwoord hardop.</p>';
      form.hidden = true;
    } else {
      buzzer.innerHTML = `<p role="status">${esc(state.teams[live.buzzer]?.naam || 'Een ander team')} was als eerste. Geef de ruimte aan het team.</p>`;
      form.hidden = true;
    }
  } else if (live.lijst) {
    buzzer.hidden = true;
    const items = el('list-answer-items');
    const editor = el('list-answer-editor');
    editor.hidden = false;
    const nameInput = el('list-name-input');
    const sendButton = el('list-send-name');
    const status = el('list-entry-status');
    let listSendPending = false;
    function updateSendAvailability() {
      sendButton.disabled = listSendPending || !state.live?.open ||
        (state.live.einde != null && state.live.einde <= nu());
    }
    el('answer-submit').hidden = true;
    updateSendAvailability();
    form.hidden = false;
    form.addEventListener('submit', event => event.preventDefault());
    nameInput.addEventListener('keydown', event => {
      if (event.key === 'Enter') {
        event.preventDefault();
        sendButton.click();
      }
    });
    function renderSubmittedNames() {
      items.replaceChildren();
      ownListNames.forEach(name => {
        const row = document.createElement('li');
        row.className = 'list-answer-row';
        const label = document.createElement('span');
        label.textContent = name;
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.textContent = 'Verwijder';
        remove.setAttribute('aria-label', `Verwijder ${name}`);
        remove.addEventListener('click', () => {
          if (!ownListRef) return;
          remove.disabled = true;
          status.textContent = `Verwijderen: ${name}…`;
          ownListRef.transaction(current => {
            const names = storedListNames(current).filter(stored => norm(stored) !== norm(name));
            return names.length ? names.join(', ') : null;
          }).then(result => {
            ownListNames = storedListNames(result.snapshot.val());
            status.textContent = `Verwijderd: ${name}`;
            renderSubmittedNames();
          }).catch(error => {
            status.textContent = `Verwijderen mislukt: ${error.message}`;
            remove.disabled = false;
          });
        });
        row.append(label, remove);
        items.append(row);
      });
    }
    sendButton.addEventListener('click', () => {
      const name = nameInput.value.trim();
      if (!name) {
        status.textContent = 'Vul eerst een naam in.';
        nameInput.focus();
        return;
      }
      if (/[,\n;]/.test(name)) {
        status.textContent = 'Verstuur elke naam apart.';
        nameInput.focus();
        return;
      }
      if (!ownListRef) {
        status.textContent = 'De lijstvraag is niet meer actief.';
        return;
      }
      if (ownListNames.some(stored => norm(stored) === norm(name))) {
        status.textContent = 'Deze naam is al verstuurd.';
        return;
      }
      listSendPending = true;
      updateSendAvailability();
      status.textContent = `Versturen: ${name}…`;
      ownListRef.transaction(current => {
        const names = storedListNames(current);
        if (!names.some(stored => norm(stored) === norm(name))) names.push(name);
        return names.join(', ');
      }).then(result => {
        ownListNames = storedListNames(result.snapshot.val());
        if (!ownListNames.some(stored => norm(stored) === norm(name))) {
          throw new Error('De naam is niet opgeslagen.');
        }
        nameInput.value = '';
        status.textContent = `Verstuurd: ${name}`;
        renderSubmittedNames();
        nameInput.focus();
      }).catch(error => {
        status.textContent = `Versturen mislukt: ${error.message}`;
      }).finally(() => {
        listSendPending = false;
        updateSendAvailability();
      });
    });
    if (ownListQid !== live.qid) {
      if (ownListRef) stopListSubscription();
      ownListQid = live.qid;
      ownListNames = [];
      ownListRef = db.ref(`antwoorden/${live.qid}/${mijn}`);
      ownListHandler = snapshot => {
        ownListNames = storedListNames(snapshot.val());
        updateSendAvailability();
        renderSubmittedNames();
      };
      ownListRef.on('value', ownListHandler, error => {
        status.textContent = `Lijst laden mislukt: ${error.message}`;
        fout(error);
      });
    }
  } else if (live.opties) {
    buzzer.hidden = true;
    options.innerHTML = live.opties.map(option => `<button data-antwoord="${esc(option)}">${esc(option)}</button>`).join('');
    options.querySelectorAll('[data-antwoord]').forEach(button => button.addEventListener('click', () => stuur(button.dataset.antwoord)));
    form.hidden = true;
  } else {
    buzzer.hidden = true;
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
        getekend = '';
        teken();
      })
      .catch(error => {
        updateAvatarAvailability();
        alert('Team aanmelden is niet gelukt: ' + error.message);
      });
  });
}

function storedListNames(value) {
  return typeof value === 'string'
    ? value.split(/[,\n;]/).map(name => name.trim()).filter(Boolean)
    : [];
}

function stopListSubscription() {
  if (ownListRef && ownListHandler) ownListRef.off('value', ownListHandler);
  ownListRef = null;
  ownListHandler = null;
  ownListQid = null;
  ownListNames = [];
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
    const buzzer = el('screen-buzzer');
    const buzzerTeam = state.teams[live.buzzer];
    buzzer.hidden = !live.buzzerVraag || !live.buzzer;
    el('screen-buzzer-avatar').textContent = buzzerTeam?.avatar || '⭐';
    el('screen-buzzer-message').textContent = live.buzzer
      ? `${buzzerTeam?.naam || 'Een team'} heeft gebuzzerd!`
      : '';
    el('screen-timer').hidden = Boolean(live.buzzerVraag);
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

function scoreLijst(antwoord, vraag) {
  const namen = vraag.antwoord[0].split(',').map(naam => naam.trim()).filter(Boolean);
  const genoemd = String(antwoord).split(/[,\n;]/).map(naam => naam.trim()).filter(Boolean);
  const gebruikt = new Set();
  let goedGeteld = 0;
  for (const naam of genoemd) {
    const index = namen.findIndex((juist, i) => !gebruikt.has(i) && goed(naam, [juist]));
    if (index !== -1) {
      gebruikt.add(index);
      goedGeteld++;
    }
  }
  return Math.min(vraag.punten, Math.floor(goedGeteld / 3));
}

function sluit() {
  const live = state.live, vraag = state.vragen[Number(live.qid.slice(1))];
  const antwoorden = Object.entries(state.antwoorden[live.qid] || {}), punten = {};
  const updates = [db.ref('live').update({ open: false, antwoord: vraag.antwoord[0] })];
  if (!vraag.open && !vraag.buzzer) {
    if (vraag.schat) {
      const verschillen = antwoorden.map(([team, antwoord]) => [team, Math.abs(getal(antwoord) - getal(vraag.antwoord[0]))]).filter(x => !isNaN(x[1]));
      const beste = Math.min(...verschillen.map(x => x[1]));
      verschillen.forEach(([team, verschil]) => punten[team] = verschil === beste ? vraag.punten : 0);
    } else if (vraag.lijst) {
      antwoorden.forEach(([team, antwoord]) => punten[team] = scoreLijst(antwoord, vraag));
    } else {
      antwoorden.forEach(([team, antwoord]) => punten[team] = goed(antwoord, vraag.antwoord) ? vraag.punten : 0);
    }
    updates.push(db.ref('punten/' + live.qid).set(punten));
  }
  Promise.all(updates).catch(fout);
}

function host() {
  const live = state.live;
  const index = live ? Number(live.qid.slice(1)) : -1;
  const vraag = live ? state.vragen[index] : null;
  view('host');
  const music = el('host-music');
  music.hidden = !live?.link || Boolean(live.buzzer);
  if (live?.link && !live.buzzer) {
    if (musicPlayer && musicQid === live.qid) {
      music.append(musicPlayer, maakStopMuziekKnop());
    } else {
      const play = document.createElement('button');
      play.type = 'button';
      play.textContent = 'Speel muziek af';
      play.addEventListener('click', () => startMusic(live.link, live.qid, music));
      music.replaceChildren(play);
    }
  }
  const advance = el('advance');
  advance.textContent = live ? 'Volgende vraag' : 'Start quiz';
  if (avatarMigratieActief) advance.textContent = 'Teams klaarmaken…';
  if (avatarMigratieMislukt) advance.textContent = 'Herlaad na het bijwerken van Firebase-regels';
  advance.disabled = Boolean(live?.open) || index >= state.vragen.length - 1 || avatarMigratieActief || avatarMigratieMislukt;
  advance.addEventListener('click', () => openVraag(index + 1));
  el('close-question').disabled = !live?.open;
  el('close-question').addEventListener('click', sluit);
  const resetBuzzer = el('reset-buzzer');
  resetBuzzer.hidden = !vraag?.buzzer || !live?.open || !live?.buzzer;
  resetBuzzer.addEventListener('click', () => {
    if (!live?.buzzer || !live.open) return;
    resetBuzzer.disabled = true;
    db.ref('live').transaction(current => {
      if (!current || !current.open || current.qid !== live.qid || current.buzzer !== live.buzzer) return;
      current.buzzered = current.buzzered || {};
      current.buzzered[live.buzzer] = true;
      current.buzzer = null;
      return current;
    }).then(result => {
      if (!result.committed) el('host-scoring-help').textContent = 'De buzzer kon niet worden gereset; controleer de huidige vraag.';
    }).catch(fout).finally(() => {
      if (el('reset-buzzer')) el('reset-buzzer').disabled = false;
    });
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
  const handmatigNakijken = Boolean(vraag?.open || vraag?.buzzer);
  scoringHelp.hidden = !handmatigNakijken;
  scoringHelp.textContent = handmatigNakijken
    ? live.open
      ? vraag.buzzer
        ? 'Luister naar het mondelinge antwoord. Reset de buzzer bij een fout antwoord; dat team kan niet opnieuw buzzeren. Sluit de vraag als je klaar bent.'
        : 'Sluit eerst de vraag; daarna kun je per team punten toekennen.'
      : `Ken per team 0 t/m ${vraag.punten} punten toe in de tabel.`
    : '';
  const rows = { ...(state.antwoorden[live?.qid] || {}) };
  if (vraag?.buzzer && live.buzzer) rows[live.buzzer] = 'Antwoord wordt mondeling gegeven';
  el('host-answers').innerHTML = Object.entries(rows).map(([team, antwoord]) => {
    const score = state.punten[live.qid]?.[team];
    const gegevens = state.teams[team];
    const teamNaam = gegevens?.naam || team;
    const puntenCel = handmatigNakijken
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
    lijst: Boolean(vraag.lijst),
    buzzerVraag: Boolean(vraag.buzzer),
    link: vraag.link || null,
    open: true,
    einde: vraag.buzzer ? null : nu() + (vraag.tijd || 45) * 1000,
  }).catch(fout);
}

function startMusic(link, qid, container) {
  let url;
  try {
    url = new URL(link, location.href);
  } catch {
    container.textContent = 'De muzieklink is ongeldig.';
    return;
  }
  if (!['http:', 'https:'].includes(url.protocol)) {
    container.textContent = 'Gebruik een http- of https-link voor de muziek.';
    return;
  }

  stopMusic();
  musicQid = qid;
  const extensie = url.pathname.toLowerCase().match(/\.([^.\/]+)$/)?.[1];
  if (extensie === 'mp3' || extensie === 'mp4') {
    const speler = document.createElement(extensie === 'mp3' ? 'audio' : 'video');
    musicPlayer = speler;
    speler.controls = true;
    speler.preload = 'auto';
    if (extensie === 'mp4') speler.playsInline = true;
    speler.src = url.href;
    speler.addEventListener('error', () => {
      if (musicPlayer === speler) {
        container.insertAdjacentText('beforeend', ' Bestand kan niet worden afgespeeld; controleer de link en het formaat.');
      }
    });
  } else {
    const id = youtubeVideoId(url);
    if (!id) {
      musicQid = null;
      container.textContent = 'Gebruik een mp3- of mp4-bestand als muzieklink.';
      return;
    }
    musicPlayer = document.createElement('iframe');
    musicPlayer.title = 'Muziek voor de buzzer-vraag';
    musicPlayer.allow = 'autoplay; encrypted-media';
    musicPlayer.src = `https://www.youtube.com/embed/${id}?autoplay=1&controls=0&playsinline=1&rel=0`;
  }
  const muziekElement = musicPlayer;
  container.replaceChildren(muziekElement, maakStopMuziekKnop());
  if (muziekElement instanceof HTMLMediaElement) {
    muziekElement.play().catch(() => {
      if (musicPlayer === muziekElement) {
        container.insertAdjacentText('beforeend', ' Afspelen is geblokkeerd; gebruik de spelerknop.');
      }
    });
  }
}

function youtubeVideoId(url) {
  if (url.hostname === 'youtu.be') return url.pathname.slice(1).match(/^[\w-]{11}$/)?.[0] || null;
  if (!['youtube.com', 'www.youtube.com', 'm.youtube.com'].includes(url.hostname)) return null;
  const id = url.pathname === '/watch' ? url.searchParams.get('v') : url.pathname.match(/^\/embed\/([\w-]{11})$/)?.[1];
  return id && /^[\w-]{11}$/.test(id) ? id : null;
}

function maakStopMuziekKnop() {
  const stop = document.createElement('button');
  stop.type = 'button';
  stop.textContent = 'Stop muziek';
  stop.addEventListener('click', () => {
    stopMusic();
    teken();
  });
  return stop;
}

function stopMusic() {
  if (!musicPlayer) return;
  if (musicPlayer instanceof HTMLMediaElement) {
    musicPlayer.pause();
    musicPlayer.removeAttribute('src');
    musicPlayer.load();
  } else {
    musicPlayer.contentWindow?.postMessage(JSON.stringify({
      event: 'command',
      func: 'stopVideo',
      args: [],
    }), 'https://www.youtube.com');
  }
  musicPlayer.remove();
  musicPlayer = null;
  musicQid = null;
}

setInterval(() => {
  const maat = document.querySelector('.maat'), live = state.live;
  if (!maat || !live || live.buzzerVraag) return;
  const rest = live.open ? Math.max(0, live.einde - nu()) : 0;
  maat.style.setProperty('--resterend', `${Math.min(1, rest / 45000) * 100}%`);
  if (rol === 'team' && !rest) app.querySelectorAll('button,input').forEach(element => element.disabled = true);
}, 200);
