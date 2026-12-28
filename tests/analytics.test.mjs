import test from 'node:test';
import assert from 'node:assert/strict';
import {period,assemble,getAnalytics} from '../services/analytics.js';
const now=new Date('2027-01-03T17:10:00Z');
test('Analytics uses bounded local calendar days in Abakan',()=>{
  const r=period({days:'7'},now);
  assert.equal(r.today,'2027-01-04');
  assert.equal(r.start.toISOString(),'2026-12-28T17:00:00.000Z');
  assert.equal(r.end.toISOString(),'2027-01-04T17:00:00.000Z');
  assert.equal(period({},now).days,30);
  for(const q of [{days:'0'},{days:'365'},{days:['7']},{other:'x'}])assert.throws(()=>period(q,now),{status:400});
});
test('Analytics separates requests, expected and actual guests and zero-fills dates',()=>{
  const r=period({days:'7'},now),data=assemble(r,[
    {day:'2027-01-04',created:4n,confirmed:2n,cancelled:1n,pending:1n},
    {day:'2027-01-04',expectedGuests:7n},
    {day:'2027-01-04',arrivedGuests:3n,walkInGuests:2n,visits:2n},
    {day:'2027-01-02',created:1n,pending:1n},
    {day:'2027-01-05',created:99n}
  ]);
  assert.equal(data.series.length,7);
  assert.deepEqual(data.series[6],{date:'2027-01-04',created:4,confirmed:2,cancelled:1,pending:1,expectedGuests:7,arrivedGuests:3,walkInGuests:2,visits:2});
  assert.equal(data.totals.created,5);assert.equal(data.totals.arrivedGuests+data.totals.walkInGuests,5);
  assert.equal(data.series[0].created,0);assert.doesNotThrow(()=>JSON.stringify(data));
});
test('Analytics reads aggregated counts only, without names or phones',async()=>{
  let called=0;
  const client={$queryRaw(strings,...args){called++;assert.doesNotMatch(strings.join(''),/guestName|guestPhone/);assert.equal(args.length,6);return [{day:'2027-01-04',created:1n}];}};
  assert.equal((await getAnalytics(client,{days:'7'},now)).totals.created,1);
  assert.equal(called,1);
});
