import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickNearestEvent, remainingTime } from '../site/scripts/modules/countdown.js';

const now = Date.parse('2026-12-24T12:00:00+07:00');
test('nearest published event only, preserving original input', () => {
  const events = [
    {startAt:'2026-12-26T12:00:00+07:00',published:true,id:'later'},
    {startAt:'2026-12-24T13:00:00+07:00',published:false,id:'draft'},
    {startAt:'2026-12-24T15:00:00+07:00',published:true,id:'nearest'},
    {startAt:'2026-12-23T12:00:00+07:00',published:true,id:'past'},
    {startAt:'invalid',published:true,id:'invalid'}
  ];
  assert.equal(pickNearestEvent(events,now).id,'nearest');
  assert.equal(events[0].id,'later');
});
test('no events and elapsed events result in hidden state', () => {
  assert.equal(pickNearestEvent([],now),null);
  assert.equal(pickNearestEvent([{published:true,startAt:new Date(now).toISOString()}],now),null);
});
test('countdown follows actual timestamp, never negative', () => {
  assert.deepEqual(remainingTime('2026-12-27T00:48:00+07:00',now),{days:2,hours:12,minutes:48});
  assert.deepEqual(remainingTime('2026-12-23T00:00:00+07:00',now),{days:0,hours:0,minutes:0});
  assert.deepEqual(remainingTime('invalid',now),{days:0,hours:0,minutes:0});
});
