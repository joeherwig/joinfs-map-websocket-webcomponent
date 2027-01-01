// Following and the default pilot, without a Leaflet map: records are put where the component keeps
// aircraft it has not drawn. Run: npm test (needs `npm install` once).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { GlobalRegistrator } = require('@happy-dom/global-registrator');

GlobalRegistrator.register({ url: 'https://example.test/' });
const mem = { clear: () => localStorage.clear(), set: (k, v) => localStorage.setItem(k, v), get: (k) => localStorage.getItem(k) };
require('../joinfs-map.js');

const KEY = 'joinfs.defaultPilot';
const rec = (guid, extra = {}) => ({ guid, callsign: guid.toUpperCase(), nickname: 'Joe', latitude: 50, longitude: 8, ...extra });

// A map element that is "connected" as far as following goes, with a controllable clock per record.
function make(attrs = {}, dflt = null) {
  mem.clear(); if (dflt) mem.set(KEY, dflt);
  const el = document.createElement('joinfs-map');
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  el._listenDefaultPilot(true);
  el._updateAircraft = (ac) => el._hidden.set(ac.guid, { ac, lastSeen: ac.seen ?? Date.now() });
  el._reconcileVisibility = () => {};
  el.feed = (...list) => el._onMessage({ type: 'aircraft_update', aircraft: list });
  return el;
}
const done = (el) => { el._listenDefaultPilot(false); el._pendingCleanup.forEach(clearTimeout); };
const badge = (el) => el.shadowRoot.querySelector('#follow-status');
const label = (el) => el.shadowRoot.querySelector('#follow-label').textContent;

test('following a pilot moves on to their newest aircraft, with 2 s hysteresis', () => {
  const el = make({ follow: 'joe' });
  el.feed(rec('a', { seen: 10000 }));
  assert.equal(el._followKey, 'a');
  el.feed(rec('b', { seen: 11000 }));
  assert.equal(el._followKey, 'a');
  el.feed(rec('b', { seen: 13000 }));
  assert.equal(el._followKey, 'b');
  assert.equal(label(el), 'B');
  done(el);
});

test('a replay with the pilot\'s nickname does not take over; a callsign stays on its record', () => {
  const byName = make({ follow: 'Joe' });
  byName.feed(rec('a', { seen: 10000 }));
  byName.feed(rec('r', { seen: 60000, trafficType: 'recorded' }));
  assert.equal(byName._followKey, 'a');
  done(byName);
  const byCallsign = make({ follow: 'X1' });
  byCallsign.feed(rec('a', { callsign: 'X1', seen: 10000 }));
  byCallsign.feed(rec('b', { callsign: 'X1', seen: 60000 }));
  assert.equal(byCallsign._followKey, 'a');
  done(byCallsign);
});

test('picking a real pilot follows the nickname, a replay by callsign or guid', () => {
  const el = make();
  el.feed(rec('a'), rec('r', { trafficType: 'recorded' }));
  el._setFollow('a');
  assert.equal(el.getAttribute('follow'), 'Joe');
  el._setFollow('r');
  assert.equal(el.getAttribute('follow'), 'R');
  done(el);
});

test('default pilot: waits for them, follows on login, is not written to the attribute', () => {
  const el = make({}, 'Kim');
  el._applyFollow();
  assert.equal(badge(el).hidden, false);
  assert.match(label(el), /Waiting for Kim/);
  el.feed(rec('r', { nickname: 'Kim', trafficType: 'recorded' }));
  assert.equal(el._followKey, null, 'a replay is not the pilot');
  el.feed(rec('k', { nickname: 'Kim' }));
  assert.equal(el._followKey, 'k');
  assert.equal(el.getAttribute('follow'), null);
  done(el);
});

