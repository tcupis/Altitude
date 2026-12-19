// Iowa State's archive is the only worldwide METAR source found that lets a web page
// read it directly. Types 3 and 4 are routine and special reports. It allows one
// request a second per address and answers 429 or 503 when busy.
const API = 'https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py';

export async function fetchMetar(code, signal) {
  if (typeof code !== 'string' || !/^[A-Z]{4}$/.test(code)) throw new Error('invalid station');
  const response = await fetch(`${API}?station=${code}&data=metar&hours=2&report_type=3&report_type=4&format=onlycomma`, {signal, cache:'no-store'});
  if (!response.ok) throw new Error(`METAR HTTP ${response.status}`);
  // Rows are "station,YYYY-MM-DD HH:MM,report" under a heading. Take the newest.
  const rows = (await response.text()).trim().split(/\r?\n/).slice(1).map((row) => row.split(','));
  if (!rows.length) throw new Error('no METAR');
  const [, date='', ...text] = rows.reduce((a,b) => b[1]>a[1] ? b : a);
  const parts = text.join(',').replace(/"/g,'').trim().split(/\s+/);
  const stationAt = parts.indexOf(code);
  if (stationAt < 0) throw new Error('invalid METAR');
  const d = date.match(/^(\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d)$/);
  if (!d) throw new Error('invalid METAR date');
  const observed = Date.UTC(+d[1], +d[2]-1, +d[3], +d[4], +d[5]) / 1000;
  if (Math.abs(Date.now()/1000-observed) > 90*60) throw new Error('stale METAR');
  let wind=null, windSpeed=null, gust=null, pressure=null, temp=null, dew=null, visibility=null;
  const layers=[]; let clear=false, storm=false, precip=false;
  const reportTokens=parts.slice(stationAt+1);
  for (let i=0;i<reportTokens.length;i++) {
    const token=reportTokens[i];
    if (token === 'RMK' || token === 'BECMG' || token === 'TEMPO' || token === 'NOSIG' || token === 'PROB30' || token === 'PROB40') break;
    let m;
    if (token==='CAVOK') { visibility=10; clear=true; continue; }
    if ((m=token.match(/^(\d{3}|VRB)(\d{2,3})(?:G(\d{2,3}))?(KT|MPS)$/))) { wind=m[1]==='VRB'?null:+m[1]; const factor=m[4]==='MPS'?1.94384:1; windSpeed=+m[2]*factor; gust=m[3]?Math.max(0,+m[3]-+m[2])*factor:null; }
    else if (token==='9999' && visibility===null) visibility=10;
    else if ((m=token.match(/^(\d{4})$/)) && visibility===null) visibility=+m[1]/1000;
    else if ((m=token.match(/^(\d+\/\d+|\d+)SM$/))) { const [a,b]=m[1].split('/').map(Number); visibility=(b?a/b:a)*1.609344; }
    else if (/^\d+$/.test(token) && reportTokens[i+1]?.endsWith('SM')) { const f=reportTokens[++i].match(/^(?:(\d+)\/)?(\d+)SM$/); if(f) visibility=(+token + (f[1]?+f[1]/+f[2]:+f[2]))*1.609344; }
    else if ((m=token.match(/^(M?\d{2})\/(M?\d{2})$/))) { temp=m[1][0]==='M'?-Number(m[1].slice(1)):Number(m[1]); dew=m[2][0]==='M'?-Number(m[2].slice(1)):Number(m[2]); }
    else if ((m=token.match(/^Q(\d{4})$/))) pressure=+m[1];
    else if ((m=token.match(/^A(\d{4})$/))) pressure=+m[1]*0.3386389;
    else if ((m=token.match(/^(FEW|SCT|BKN|OVC|VV)(\d{3})/))) layers.push({base:+m[2]*100*0.3048,cover:{FEW:.2,SCT:.45,BKN:.8,OVC:1,VV:1}[m[1]]});
    if (/^(CLR|SKC|NSC|NCD)$/.test(token)) clear=true;
    if (/^[+-]?(VC)?TS/.test(token)) storm=true;
    if (/^[+-]?(?:TS|SH|FZ)?(RA|SN|DZ|GR|GS|PL)/.test(token)) precip=true;
  }
  return {code,observed,wind,windSpeed,gust,pressure,temp,dew,visibility,layers,clear,storm,precip};
}
