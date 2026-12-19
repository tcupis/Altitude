import assert from 'node:assert/strict';
import {fetchMetar} from '../metar.js';
const old=globalThis.fetch;
try {
 const now=new Date(); const stamp=now.toISOString().slice(0,16).replace('T',' ');
 const csv=(...rows)=>async()=>({ok:true,text:async()=>['station,valid,metar',...rows,''].join('\n')});
 globalThis.fetch=csv(`EGLL,${stamp},COR EGLL 191020Z AUTO 21008G15KT 180V240 9999 TSRA FEW038  M02/M05 Q0979 NOSIG`);
 const m=await fetchMetar('EGLL'); assert.equal(m.windSpeed,8); assert.equal(m.gust,7); assert.equal(m.temp,-2); assert.equal(m.dew,-5); assert.equal(m.pressure,979); assert.equal(m.visibility,10); assert.equal(m.storm,true); assert.equal(m.precip,true);
 globalThis.fetch=csv(`EGLL,${stamp},EGLL 191020Z 00010MPS 1 1/2SM 03/M01 A2992 RMK 9999`);
 const us=await fetchMetar('EGLL'); assert.ok(Math.abs(us.windSpeed-19.4384)<.01); assert.ok(Math.abs(us.visibility-2.414)<.01);
 globalThis.fetch=csv(`EGLL,${stamp},EGLL 191020Z VRB03KT CAVOK 04/02 Q1017 TEMPO 2000 +TSRA`);
 const clear=await fetchMetar('EGLL'); assert.equal(clear.clear,true); assert.equal(clear.visibility,10); assert.equal(clear.storm,false);
 globalThis.fetch=csv(`EGLL,2000-01-01 00:00,EGLL 010000Z CAVOK`);
 await assert.rejects(fetchMetar('EGLL'),/stale/);
 // The newest row wins whatever the order, and US stations are listed without their K.
 globalThis.fetch=csv(`JFK,2000-01-01 00:00,KJFK 010000Z 18030KT 10SM CLR 04/M09 A2999`,`JFK,${stamp},KJFK 191951Z 33008KT 10SM FEW055 SCT200 BKN250 04/M09 A2999 RMK AO2 $`,`JFK,2000-01-01 01:00,KJFK 010100Z 18030KT 10SM CLR 04/M09 A2999`);
 const jfk=await fetchMetar('KJFK'); assert.equal(jfk.windSpeed,8); assert.equal(jfk.layers.length,3);
 globalThis.fetch=csv(); await assert.rejects(fetchMetar('VNLK'),/no METAR/);
 globalThis.fetch=async()=>({ok:false,status:429}); await assert.rejects(fetchMetar('EGLL'),/429/);
 await assert.rejects(fetchMetar('../')); console.log('METAR fixtures passed');
} finally {globalThis.fetch=old;}
