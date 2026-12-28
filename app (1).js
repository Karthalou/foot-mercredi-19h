// =====================================================================
// Foot du mercredi — application (version Supabase)
// Lecture : tout le monde. Écriture : organisateurs connectés (table editors).
// =====================================================================
{
const CFG = window.FOOT_CONFIG || {};
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const clone = o => JSON.parse(JSON.stringify(o));
const pd = s => { const [y,m,d] = s.split('-').map(Number); return new Date(y, m-1, d); };
const fDate = (s, o={weekday:'short',day:'numeric',month:'short',year:'numeric'}) => s ? pd(s).toLocaleDateString('fr-FR', o) : '';
const fShort = s => fDate(s,{day:'2-digit',month:'2-digit'});
const pct = x => isFinite(x) ? Math.round(x*100) + ' %' : '–';
const dec = x => isFinite(x) ? x.toLocaleString('fr-FR',{minimumFractionDigits:2,maximumFractionDigits:2}) : '–';
const iso = d => d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
const lastWed = () => { const d = new Date(); d.setDate(d.getDate() - ((d.getDay() - 3 + 7) % 7)); return iso(d); };

/* ---------- connexion à Supabase ---------- */
const configured = CFG.SUPABASE_URL && !/VOTRE/.test(CFG.SUPABASE_URL + CFG.SUPABASE_KEY);
// Tolère une adresse copiée avec /rest/v1/ à la fin : seule la racine du projet est attendue
const BASE_URL = String(CFG.SUPABASE_URL || '').trim().replace(/\/(rest|auth)\/v1\/?.*$/, '').replace(/\/+$/, '');
const sb = configured && window.supabase ? window.supabase.createClient(BASE_URL, String(CFG.SUPABASE_KEY).trim()) : null;

let DATA = {players: [], matches: []};
let USER = null, EDITOR = false, LOADED = false, ERR = '';

// Lit les 3 tables et les remet au format utilisé par les calculs :
// {players:[{id,name}], matches:[{id,date,P:[],A:[],B:[],goals:{},xA,xB,bibs}]}
async function load() {
  if (!sb) { ERR = configured ? 'La bibliothèque Supabase ne s\'est pas chargée.' : 'config.js n\'est pas encore rempli (URL et clé Supabase).'; LOADED = true; return; }
  const [p, m, mp] = await Promise.all([
    sb.from('players').select('id,name').order('name'),
    sb.from('matches').select('id,date,extra_a,extra_b,bibs_player_id').order('date'),
    sb.from('match_players').select('match_id,player_id,team,goals')
  ]);
  const e = p.error || m.error || mp.error;
  if (e) { ERR = 'Lecture impossible : ' + e.message; LOADED = true; return; }
  const byId = {};
  const matches = m.data.map(r => byId[r.id] = {id:r.id, date:r.date, P:[], A:[], B:[], goals:{}, xA:r.extra_a, xB:r.extra_b, bibs:r.bibs_player_id || ''});
  mp.data.forEach(r => { const x = byId[r.match_id]; if (!x) return; x[r.team].push(r.player_id); if (r.goals) x.goals[r.player_id] = r.goals; });
  DATA = {players: p.data, matches};
  ERR = ''; LOADED = true;
}
async function checkEditor() {
  if (!sb || !USER) { EDITOR = false; return; }
  const {data, error} = await sb.rpc('is_editor');
  EDITOR = !error && data === true;
}

/* ---------- calculs (identiques à la version précédente) ---------- */
const nameOf = id => DATA.players.find(p => p.id === id)?.name ?? '?';
const played = m => (m.A||[]).length > 0 && (m.B||[]).length > 0;
const score = m => { const g = m.goals || {}; const s = t => (m[t]||[]).reduce((a,id) => a + (g[id]||0), 0) + (+m['x'+t] || 0); return {A: s('A'), B: s('B')}; };
const resultFor = (m, id) => {
  const t = (m.A||[]).includes(id) ? 'A' : (m.B||[]).includes(id) ? 'B' : null;
  if (!t || !played(m)) return null;
  const s = score(m), o = t === 'A' ? 'B' : 'A';
  return {team: t, r: s[t] > s[o] ? 'W' : s[t] < s[o] ? 'L' : 'D', goals: (m.goals||{})[id] || 0};
};
const sorted = () => [...DATA.matches].sort((a,b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
const playedMatches = () => sorted().filter(played);
function stats() {
  const ms = playedMatches();
  return DATA.players.map(p => {
    const s = {id:p.id, name:p.name, mj:0, v:0, n:0, d:0, buts:0, lav: DATA.matches.filter(m => m.bibs === p.id).length};
    ms.forEach(m => { const r = resultFor(m, p.id); if (!r) return; s.mj++; s.buts += r.goals; s[r.r === 'W' ? 'v' : r.r === 'L' ? 'd' : 'n']++; });
    s.pct = s.mj ? s.v / s.mj : NaN; s.moy = s.mj ? s.buts / s.mj : NaN;
    return s;
  });
}

/* ---------- vues de consultation ---------- */
let VIEW = 'classement', SORT = {k:'pct', dir:-1}, PLAYER = null, DRAFT = null, MSG = '', ARMED = false, BUSY = false, SENT = '';

function scoreboard(m) {
  if (!m) return `<div class="board"><div class="ring"></div><p class="bdate">Aucun match saisi pour l'instant</p><div class="score"><div class="side"><h3>Équipe A</h3></div><div class="num">–</div><div class="side"><h3>Équipe B</h3></div></div></div>`;
  const s = score(m), g = m.goals || {};
  const side = t => `<div class="side"><h3>Équipe ${t}</h3><div class="num">${s[t]}</div><ul>${(m[t]||[]).map(id => `<li>${esc(nameOf(id))}${g[id] ? ` <b>· ${'⚽'.repeat(Math.min(g[id],4))}${g[id]>4?' ×'+g[id]:''}</b>` : ''}</li>`).join('')}${+m['x'+t] ? `<li class="muted">+${+m['x'+t]} non attribué${+m['x'+t]>1?'s':''}</li>` : ''}</ul></div>`;
  return `<div class="board"><div class="ring"></div><p class="bdate">Dernier match · ${esc(fDate(m.date,{weekday:'long',day:'numeric',month:'long',year:'numeric'}))}</p><div class="score">${side('A')}<div class="vs">–</div>${side('B')}</div>${m.bibs ? `<p class="bdate" style="margin:10px 0 0">Dossards lavés par ${esc(nameOf(m.bibs))}</p>` : ''}</div>`;
}

function vClassement() {
  const ms = playedMatches(), st = stats(), act = st.filter(s => s.mj);
  const goals = ms.reduce((a,m) => { const s = score(m); return a + s.A + s.B; }, 0);
  const min = ms.length >= 3 ? 3 : 1;
  const top = [...act].sort((a,b) => b.buts - a.buts || a.mj - b.mj)[0];
  const best = act.filter(s => s.mj >= min).sort((a,b) => b.pct - a.pct || b.mj - a.mj)[0];
  const k = SORT.k, dir = SORT.dir;
  const rows = [...st].sort((a,b) => {
    if (!a.mj !== !b.mj) return a.mj ? -1 : 1;
    const x = a[k], y = b[k];
    if (k === 'name') return x.localeCompare(y,'fr') * dir;
    return ((isNaN(x)?-1:x) - (isNaN(y)?-1:y)) * dir || b.mj - a.mj || b.buts - a.buts;
  });
  const maxB = Math.max(1, ...st.map(s => s.buts));
  const th = (key, lab) => `<th><button class="sort" data-sort="${key}" ${k===key?`aria-sort="${dir<0?'descending':'ascending'}"`:''}>${lab}${k===key?(dir<0?' ↓':' ↑'):''}</button></th>`;
  const L = st.filter(s => s.lav).sort((a,b) => b.lav - a.lav || a.name.localeCompare(b.name,'fr')), mx = Math.max(1, ...st.map(s => s.lav));
  const nxt = act.slice().sort((a,b) => (a.lav/a.mj) - (b.lav/b.mj) || b.mj - a.mj)[0];
  return `
  <section class="hero">${scoreboard(ms[ms.length-1])}
    <div class="kpis">
      <div class="kpi"><span>Matchs joués</span><b>${ms.length}</b><small>${ms.length ? 'depuis le ' + esc(fDate(ms[0].date,{day:'numeric',month:'long',year:'numeric'})) : 'en attente du premier'}</small></div>
      <div class="kpi"><span>Buts marqués</span><b>${goals}</b><small>${ms.length ? dec(goals/ms.length) + ' par match' : '–'}</small></div>
      <div class="kpi hl"><span>Meilleur buteur</span><b>${top && top.buts ? esc(top.name) : '–'}</b><small>${top && top.buts ? top.buts + ' but' + (top.buts>1?'s':'') + ' · ' + dec(top.moy) + ' / match' : 'aucun but pour l\'instant'}</small></div>
      <div class="kpi hl"><span>Meilleur % de victoire</span><b>${best ? esc(best.name) : '–'}</b><small>${best ? pct(best.pct) + ' sur ' + best.mj + ' match' + (best.mj>1?'s':'') : ''}${best && min>1 ? ' · min. 3 matchs' : ''}</small></div>
    </div>
  </section>
  <section class="card"><h2>Classement des joueurs</h2>
    <div class="scroll"><table class="stack"><thead><tr>${th('name','Joueur')}${th('mj','Matchs')}${th('v','V')}${th('n','N')}${th('d','D')}${th('pct','% victoire')}${th('buts','Buts')}${th('moy','Buts / match')}${th('lav','Dossards')}</tr></thead>
    <tbody>${rows.map(s => `<tr${s.mj?'':' class="muted"'}><td><a class="pl" href="#joueurs" data-player="${esc(s.id)}">${esc(s.name)}</a></td><td>${s.mj}</td><td>${s.v}</td><td>${s.n}</td><td>${s.d}</td><td>${pct(s.pct)}</td><td>${s.buts}<span class="bar" style="width:${Math.round(s.buts/maxB*48)}px"></span></td><td>${dec(s.moy)}</td><td>${s.lav}</td></tr>`).join('')}</tbody></table></div>
    <p class="note">Un nul ne compte pas comme une victoire. Les joueurs sans match apparaissent en fin de liste.</p>
  </section>
  <section class="card"><h2>Lavage des dossards</h2>
    ${L.length ? `<div class="wash">${L.map((s,i) => `<div class="wrow"><span>${i+1}. <a class="pl" href="#joueurs" data-player="${esc(s.id)}">${esc(s.name)}</a></span><span class="wbar"><i style="width:${Math.round(s.lav/mx*100)}%"></i></span><b>${s.lav}</b></div>`).join('')}</div>` : `<div class="empty">Personne n'a encore été noté pour les dossards.</div>`}
    ${nxt ? `<p class="note">Au tour de <b style="color:var(--acc)">${esc(nxt.name)}</b> : ${nxt.lav} lavage${nxt.lav>1?'s':''} pour ${nxt.mj} match${nxt.mj>1?'s':''} joué${nxt.mj>1?'s':''}, le plus faible ratio du groupe.</p>` : ''}
  </section>
  <section class="card"><h2>Match par match</h2>
    ${ms.length ? `<div class="scroll"><table class="grid"><thead><tr><th>Joueur</th>${ms.map(m => `<th>${esc(fShort(m.date))}</th>`).join('')}<th>Total</th><th>% V</th></tr></thead><tbody>
    ${act.slice().sort((a,b)=>b.buts-a.buts||b.pct-a.pct).map(s => `<tr><td><a class="pl" href="#joueurs" data-player="${esc(s.id)}">${esc(s.name)}</a></td>${ms.map(m => { const r = resultFor(m, s.id); return `<td>${r ? `<span class="c ${r.r}" title="${r.r==='W'?'Victoire':r.r==='L'?'Défaite':'Nul'}">${r.goals}</span>` : ''}</td>`; }).join('')}<td><b>${s.buts}</b></td><td>${pct(s.pct)}</td></tr>`).join('')}
    </tbody></table></div>
    <div class="legend"><span><i class="W"></i>Victoire</span><span><i class="D"></i>Nul</span><span><i class="L"></i>Défaite</span><span>Le chiffre = buts marqués ce soir-là</span></div>` : `<div class="empty">Le tableau croisé apparaîtra après le premier match saisi.</div>`}
  </section>`;
}

function matchCard(m) {
  const s = score(m), g = m.goals || {}, pres = m.P || [];
  const team = t => `<div class="team ${t.toLowerCase()}"><h4>Équipe ${t}</h4><ul>${(m[t]||[]).map(id => `<li>${esc(nameOf(id))}${g[id] ? ` <span class="ball">${g[id]} but${g[id]>1?'s':''}</span>` : ''}</li>`).join('')}${+m['x'+t] ? `<li class="muted">${+m['x'+t]} non attribué${+m['x'+t]>1?'s':''}</li>` : ''}</ul></div>`;
  return `<article class="card"><div class="mhead"><h3>${esc(fDate(m.date,{weekday:'long',day:'numeric',month:'long',year:'numeric'}))}</h3><span class="tag">${played(m) ? ((m.A.length+m.B.length) + ' joueurs') : 'Équipes à saisir'}</span></div>
  ${played(m) ? `<div class="match">${team('A')}<div class="mscore"><span style="color:var(--acc)">${s.A}</span> – <span style="color:var(--b)">${s.B}</span></div>${team('B')}</div>` : ''}
  ${m.bibs ? `<p class="note">Dossards lavés par <b style="color:var(--ink)">${esc(nameOf(m.bibs))}</b></p>` : ''}
  ${pres.length ? `<p class="note">${played(m)?'Aussi présents':'Inscrits'} : ${pres.map(id => esc(nameOf(id))).join(', ')}</p>` : ''}</article>`;
}
const vMatchs = () => { const ms = sorted().reverse(); return `<section><h2>Tous les matchs</h2>${ms.length ? `<div class="mlist">${ms.map(matchCard).join('')}</div>` : `<div class="empty">Aucun match pour l'instant.</div>`}</section>`; };

function vJoueurs() {
  const st = stats();
  if (!PLAYER || !DATA.players.some(p => p.id === PLAYER)) PLAYER = ([...st].sort((a,b)=>b.mj-a.mj||b.buts-a.buts)[0] || {}).id;
  const s = st.find(x => x.id === PLAYER);
  const hist = playedMatches().map(m => ({m, r: resultFor(m, PLAYER)})).filter(x => x.r);
  let v = 0, b = 0;
  const rows = hist.map((x,i) => { if (x.r.r === 'W') v++; b += x.r.goals; const sc = score(x.m), o = x.r.team==='A'?'B':'A'; return {date:x.m.date, team:x.r.team, sc:`${sc[x.r.team]} – ${sc[o]}`, r:x.r.r, g:x.r.goals, cp:v/(i+1), cb:b}; });
  return `<section class="card"><h2>Fiche joueur</h2>
    <div class="chips">${[...DATA.players].sort((a,b)=>a.name.localeCompare(b.name,'fr')).map(p => `<a href="#joueurs" data-player="${esc(p.id)}" aria-current="${p.id===PLAYER}">${esc(p.name)}</a>`).join('')}</div></section>
  ${s ? `<section><h2 style="font-size:44px">${esc(s.name)}</h2>
    <div class="pk">
      <div class="kpi"><span>Matchs joués</span><b>${s.mj}</b><small>${s.v} V · ${s.n} N · ${s.d} D</small></div>
      <div class="kpi hl"><span>% de victoire</span><b>${pct(s.pct)}</b><small>en cumulé</small></div>
      <div class="kpi hl"><span>Buts</span><b>${s.buts}</b><small>en cumulé</small></div>
      <div class="kpi"><span>Buts par match</span><b>${dec(s.moy)}</b><small>moyenne</small></div>
      <div class="kpi"><span>Dossards lavés</span><b>${s.lav}</b><small>${s.lav ? 'fois' : 'jamais pour l\'instant'}</small></div>
    </div></section>
  <section class="card"><h2>Forme</h2>${rows.length ? `<div class="form">${rows.map(r => `<span class="c ${r.r}" title="${esc(fShort(r.date))}">${r.g}</span>`).join('')}</div><div class="legend"><span><i class="W"></i>Victoire</span><span><i class="D"></i>Nul</span><span><i class="L"></i>Défaite</span><span>Le chiffre = buts du soir, du plus ancien au plus récent</span></div>` : `<div class="empty">Pas encore de match joué.</div>`}</section>
  ${rows.length ? `<section class="card"><h2>Historique</h2><div class="scroll"><table class="stack"><thead><tr><th>Date</th><th>Équipe</th><th>Score</th><th>Résultat</th><th>Buts</th><th>% V cumulé</th><th>Buts cumulés</th></tr></thead><tbody>
    ${rows.slice().reverse().map(r => `<tr><td>${esc(fDate(r.date))}</td><td>${r.team}</td><td>${r.sc}</td><td><span class="c ${r.r}" style="width:auto;padding:0 10px">${r.r==='W'?'Victoire':r.r==='L'?'Défaite':'Nul'}</span></td><td>${r.g}</td><td>${pct(r.cp)}</td><td>${r.cb}</td></tr>`).join('')}
  </tbody></table></div></section>` : ''}` : ''}`;
}

/* ---------- connexion des organisateurs ---------- */
function vConnexion() {
  if (USER) return `<section class="card" style="max-width:560px"><h2>Connecté</h2>
    <p>${esc(USER.email)}</p>
    <p class="note">${EDITOR ? 'Tu es organisateur : l\'onglet Saisie est disponible.' : 'Cette adresse n\'est pas dans la liste des organisateurs : la page reste en consultation.'}</p>
    <div class="row"><button id="logout">Se déconnecter</button></div></section>`;
  return `<section class="card" style="max-width:560px"><h2>Connexion organisateur</h2>
    <p class="note">Réservé aux organisateurs. Les autres participants n'ont pas besoin de se connecter.</p>
    <form id="loginf" style="display:grid;gap:10px">
      <input type="email" id="email" required placeholder="Adresse e-mail" aria-label="Adresse e-mail" autocomplete="username">
      <input type="password" id="pwd" required placeholder="Mot de passe" aria-label="Mot de passe" autocomplete="current-password">
      <button class="pri" ${BUSY?'disabled':''}>Se connecter</button></form>
    <p class="msg">${esc(SENT)}</p></section>`;
}

/* ---------- saisie (organisateurs) ---------- */
const blank = () => ({id:null, date:lastWed(), P:[], A:[], B:[], goals:{}, xA:0, xB:0, bibs:''});
const stateOf = (m,id) => m.A.includes(id) ? 'A' : m.B.includes(id) ? 'B' : m.P.includes(id) ? 'P' : 'X';
function vSaisie() {
  if (!EDITOR) return `<div class="empty">La saisie est réservée aux organisateurs. <a class="pl" href="#connexion">Se connecter</a></div>`;
  if (!DRAFT) DRAFT = blank();
  const m = DRAFT, s = score(m);
  const opts = `<option value="">+ Nouveau match</option>` + sorted().reverse().map(x => `<option value="${esc(x.id)}" ${x.id===m.id?'selected':''}>${esc(fDate(x.date))}${played(x)?` · ${score(x).A}–${score(x).B}`:' · à compléter'}</option>`).join('');
  const seg = id => { const st = stateOf(m,id); return `<div class="seg" role="group" aria-label="Statut">${[['X','—'],['P','Présent'],['A','A'],['B','B']].map(([k,l]) => `<button data-set="${k}" data-id="${esc(id)}" data-s="${k}" aria-pressed="${st===k}">${l}</button>`).join('')}</div>`; };
  const step = id => { const on = ['A','B'].includes(stateOf(m,id)); return `<div class="step" aria-disabled="${!on}"><button data-goal="-1" data-id="${esc(id)}" aria-label="Retirer un but">−</button><output>${m.goals[id]||0}</output><button data-goal="1" data-id="${esc(id)}" aria-label="Ajouter un but">+</button></div>`; };
  const ord = {A:0,B:1,P:2,X:3};
  const list = [...DATA.players].sort((a,b) => ord[stateOf(m,a.id)] - ord[stateOf(m,b.id)] || a.name.localeCompare(b.name,'fr'));
  const n = m.A.length + m.B.length + m.P.length;
  const inM = id => stateOf(m,id) !== 'X', ps = [...DATA.players].sort((a,b)=>a.name.localeCompare(b.name,'fr')), o = p => `<option value="${esc(p.id)}" ${m.bibs===p.id?'selected':''}>${esc(p.name)}</option>`;
  return `<section class="ed">
  <div class="card">
    <h2>Saisir un match</h2>
    <div class="row" style="margin-bottom:6px"><label class="row">Match <select id="pick">${opts}</select></label><label class="row">Date <input type="date" id="date" value="${esc(m.date)}"></label></div>
    <div class="sum"><span class="a">A&nbsp;${s.A}</span><span class="muted">–</span><span class="b">${s.B}&nbsp;B</span></div>
    <p class="note">Avant le match, marque les joueurs « Présent ». Après, place chacun en A ou B et ajoute ses buts. ${n} joueur${n>1?'s':''} · A : ${m.A.length} · B : ${m.B.length}</p>
    <div>${list.map(p => `<div class="prow"><span>${esc(p.name)}</span>${seg(p.id)}${step(p.id)}</div>`).join('')}</div>
    <div class="row" style="margin-top:14px"><span class="note">Buts non attribués (CSC, inconnu) :</span>
      ${['A','B'].map(t => `<span class="row">${t} <span class="step"><button data-x="${t}" data-d="-1" aria-label="Moins">−</button><output>${+m['x'+t]||0}</output><button data-x="${t}" data-d="1" aria-label="Plus">+</button></span></span>`).join('')}</div>
    <div class="row" style="margin-top:14px"><label class="row">Dossards lavés par <select id="bibs"><option value="">— personne —</option>${ps.some(p=>inM(p.id)) ? `<optgroup label="Présents ce soir">${ps.filter(p=>inM(p.id)).map(o).join('')}</optgroup>` : ''}<optgroup label="Autres joueurs">${ps.filter(p=>!inM(p.id)).map(o).join('')}</optgroup></select></label></div>
    <div class="row" style="margin-top:18px"><button id="save" class="pri" ${BUSY?'disabled':''}>Enregistrer le match</button>${m.id ? `<button id="del" class="dang">${ARMED ? 'Confirmer la suppression' : 'Supprimer ce match'}</button>` : ''}</div>
    <p class="msg" id="msg">${esc(MSG)}</p>
  </div>
  <div style="display:grid;gap:24px">
    <div class="card"><h2>Effectif</h2>
      <form id="addf" class="row"><input id="newp" placeholder="Nom du nouveau joueur" aria-label="Nom du nouveau joueur" style="flex:1"><button class="pri">Ajouter</button></form>
      <details style="margin-top:14px"><summary class="note" style="cursor:pointer">Renommer un joueur</summary>
      <div style="display:grid;gap:8px;margin-top:10px">${ps.map(p => `<input data-ren="${esc(p.id)}" value="${esc(p.name)}" aria-label="Nom">`).join('')}</div></details>
    </div>
    <div class="card"><h2>Sauvegarde</h2>
      <p class="note">L'offre gratuite de Supabase ne fait pas de sauvegarde automatique. Télécharge une copie de temps en temps.</p>
      <button id="export">Télécharger une sauvegarde (JSON)</button>
    </div>
  </div></section>`;
}
function setState(id, k) {
  const m = DRAFT; ['P','A','B'].forEach(t => m[t] = m[t].filter(x => x !== id));
  if (k !== 'X') m[k].push(id);
  if (k === 'X' || k === 'P') delete m.goals[id];
}
async function saveMatch() {
  const m = DRAFT;
  if (!m.A.length && !m.B.length && !m.P.length) { MSG = 'Sélectionne au moins un joueur.'; render(); return; }
  BUSY = true; MSG = 'Enregistrement…'; render();
  const players = [...m.A.map(id => ({player_id:id, team:'A', goals:m.goals[id]||0})), ...m.B.map(id => ({player_id:id, team:'B', goals:m.goals[id]||0})), ...m.P.map(id => ({player_id:id, team:'P', goals:0}))];
  const {data, error} = await sb.rpc('save_match', {p_id: m.id, p_date: m.date, p_extra_a: +m.xA||0, p_extra_b: +m.xB||0, p_bibs: m.bibs || null, p_players: players});
  BUSY = false;
  if (error) { MSG = 'Échec : ' + error.message; render(); return; }
  await load(); DRAFT = clone(DATA.matches.find(x => x.id === data) || blank()); MSG = 'Match enregistré. Il est visible par tous.'; render();
}
async function deleteMatch() {
  BUSY = true; render();
  const {error} = await sb.from('matches').delete().eq('id', DRAFT.id);
  BUSY = false;
  if (error) { MSG = 'Échec : ' + error.message; render(); return; }
  await load(); DRAFT = blank(); MSG = 'Match supprimé.'; render();
}
function exportJSON() {
  const blob = new Blob([JSON.stringify(DATA, null, 2)], {type:'application/json'});
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'foot-du-mercredi-' + iso(new Date()) + '.json';
  document.body.appendChild(a); a.click(); a.remove();
}

/* ---------- rendu et navigation ---------- */
const VIEWS = {classement: vClassement, matchs: vMatchs, joueurs: vJoueurs, saisie: vSaisie, connexion: vConnexion};
function render() {
  const nav = `<a href="#classement">Classement</a><a href="#matchs">Matchs</a><a href="#joueurs">Joueurs</a>${EDITOR ? '<a href="#saisie">Saisie</a>' : ''}<a href="#connexion">${USER ? 'Compte' : 'Connexion'}</a>`;
  $('#nav').innerHTML = nav;
  document.querySelectorAll('#nav a').forEach(a => a.getAttribute('href') === '#' + VIEW ? a.setAttribute('aria-current','page') : a.removeAttribute('aria-current'));
  if (!LOADED) { $('#root').innerHTML = '<p class="muted">Chargement…</p>'; return; }
  if (ERR) { $('#root').innerHTML = `<div class="empty">${esc(ERR)}</div>`; return; }
  $('#root').innerHTML = VIEWS[VIEW]();
  $('#foot').textContent = USER ? 'Connecté : ' + USER.email + (EDITOR ? ' (organisateur)' : '') : '';
}
function route() { const h = location.hash.slice(1); VIEW = VIEWS[h] ? h : 'classement'; render(); }

document.addEventListener('click', e => {
  const t = e.target.closest('button,a'); if (!t) return;
  if (t.dataset.player) { PLAYER = t.dataset.player; if (VIEW === 'joueurs') { e.preventDefault(); render(); scrollTo({top:0}); } return; }
  if (t.dataset.sort) { const k = t.dataset.sort; SORT = SORT.k === k ? {k, dir: -SORT.dir} : {k, dir: k === 'name' ? 1 : -1}; render(); return; }
  if (t.id === 'logout') { sb.auth.signOut(); return; }
  if (VIEW !== 'saisie' || !DRAFT || BUSY) return;
  const m = DRAFT;
  if (t.id !== 'del') ARMED = false;
  if (t.dataset.set) setState(t.dataset.id, t.dataset.set);
  else if (t.dataset.goal) { const id = t.dataset.id; m.goals[id] = Math.max(0, (m.goals[id]||0) + +t.dataset.goal); }
  else if (t.dataset.x) { const k = 'x' + t.dataset.x; m[k] = Math.max(0, (+m[k]||0) + +t.dataset.d); }
  else if (t.id === 'save') { saveMatch(); return; }
  else if (t.id === 'del') { if (!ARMED) ARMED = true; else { ARMED = false; deleteMatch(); return; } }
  else if (t.id === 'export') { exportJSON(); return; }
  else return;
  MSG = ''; const y = scrollY; render(); scrollTo({top:y});
});
document.addEventListener('change', async e => {
  const t = e.target;
  if (VIEW !== 'saisie' || !DRAFT) return;
  if (t.id === 'pick') { DRAFT = t.value ? clone(DATA.matches.find(x => x.id === t.value)) : blank(); ARMED = false; MSG = ''; render(); }
  else if (t.id === 'date' && t.value) { DRAFT.date = t.value; render(); }
  else if (t.id === 'bibs') { DRAFT.bibs = t.value; }
  else if (t.dataset.ren && t.value.trim()) {
    const {error} = await sb.from('players').update({name: t.value.trim()}).eq('id', t.dataset.ren);
    MSG = error ? 'Échec du renommage : ' + error.message : 'Joueur renommé.'; await load(); render();
  }
});
document.addEventListener('submit', async e => {
  e.preventDefault();
  if (e.target.id === 'loginf') {
    const email = $('#email').value.trim(), password = $('#pwd').value; if (!email || !password) return;
    BUSY = true; SENT = 'Connexion…'; render();
    const {error} = await sb.auth.signInWithPassword({email, password});
    BUSY = false;
    SENT = !error ? '' : /invalid login/i.test(error.message) ? 'E-mail ou mot de passe incorrect.' : 'Connexion impossible : ' + error.message;
    if (!error) location.hash = '#saisie';
    render();
  }
  if (e.target.id === 'addf') {
    const v = $('#newp').value.trim(); if (!v) return;
    const {error} = await sb.from('players').insert({name: v});
    MSG = error ? (error.code === '23505' ? 'Ce joueur existe déjà.' : 'Échec : ' + error.message) : v + ' ajouté à l\'effectif.';
    await load(); render();
  }
});
addEventListener('hashchange', route);

/* ---------- démarrage ---------- */
(async () => {
  route();
  if (sb) {
    // setTimeout : Supabase déconseille d'appeler la base directement dans ce rappel
    sb.auth.onAuthStateChange((_ev, session) => setTimeout(async () => {
      USER = session?.user ?? null; await checkEditor();
      if (!EDITOR && VIEW === 'saisie') location.hash = '#classement';
      render();
    }, 0));
    const {data} = await sb.auth.getSession(); USER = data.session?.user ?? null; await checkEditor();
  }
  await load(); route();
  document.addEventListener('visibilitychange', async () => { if (!document.hidden && VIEW !== 'saisie') { await load(); render(); } });
})();
}
