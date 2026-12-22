import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import worker from './worker.mjs';
import { renderCommunity } from './community.mjs';

const db = new DatabaseSync(':memory:');
for (const file of readdirSync('migrations').sort()) db.exec(readFileSync('migrations/'+file,'utf8'));
const origin = 'https://example.org';
const env = {
  SITE_ORIGIN: origin, ACCEPT_SUBMISSIONS:'true', DATA_CONTROLLER:'Test', SCHOOL_CONTACT:'a@example.org',
  PUBLIC_RATE:{limit:()=>({success:true})},
  DB: {
    prepare: sql => ({bind: (...args)=>({run:()=>db.prepare(sql).run(...args)})}),
    batch: statements => statements.map(s=>s.run())
  }
};
for (const path of ['/', '/parents','/faculty','/calendar','/interest','/sitemap.xml','/llms.txt']) {
  const res = await worker.fetch(new Request(origin+path), env);
  assert.equal(res.status,200);
  assert.doesNotMatch(await res.text(), /{{[A-Z_]+}}/);
}
const submit = (path, data) => worker.fetch(new Request(origin+'/api/'+path,{
  method:'POST',headers:{Origin:origin},body:new URLSearchParams({parent:'Test',consent:'yes',...data})
}),env);
const child = {student:'A',grade:'ז׳',city:'Test',street:'Test',house:'1',parent_id:'123456789'};
for (const path of ['interest','parents']) {
  assert.equal((await submit(path,child)).status,400);
  assert.equal((await submit(path,{...child,email:'bad'})).status,400);
  assert.equal((await submit(path,{...child,email:'test@example.org'})).status,200);
  assert.equal((await submit(path,{...child,house:'2',phone:'050-0000000'})).status,200);
}
assert.deepEqual(db.prepare('SELECT house FROM interest').all().map(r=>r.house),['1']);
assert.equal(db.prepare('SELECT house FROM interest_updates').get().house,'2');
assert.equal(db.prepare('SELECT count(*) n FROM parent_group').get().n,2);
const events = [3,1,2].map(n=>({title:'event'+n,start:'2030-01-0'+n+'T09:00:00Z',location:'A'}));
const view = renderCommunity(x=>x,{events,materials:[]},Date.parse('2030-01-02'));
assert.match(view.NEXT,/event2/);
assert.match(view.NEXT,/11:00/);
assert.doesNotMatch(view.EVENTS,/event1/);
assert.match(view.EVENTS,/event2.*event3/);
console.log('Community checks passed');
const dated = { events: [{ start:'2026-12-27', title:'Reveal', location:'' }], materials:[] };
const at = iso => renderCommunity(x=>x, dated, Date.parse(iso)).NEXT;
assert.match(at('2026-12-27T21:59:59Z'), /Reveal/);
assert.doesNotMatch(at('2026-12-27T21:59:59Z'), /\d+:\d+/);
assert.doesNotMatch(at('2026-12-27T22:00:00Z'), /Reveal/);

const reveal = renderCommunity(x=>x, undefined, Date.parse('2026-12-27T19:00:00Z'));
assert.equal(reveal.NEXT_URL, '/events/2026-12-27');
assert.ok(reveal.EVENTS.includes(reveal.NEXT_URL));
assert.equal(renderCommunity(x=>x, undefined, Date.parse('2026-12-27T22:00:00Z')).NEXT_URL, '/calendar');
const invitation = await worker.fetch(new Request(origin + reveal.NEXT_URL), env);
assert.equal(invitation.status, 200);
const html = await invitation.text();
assert.doesNotMatch(html, /{{[A-Z_]+}}/);
assert.equal(html.match(/<li>/g).length, 5);
assert.match(html, /ז׳בוטינסקי 29/);

const volunteer = new URLSearchParams({parent:'Volunteer',email:'v@example.org',consent:'yes',help:'Test'});
volunteer.append('committee','systems');
volunteer.append('committee','assessment');
const sendVolunteer = () => worker.fetch(new Request(origin+'/api/parents',{
  method:'POST',headers:{Origin:origin},body:volunteer
}),env);
assert.equal((await sendVolunteer()).status,200);
assert.equal(db.prepare("SELECT help FROM parent_group WHERE parent='Volunteer'").get().help,
  'ועדת מערכות ותהליכים ארגוניים\nועדת הוראה והערכה בעידן ה-AI\nTest');
volunteer.append('committee','invalid');
assert.equal((await sendVolunteer()).status,400);
for (const path of ['/slides','/deck/','/deck/p01.webp','/deck/p10.webp','/presentation.webp','/sapling.webp']) {
  const response = await worker.fetch(new Request(origin+path),env);
  assert.equal(response.status,200,path);
  if (path==='/deck/') {
    assert.equal(response.headers.get('x-frame-options'),'SAMEORIGIN');
    assert.doesNotMatch(response.headers.get('content-security-policy'),/unsafe-inline|unsafe-eval/);
    assert.match(await response.text(),/slidev:version/);
  }
}

// Every download that a page links to exists in static/, which Cloudflare serves without the Worker.
for (const path of ['/calendar','/slides']) {
  const page = await (await worker.fetch(new Request(origin+path),env)).text();
  const files = [...page.matchAll(/(?:href|src)="(\/downloads\/[^"]+)"/g)].map(match=>match[1]);
  assert.ok(files.some(file=>file.endsWith('.potx')),path);
  for (const file of files) assert.ok(readFileSync('static'+file).length > 0,file);
}
