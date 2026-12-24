// Airport first: changing the start type never changes the selected airport.
import { icon } from './icons.js';
import { bestEnd } from './guidance.js';
import { missionsFor, missionFor, readScores, medal } from './missions.js';
import { RUNWAY_STARTS, AIR_STARTS, LENGTHS } from './starts.js';
const $ = (id) => document.getElementById(id);
const metres = (m) => Math.round(m).toLocaleString('en-US') + ' m';
const countries = {
  Europe: 'AL AT BA BE BG BY CH CY CZ DE DK EE ES FI FO FR GB GG GI GR HR HU IE IM IS IT JE LI LT LU LV MC MD ME MK MT NL NO PL PT RO RS RU SE SI SJ SK SM UA XK',
  'North America': 'AG AI AW BB BL BM BQ BS BZ CA CR CU CW DM DO GD GL GP GT HN HT JM KN KY LC MF MQ MS MX NI PA PM PR SV SX TC TT US VC VG VI',
  'South America': 'AR BO BR CL CO EC FK GF GY PE PY SR UY VE',
  Asia: 'AE AF AM AZ BD BH BN BT CN GE HK ID IL IN IQ IR JO JP KG KH KP KR KW KZ LA LB LK MM MN MO MV MY NP OM PH PK PS QA SA SG SY TH TJ TL TM TR TW UZ VN XP YE',
  Africa: 'AO BF BI BJ BW CD CF CG CI CM CV DJ DZ EG EH ER ET GA GH GM GN GQ GW IO KE KM LR LS LY MA MG ML MR MU MW MZ NA NE NG RE RW SC SD SH SL SN SO SS ST SZ TD TF TG TN TZ UG YT ZA ZM ZW',
  Oceania: 'AS AU CC CK CX FJ FM GU KI MH MP NC NF NR NU NZ PF PG PW SB TO TV UM VU WF WS',
  Antarctica: 'AQ',
};
const regions = new Map(Object.entries(countries).flatMap(([name, codes]) => codes.split(' ').map(c => [c, name])));
const region = a => a.country === 'US' && /^PH/.test(a.code) ? 'Oceania' :
  a.country === 'RU' && a.ends[0].lon > 60 ? 'Asia' : regions.get(a.country);