test('default pilot: unfollow and another pick win and leave the default alone', () => {
  const el = make({}, 'Joe');
  el.feed(rec('a'), rec('z', { nickname: 'Zoe' }));
  assert.equal(el._followKey, 'a');
  el.unfollow();
  assert.equal(el._followKey, null);
  assert.equal(badge(el).hidden, true);
  el.feed(rec('a'));
  assert.equal(el._followKey, null);
  el.follow('Zoe');
  assert.equal(el._followKey, 'z');
  assert.equal(mem.get(KEY), 'Joe');
  done(el);
});

test('default pilot: a change elsewhere on the page applies at once; default-pilot="false" ignores it', () => {
  const el = make(), off = make({ 'default-pilot': 'false' });
  el.feed(rec('a')); off.feed(rec('a'));
  mem.set(KEY, 'Joe');
  window.dispatchEvent(new CustomEvent('joinfs-default-pilot'));
  assert.equal(el._followKey, 'a');
  assert.equal(off._followKey, null);
  done(el); done(off);
});

const popup = (el, ac) => { const d = document.createElement('div'); d.innerHTML = el._popupHtml(ac); return d; };

test('popup: a star button before a real pilot\'s name, filled for the default; no extra line', () => {
  const el = make({}, 'Zoe');
  assert.ok(!el._popupHtml(rec('a', { nickname: 'Joe <b>' })).includes('<b>'), 'the name is escaped');
  const p = popup(el, rec('a'));
  const star = p.querySelector('button[data-joinfs-default]');
  assert.equal(star.dataset.joinfsDefault, 'Joe');
  assert.equal(star.getAttribute('aria-label'), 'Set Joe as default pilot');
  assert.equal(star.getAttribute('title'), star.getAttribute('aria-label'));
  assert.equal(star.getAttribute('aria-pressed'), 'false');
  assert.equal(star.nextSibling.textContent.trim(), 'Joe', 'the star stands before the name');
  assert.doesNotMatch(p.textContent, /Default pilot/);
  const filled = popup(el, rec('z', { nickname: 'Zoe' })).querySelector('button[data-joinfs-default]');
  assert.deepEqual([filled.getAttribute('aria-pressed'), filled.getAttribute('aria-label')], ['true', 'Remove default pilot']);
  assert.equal(popup(el, rec('r', { trafficType: 'recorded' })).querySelector('button[data-joinfs-default]'), null);
  done(el);
});

test('one real pilot among replays wins, and a replay never takes over when the pilot goes', () => {
  const el = make({ follow: 'Joe' });
  el.feed(rec('r', { trafficType: 'recorded' }), rec('a'), rec('i', { trafficType: 'ai' }));
  assert.equal(el._followKey, 'a');
  el._hidden.get('a').lastSeen = 0; el._purgeStale();
  el.feed(rec('r', { trafficType: 'recorded' }));
  assert.equal(el._followKey, null);
  assert.match(label(el), /Waiting for Joe/);
  done(el);
});

const list = (el) => el.shadowRoot.querySelector('dialog.joinfs-pilots');
const isOpen = (el) => list(el).hasAttribute('open');
const quiet = (el, key, ms = 46000) => { el._hidden.get(key).lastSeen -= ms; el._followCheck(); };
const press = (k) => document.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
const listening = (el) => { document.addEventListener('keydown', el._onKeydown); return () => document.removeEventListener('keydown', el._onKeydown); };

test('default pilot offline: the list opens with their row and closes by itself on login', () => {
  const el = make({}, 'Kim');
  el.feed(rec('a'));
  assert.ok(isOpen(el));
  assert.match(list(el).textContent, /Which aircraft are you\?.*Kim.*Not online/s);
  assert.equal(list(el).querySelector('tbody tr button.name'), list(el).querySelectorAll('tbody tr')[1].querySelector('button.name'), 'the offline row cannot be picked');
  el.feed(rec('k', { nickname: 'Kim' }));
  assert.equal(isOpen(el), false);
  assert.equal(el._followKey, 'k');
  done(el);
});

