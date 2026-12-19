// Airport first: changing the start type never changes the selected airport.
import { icon } from './icons.js';
import { bestEnd } from './guidance.js';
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
    $('continent').onchange = () => {
      const name = $('continent').value;
      const airports = this.groups.get(name);
      this.pick(this.sight ? this.sights().find(p => p.continent === name) :
        airports.find(a => a.ends.some(e => e.length >= LENGTHS[this.g.type].ground)) || airports[0]);
      input.focus();
    };
    $('startMode').onclick = e => {
      const mode = e.target.closest('[data-mode]')?.dataset.mode;
      if (!mode) return;
      this.mode = mode;
      if (mode === 'ground') this.sight = null;
      this.render();
    };
    $('airMode').onclick = e => {
      const kind = e.target.closest('[data-air]')?.dataset.air;
      if (!kind) return;
      if (kind === 'sight') {
        const continent = $('continent').value;
        const sights = this.sights();
        this.sight = sights.find(p => p === this.lastSight && p.continent === continent)
          || sights.find(p => p.continent === continent) || sights[0];
      } else this.sight = null;
      this.render();
    };
    input.onfocus = () => {
      input.value = '';
      this.results();
    };
    input.oninput = () => this.results();
    input.onkeydown = e => {
      if (e.key === 'Enter') box.querySelector('button')?.click();
      if (e.key === 'Escape') input.blur();
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        box.querySelector('button')?.focus();
      }
    };
    box.onkeydown = e => {
      if (e.key === 'Escape') e.target.blur();
      if (['ArrowUp', 'ArrowDown'].includes(e.key)) {
        e.preventDefault();
        (e.key === 'ArrowUp' ? e.target.previousElementSibling || input : e.target.nextElementSibling)?.focus();
      }
    };
    $('placeBox').onfocusout = e => {
      if (!$('placeBox').contains(e.relatedTarget)) this.close();
    };
    box.onmousedown = e => e.preventDefault();
    box.onclick = e => {
      const b = e.target.closest('button');
      if (b) this.pick(b.dataset.code ? game.nav.airports.get(b.dataset.code) : this.sights().find(p => p.id === b.dataset.place));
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
    document.activeElement?.blur();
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
    input.placeholder = this.sight ? 'Search scenic flights' : 'Search city, airport or code';
    input.value = this.sight?.name || (a.iata || a.code) + ' · ' + this.place.name;
    input.setAttribute('aria-expanded', 'false');
    $('places').hidden = true;
  }
  results() {
    const input = $('placeSearch'), box = $('places'), text = input.value.trim();
    const group = $('continent').value;
    // Keep short strips available by explicit search, but lead with fields
    // that can accommodate the selected aircraft when browsing.
    const query = plain(text);
    const items = this.sight ? this.sights().filter(p => query
      ? plain([p.name, p.note, p.group, p.continent].join(' ')).includes(query)
      : p.continent === group) :
      text ? this.g.nav.search(text, 50, a => region(a) === group) :
        this.groups.get(group).filter(a => a.code === this.code || a.ends.some(e => e.length >= LENGTHS[this.g.type].air));
    box.replaceChildren();
    box.hidden = false;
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
    const names = Object.keys(countries).filter(name => this.sight
      ? sights.some(p => p.continent === name) : this.groups.get(name).length);
    $('continent').replaceChildren(...names.map(name => new Option(name, name)));
    $('continent').value = this.sight?.continent || region(airports.get(this.code));
    $('placeBox').querySelector('label').textContent = this.sight ? 'Flyover' : 'Airport';
    $('airMode').hidden = this.mode !== 'air';
    for (const b of $('airMode').children) {
      b.setAttribute('aria-pressed', b.dataset.air === (this.sight ? 'sight' : 'approach'));
    }
    $('flyover').hidden = !this.sight;
    if (this.sight) {
      const [alt] = this.sight[this.g.type];
      $('sightNote').textContent = this.sight.note;
      $('sightInfo').textContent = [this.sight.group, metres(alt), String(this.sight.heading).padStart(3, '0') + '\u00b0'].join(' \u00b7 ');
    }
    for (const b of $('startMode').children) {
      const on = b.dataset.mode === this.mode;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on);
    }
    if (document.activeElement === $('placeSearch')) this.results();
    else this.close();
    this.renderSpot();
  }
  renderSpot() {
    $('spotField').hidden = !!this.sight;
    if (this.sight) return;
    const air = this.mode === 'air', a = this.g.nav.airports.get(this.code);
    const parking = !air && (a.size > 0 ? 'Gate' : this.g.type === 'c172' && 'Parking');
    const key = this.mode + this.code;
    const options = this.ends().map(e => new Option((air ? 'Approach ' : 'Runway ') + e.end + ' · ' + metres(e.length), e.end));
    if (parking) options.push(new Option(parking + ' · Engines running', 'stand'), new Option(parking + ' · Cold and dark', 'gate'));
    if (!options.some(o => o.value === this.spots[key])) delete this.spots[key];
    $('spotField').querySelector('label').textContent = air ? 'Final approach' : 'Runway or parking';
    $('spot').replaceChildren(...options);
    $('spot').value = this.spots[key] || this.choice().end.end;
  }
}