const featured = new Map(RUNWAY_STARTS.map(p => [p.code, p]));
const approaches = new Map(AIR_STARTS.filter(p => p.code).map(p => [p.code, p]));
const plain = text => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export class StartMenu {
  constructor(game) {
    this.g = game;
    this.mode = 'ground';
    this.code = 'EGLL';
    this.spots = {};
    const input = $('placeSearch'), box = $('places');
    $('planes').onclick = e => {
      const type = e.target.closest('[data-plane]')?.dataset.plane;
      if (type && type !== game.type) game.choose(type);
    };
    // The region only narrows what is listed while browsing. A search covers the world.
    $('continent').onchange = () => {
      this.region = $('continent').value;
      input.value = '';
      this.results();
    };
    $('startMode').onclick = e => {
      const kind = e.target.closest('[data-mode]')?.dataset.mode;
      if (!kind) return;
      if (kind === 'mission') {
        this.sight = null;
        this.mission ||= this.lastMission || 'calm';
        return this.render();
      }
      if (this.mission) this.lastMission = this.mission;
      this.mission = null;
      this.mode = kind === 'ground' ? 'ground' : 'air';
      if (kind === 'sight') {
        const near = region(this.g.nav.airports.get(this.code)), sights = this.sights();
        this.sight = sights.find(p => p === this.lastSight) || sights.find(p => p.continent === near) || sights[0];
      } else this.sight = null;
      this.render();
    };
    input.onfocus = () => {
      if (!$('picker').hidden) return;
      input.value = '';
      this.region = this.here;
      this.results();
    };
    input.oninput = () => this.results();
    input.onkeydown = e => {
      if (e.key === 'Enter') box.querySelector('button')?.click();
      if (e.key === 'Escape') this.dismiss();
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        box.querySelector('button')?.focus();
      }
    };
    box.onkeydown = e => {
      if (e.key === 'Escape') this.dismiss();
      if (['ArrowUp', 'ArrowDown'].includes(e.key)) {
        e.preventDefault();
        (e.key === 'ArrowUp' ? e.target.previousElementSibling || input : e.target.nextElementSibling)?.focus();
      }
    };
    $('placeDone').onclick = () => this.dismiss();
    $('placeBox').onfocusout = e => {
      // On a phone the list fills the screen and stays when the keyboard is put away.
      if (!$('placeBox').contains(e.relatedTarget) && !this.sheet) this.close();
    };
    // Clicking beside the list does not always move the focus.
    document.addEventListener('pointerdown', e => {
      if (!$('picker').hidden && !this.sheet && !$('placeBox').contains(e.target)) this.dismiss();
    });
    box.onmousedown = e => e.preventDefault();
    box.onclick = e => {
      const b = e.target.closest('button');
      if (b) this.pick(b.dataset.code ? game.nav.airports.get(b.dataset.code) : this.sights().find(p => p.id === b.dataset.place));
    };
    $('missions').onclick = e => {
      const b = e.target.closest('[data-mission]');
      if (!b) return;
      this.mission = b.dataset.mission;
      for (const x of $('missions').querySelectorAll('button')) x.setAttribute('aria-pressed', x === b);
    };
    $('spot').onchange = () => {
      const value = $('spot').value;
      this.spots[this.mode + this.code] = value;
      if (value !== 'gate' && value !== 'stand') {
        const other = this.mode === 'air' ? 'ground' : 'air';
        this.spots[other + this.code] = value;
      }
    };
  }
  // Flights with a task. An airport that has not loaded yet keeps its mission closed.
  renderMissions() {
    const { type, nav } = this.g, list = missionsFor(type), scores = readScores(), box = $('missions');
    if (!list.some((m) => m.id === this.mission)) this.mission = list[0].id;
    box.replaceChildren();
    for (const [group, title] of [['challenge', 'Landing challenges'], ['emergency', 'Emergencies']]) {
      const head = document.createElement('h3');
      head.textContent = title;
      box.append(head);
      for (const m of list.filter((x) => x.group === group)) {
        const b = document.createElement('button'), best = scores[m.id + '/' + type], stars = medal(best ?? 0);
        b.type = 'button';
        b.dataset.mission = m.id;
        b.disabled = !nav.find(m.end);
        b.setAttribute('aria-pressed', m.id === this.mission);
        b.innerHTML = '<span><b></b><small></small></span><em></em>';
        b.querySelector('b').textContent = m.name;
        b.querySelector('small').textContent = m.note;
        if (best != null) b.lastChild.innerHTML = '<span class="stars" role="img" aria-label="' + stars + ' of 3 stars">' + '★'.repeat(stars) + '<i>' + '★'.repeat(3 - stars) + '</i></span><small>' + best + '</small>';
        box.append(b);
      }
    }
  }
  // The list covers the screen on touch devices (see #placeBox.open in ui.css).
  get sheet() {
    return matchMedia('(pointer: coarse)').matches;
  }
  get here() {
    return this.sight?.continent || region(this.g.nav.airports.get(this.code));
  }
  dismiss() {
    document.activeElement?.blur();
    this.close();
  }
  sights() {
    return AIR_STARTS.filter(p => !p.code && p[this.g.type]);
  }
  pick(p) {
    this.sight = p.code ? null : p;
    if (p.code) this.code = p.code;
    else {
      this.mode = 'air';
      this.lastSight = p;
    }
    this.dismiss();
    this.render();
  }
  get place() {
    if (this.sight) return this.sight;
    const a = this.g.nav.airports.get(this.code);
    const preset = (this.mode === 'air' ? approaches : featured).get(this.code);
    return { ...preset, code: a.code, id: a.code, name: featured.get(a.code)?.name || a.name };
  }
  ends() {
    const all = this.g.nav.airports.get(this.code).ends;
    const fit = all.filter(e => e.length >= LENGTHS[this.g.type][this.mode]);
    return fit.length ? fit : all;
  }
  choice() {
    const mission = this.mission && missionFor(this.g.type, this.mission), at = mission && this.g.nav.find(mission.end);
    if (at) return { kind: mission.from ? 'air' : mission.kind || 'final', place: { end: at.end, id: at.airport }, end: at, mission };
    const place = this.place;
    if (this.sight) return { kind: 'sight', place };
    const { cfg, type } = this.g, ends = this.ends(), spot = this.spots[this.mode + this.code];
    const preferred = spot || place.end || (this.code === 'EGLL' && this.mode === 'ground' ? '09R' : null);
    const end = ends.find(e => e.end === preferred) || bestEnd(ends, type, cfg.wind, cfg.windSpeed);
    if (spot === 'gate' || spot === 'stand') return { kind: spot, place, end: this.code === 'EGLL' ? undefined : end };
    return { kind: this.mode === 'ground' ? 'runway' : 'final', place, end };
  }
  close() {
    const input = $('placeSearch'), a = this.g.nav.airports.get(this.code);
    input.placeholder = this.sight ? 'Landmark, city or landscape' : 'City, airport or code';
    input.value = this.sight?.name || (a.iata || a.code) + ' · ' + this.place.name;
    input.setAttribute('aria-expanded', 'false');
    $('picker').hidden = $('placeDone').hidden = true;
    $('placeBox').classList.remove('open');
  }
  results() {
    const input = $('placeSearch'), box = $('places'), text = input.value.trim();
    // Keep short strips available by explicit search, but lead with fields
    // that can accommodate the selected aircraft when browsing.
    const query = plain(text);
    const sights = this.sights();
    const names = Object.keys(countries).filter(name => this.sight
      ? sights.some(p => p.continent === name) : this.groups.get(name).length);
    if (!names.includes(this.region)) this.region = this.here;
    $('continent').replaceChildren(...names.map(name => new Option(name, name)));
    $('continent').value = this.region;
    $('regionRow').hidden = !!query;
    const items = this.sight ? sights.filter(p => query
      ? plain([p.name, p.note, p.group, p.continent].join(' ')).includes(query)
      : p.continent === this.region) :
      query ? this.g.nav.search(text, 50) :
        this.groups.get(this.region).filter(a => a.code === this.code || a.ends.some(e => e.length >= LENGTHS[this.g.type].air));
    box.replaceChildren();
    $('picker').hidden = false;
    $('placeDone').hidden = !this.sheet;
    $('placeBox').classList.add('open');
    input.setAttribute('aria-expanded', 'true');
    let count = 0;
    const more = () => {
      for (const a of items.slice(count, count + 40)) {
        const b = document.createElement('button');
        b.type = 'button';
        b.dataset[a.code ? 'code' : 'place'] = a.code || a.id;
        b.classList.toggle('on', a.code ? a.code === this.code : a === this.sight);
        b.innerHTML = '<kbd></kbd><span><b></b><small></small></span>';
        if (a.code) b.firstChild.textContent = a.iata || a.code;
        else b.firstChild.innerHTML = icon('map');
        b.querySelector('b').textContent = featured.get(a.code)?.name || a.name;
        b.querySelector('small').textContent = a.note || [a.code, a.city, a.country, metres(Math.max(...a.ends.map(e => e.length)))].filter(Boolean).join(' · ');
        box.append(b);
        count++;
      }
    };
    more();
    box.scrollTop = 0;
    box.onscroll = () => {
      if (box.scrollTop + box.clientHeight >= box.scrollHeight - 100) more();
    };
    if (!items.length) box.innerHTML = this.sight
      ? '<p>No matches. Try a landmark, city or landscape.</p>'
      : '<p>No matches. Try another city or code.</p>';
  }
  render() {
    const airports = this.g.nav.airports;
    if (this.indexed !== airports.size) {
      this.indexed = airports.size;
      this.groups = new Map(Object.keys(countries).map(name => [name, []]));
      const ordered = new Set([...featured.keys(), ...airports.keys()]);
      for (const code of ordered) {
        const a = airports.get(code);
        if (a) this.groups.get(region(a))?.push(a);
      }
    }
    const sights = this.sights();
    if (this.sight && !this.sight[this.g.type]) {
      this.sight = sights.find(p => p.continent === this.sight.continent) || sights[0];
    }
    $('placeBox').querySelector('label').textContent = this.sight ? 'Place' : 'Airport';
    for (const b of $('planes').children) b.setAttribute('aria-pressed', b.dataset.plane === this.g.type);
    for (const id of ['placeBox', 'conditions', 'load']) $(id).hidden = !!this.mission;
    $('missions').hidden = !this.mission;
    if (this.mission) this.renderMissions();
    $('flyover').hidden = !this.sight;
    if (this.sight) {
      const [alt] = this.sight[this.g.type];
      $('sightNote').textContent = this.sight.note;
      $('sightInfo').textContent = [this.sight.group, metres(alt), String(this.sight.heading).padStart(3, '0') + '\u00b0'].join(' \u00b7 ');
    }
    for (const b of $('startMode').children) {
      b.setAttribute('aria-pressed', b.dataset.mode === (this.mission ? 'mission' : this.sight ? 'sight' : this.mode === 'air' ? 'approach' : 'ground'));
    }
    if (!$('picker').hidden) this.results();
    else this.close();
    this.renderSpot();
  }
  renderSpot() {
    $('spotField').hidden = !!this.sight || !!this.mission;
    if (this.sight || this.mission) return;
    const air = this.mode === 'air', a = this.g.nav.airports.get(this.code);
    const parking = !air && (a.size > 0 ? 'Gate' : this.g.type === 'c172' && 'Parking');
    const key = this.mode + this.code;
    const options = this.ends().map(e => new Option('Runway ' + e.end + ' · ' + metres(e.length), e.end));
    if (parking) options.push(new Option(parking + ' · Engines running', 'stand'), new Option(parking + ' · Cold and dark', 'gate'));
    if (!options.some(o => o.value === this.spots[key])) delete this.spots[key];
    $('spotField').querySelector('label').textContent = air ? 'Landing runway' : 'Runway or parking';
    $('spot').replaceChildren(...options);
    $('spot').value = this.spots[key] || this.choice().end.end;
  }
}
