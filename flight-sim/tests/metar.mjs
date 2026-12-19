import assert from 'node:assert/strict';
import {fetchMetar} from '../metar.js';
const old=globalThis.fetch;
try {
 const now=new Date(); const stamp=`${now.getUTCFullYear()}/${String(now.getUTCMonth()+1).padStart(2,'0')}/${String(now.getUTCDate()).padStart(2,'0')} ${String(now.getUTCHours()).padStart(2,'0')}:${String(now.getUTCMinutes()).padStart(2,'0')}`;
 globalThis.fetch=async url=>({ok:true,text:async()=>`${stamp}\nEGLL 191020Z AUTO 21008G15KT 180V240 9999 TSRA FEW038  M02/M05 Q0979 NOSIG`});
 const m=await fetchMetar('EGLL'); assert.equal(m.windSpeed,8); assert.equal(m.gust,7); assert.equal(m.temp,-2); assert.equal(m.dew,-5); assert.equal(m.pressure,979); assert.equal(m.visibility,10); assert.equal(m.storm,true); assert.equal(m.precip,true);
 globalThis.fetch=async()=>({ok:true,text:async()=>`${stamp}\nEGLL 191020Z 00010MPS 1 1/2SM 03/M01 A2992 RMK 9999`});
 const us=await fetchMetar('EGLL'); assert.ok(Math.abs(us.windSpeed-19.4384)<.01); assert.ok(Math.abs(us.visibility-2.414)<.01);
 globalThis.fetch=async()=>({ok:true,text:async()=>`${stamp}\nEGLL 191020Z VRB03KT CAVOK 04/02 Q1017 TEMPO 2000 +TSRA`});
 const clear=await fetchMetar('EGLL'); assert.equal(clear.clear,true); assert.equal(clear.visibility,10); assert.equal(clear.storm,false);
 globalThis.fetch=async()=>({ok:true,text:async()=>`2000/01/01 00:00\nEGLL 010000Z CAVOK`});
 await assert.rejects(fetchMetar('EGLL'),/stale/);
 await assert.rejects(fetchMetar('../')); console.log('METAR fixtures passed');
} finally {globalThis.fetch=old;}