test('a log off opens the list; closed stays closed until exactly one was online again', () => {
  const el = make({}, 'Joe');
  el.feed(rec('a'));
  assert.equal(isOpen(el), false);
  quiet(el, 'a');
  assert.ok(isOpen(el));
  assert.equal(el._followKey, null);
  assert.match(label(el), /Waiting for Joe/);
  el.feed(rec('a'));
  assert.equal(isOpen(el), false, 'back');
  quiet(el, 'a');
  el._list.close();
  el.feed(rec('z', { nickname: 'Zoe' })); el._followCheck();
  assert.equal(isOpen(el), false, 'dismissed');
  el.feed(rec('a'));
  quiet(el, 'a');
  assert.ok(isOpen(el));
  done(el);
});

test('several default pilots are asked about; a pick follows that aircraft until it goes quiet', () => {
  const el = make({}, 'Joe');
  el.feed(rec('a'), rec('b'));
  assert.equal(el._followKey, null);
  assert.ok(isOpen(el));
  assert.match(label(el), /Several pilots are called Joe/);
  assert.equal(list(el).querySelectorAll('button.star[aria-pressed="true"]').length, 2);
  list(el).querySelector('button.name[data-key="b"]').click();
  assert.equal(isOpen(el), false);
  assert.equal(el.getAttribute('follow'), 'B');
  assert.equal(el._followKey, 'b');
  el.feed(rec('a'), rec('b'));
  assert.equal(isOpen(el), false);
  quiet(el, 'b');
  assert.equal(el._followKey, 'a', 'one Joe left');
  assert.equal(isOpen(el), false);
  done(el);
});

test('a new aircraft of the same pilot is not asked about', () => {
  const el = make({}, 'Joe');
  el.feed(rec('a'));
  el.feed(rec('b'));
  assert.equal(isOpen(el), false);
  quiet(el, 'a', 5000);
  el.feed(rec('b'));
  assert.equal(el._followKey, 'b');
  assert.equal(isOpen(el), false);
  done(el);
});

test('the rule holds when a host sets `follow` to the default pilot; the star in the list toggles', () => {
  const el = make({ follow: 'Joe' }, 'Joe');
  el.feed(rec('a'));
  quiet(el, 'a');
  assert.ok(isOpen(el));
  list(el).querySelector('button.star').click();
  assert.equal(mem.get(KEY), null);
  assert.ok(isOpen(el), 'the list stays after a star click');
  done(el);
});

test('a host takes the list over; pilot-dialog="manual" opens nothing; C opens and closes it', () => {
  const host = make({}, 'Kim'), events = [];
  host.addEventListener('joinfs-choose-pilot', (e) => { events.push(e.detail); e.preventDefault(); });
  host.addEventListener('joinfs-pilot-found', () => events.push('found'));
  host.feed(rec('a')); host.feed(rec('a'));
  assert.equal(isOpen(host), false);
  assert.deepEqual(events, [{ name: 'Kim', count: 0 }]);
  host.feed(rec('k', { nickname: 'Kim' }));
  assert.equal(events[1], 'found');
  done(host);
  const el = make({ 'pilot-dialog': 'manual' }, 'Kim'), off = listening(el);
  el.feed(rec('a'));
  assert.equal(isOpen(el), false);
  press('c'); assert.ok(isOpen(el));
  press('Escape'); assert.equal(isOpen(el), false);
  off(); done(el);
});

test('taking the star away opens the list, if pilots are online and no `follow` was handed in', () => {
  const el = make({}, 'Joe');
  el.feed(rec('a'));
  el._toggleStar('Joe', true);
  assert.equal(mem.get(KEY), null);
  assert.ok(isOpen(el));
  done(el);
  const handed = make({ follow: 'Joe' }, 'Joe');
  handed.feed(rec('a'));
  handed._toggleStar('Joe', true);
  assert.equal(isOpen(handed), false);
  done(handed);
  const empty = make({}, 'Joe');
  empty._toggleStar('Joe', true);
  assert.equal(isOpen(empty), false);
  done(empty);
});
