import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import worker from './worker.mjs';
import { renderCommunity } from './community.mjs';
import { richText, withLinks, withoutLinks } from "./rich-text.mjs";
import { escapeHtml } from "./http.mjs";
import { neighborhoodOf, placeKey, unknownNeighborhood } from "./neighborhoods.mjs";

const db = new DatabaseSync(':memory:');
for (const file of readdirSync('migrations').sort()) db.exec(readFileSync('migrations/'+file,'utf8'));
const origin = 'https://example.org';
const env = {
  SITE_ORIGIN: origin, ACCEPT_SUBMISSIONS:'true', DATA_CONTROLLER:'Test', SCHOOL_CONTACT:'a@example.org',
  PUBLIC_RATE:{limit:()=>({success:true})},
  DB: {
    prepare: sql => ({bind: (...args)=>({run:()=>db.prepare(sql).run(...args),all:()=>({results:db.prepare(sql).all(...args)})})}),
    batch: statements => statements.map(s=>s.run())
  }
};
for (const path of ['/', '/community','/teachers','/faculty','/calendar','/interest','/sitemap.xml','/llms.txt']) {
  const res = await worker.fetch(new Request(origin+path), env);
  assert.equal(res.status,200);
  assert.doesNotMatch(await res.text(), /{{[A-Z_]+}}/);
}
const submit = (path, data) => worker.fetch(new Request(origin+'/api/'+path,{
  method:'POST',headers:{Origin:origin},body:new URLSearchParams({parent:'Test',consent:'yes',...data})
}),env);
const child = {student:'A',grade:'ז׳',school:'אלון',familiarity:'אחר',city:'Test',street:'Test',house:'1',parent_id:'123456789'};
for (const path of ['interest','parents']) {
  assert.equal((await submit(path,child)).status,400);
  assert.equal((await submit(path,{...child,email:'bad'})).status,400);
  assert.equal((await submit(path,{...child,email:'test@example.org'})).status,200);
  assert.equal((await submit(path,{...child,house:'2',phone:'050-0000000'})).status,200);
}
assert.deepEqual(db.prepare('SELECT house FROM interest').all().map(r=>r.house),['1']);
assert.equal(db.prepare('SELECT house FROM interest_updates').get().house,'2');
assert.equal(db.prepare('SELECT count(*) n FROM parent_group').get().n,2);
// The two answers of 0016_interest_school.sql are saved, and a form without them is refused.
assert.deepEqual({...db.prepare('SELECT current_school, familiarity FROM interest').get()},{current_school:'אלון',familiarity:'אחר'});
assert.equal((await submit('interest',{...child,student:'B',email:'b@example.org',familiarity:'x'})).status,400);
assert.equal((await submit('interest',{...child,student:'B',email:'b@example.org',school:''})).status,400);
// The school comes from the list, or is typed after choosing "אחר".
assert.equal((await submit('interest',{...child,student:'C',email:'c@example.org',school:'Not listed'})).status,400);
assert.equal((await submit('interest',{...child,student:'C',email:'c@example.org',school:'אחר'})).status,400);
assert.equal((await submit('interest',{...child,student:'C',email:'c@example.org',school:'אחר',school_other:'בית ספר ברעננה'})).status,200);
assert.equal(db.prepare("SELECT current_school FROM interest WHERE student = 'C'").get().current_school,'בית ספר ברעננה');
const interestPage = await (await worker.fetch(new Request(origin+'/interest'), env)).text();
assert.match(interestPage, /<select name="school" id="school" required>.*<option>אלון<\/option>.*<option value="אחר">/s);
// Until the owner runs 0016 in production, the form is still saved, without the two answers.
{
  const old = new DatabaseSync(':memory:');
  for (const file of readdirSync('migrations').sort().filter(file=>file<'0016')) old.exec(readFileSync('migrations/'+file,'utf8'));
  const oldEnv = {...env, DB: {
    prepare: sql => ({bind: (...args)=>({run:()=>old.prepare(sql).run(...args),all:()=>({results:old.prepare(sql).all(...args)})})}),
    batch: statements => statements.map(s=>s.run())
  }};
  const res = await worker.fetch(new Request(origin+'/api/interest',{method:'POST',headers:{Origin:origin},
    body:new URLSearchParams({parent:'Test',consent:'yes',...child,email:'o@example.org'})}),oldEnv);
  assert.equal(res.status,200);
  assert.equal(old.prepare('SELECT count(*) n FROM interest').get().n,1);
}
// Brothers and sisters share a parent ID and are all counted. A repeated form for one of them is an update.
const family = {...child,parent_id:'987654321',email:'f@example.org'};
const total = table => db.prepare(`SELECT count(*) n FROM ${table}`).get().n;
const [children, updates] = [total('interest'), total('interest_updates')];
for (const student of ['נועה כהן','דן כהן','מאיה בר-לב']) assert.equal((await submit('interest',{...family,student})).status,200);
assert.equal(total('interest'),children+3);
assert.equal(total('interest_updates'),updates);
for (const change of [{student:'נועה'},{student:'דן כהן',house:'7'},{student:'מאיה בר לב',house:'8'},{student:'דן כהן'}])
  assert.equal((await submit('interest',{...family,...change})).status,200);
assert.equal(total('interest'),children+3);
assert.deepEqual(db.prepare(`SELECT i.student FROM interest_updates u JOIN interest i ON i.fingerprint = u.original_fingerprint
  WHERE u.parent_id = '987654321' ORDER BY u.id`).all().map(r=>r.student),['נועה כהן','דן כהן','מאיה בר-לב','דן כהן']);
assert.deepEqual(db.prepare("SELECT count(parent_id) first, count(sibling_parent_id) others FROM interest WHERE '987654321' IN (parent_id, sibling_parent_id)").all().map(r=>({...r})),[{first:1,others:2}]);
await Promise.all(['טל לוי','גל לוי'].map(student=>submit('interest',{...family,parent_id:'111111118',student})));
assert.equal(total('interest'),children+5);
const events = [3,1,2].map(n=>({title:'event'+n,start:'2030-01-0'+n+'T09:00:00Z',location:'A'}));
const view = renderCommunity(x=>x,{events,materials:[]},Date.parse('2030-01-02'));
assert.match(view.NEXT,/event2/);
assert.match(view.NEXT,/11:00/);
assert.doesNotMatch(view.EVENTS,/event1/);
assert.match(view.EVENTS,/event2.*event3/);
assert.equal(neighborhoodOf('רעננה','אחוזה','1'),'');
assert.equal(neighborhoodOf('הרצליה','רחוב שאינו ברשימה','1'),unknownNeighborhood);
assert.equal(placeKey(' רח׳  ז\'בוטינסקי '),'ז בוטינסקי');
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
async function meetingAt(time, query = "") {
  const clock = Date.now;
  try {
    Date.now = () => Date.parse(time);
    const response = await worker.fetch(new Request(origin + reveal.NEXT_URL + query), env);
    assert.equal(response.status, 200);
    return await response.text();
  } finally {
    Date.now = clock;
  }
}
const beforeMidnight = '2026-12-27T21:59:59Z';
const midnight = '2026-12-27T22:00:00Z';
for (const invitation of [await meetingAt(beforeMidnight), await meetingAt(beforeMidnight, '?view=summary'), await meetingAt(midnight, '?view=event')]) {
  assert.ok(invitation.includes('href="?view=event" aria-current="page"'));
  assert.match(invitation, /שאלות שכדאי להביא/);
  assert.doesNotMatch(invitation, /families-2026-12-27.pdf/);
}
const html = await meetingAt(midnight, '?view=summary');
const legacy = await worker.fetch(new Request(origin + reveal.NEXT_URL + '?utm_source=shared&email=omit'), env);
assert.equal(legacy.status, 302);
assert.equal(legacy.headers.get('location'), reveal.NEXT_URL + '?view=summary&utm_source=shared');
assert.match(await meetingAt(midnight, '?view=event'), /לסיכום המפגש ולמצגת/);
assert.ok(html.includes('href="?view=summary" aria-current="page"'));
assert.doesNotMatch(html, /{{[A-Z_]+}}/);
assert.equal(html.match(/<details>\s*<summary>[^<]+<\/summary>\s*<div class="event-text"><p>[^<]+<\/p>/g)?.length, 13);
assert.match(html, /href="https:\/\/wa\.me\/972549319574"/);
assert.match(html, /<div class="actions">.*href="\/interest"/);
assert.match(html, /ז׳בוטינסקי 29/);
assert.ok(html.includes('href="/deck/meeting/"'));
assert.ok(html.includes('href="/downloads/families-2026-12-27.pdf"'));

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
// A teacher who wants to join leaves details, with the same checks as the other forms.
const teacher = {name:'Teacher',email:'t@example.org',school:'middle',subjects:'Math',about:'One\r\nTwo'};
for (const change of [{name:''},{email:''},{email:'bad'},{school:'toString'},{school:''},{subjects:''},{subjects:'x'.repeat(201)},{about:'x'.repeat(1001)},{consent:'no'},{website:'bot'}])
  assert.equal((await submit('teachers',{...teacher,...change})).status,400,JSON.stringify(change));
assert.equal(total('teacher_applications'),0);
assert.equal((await submit('teachers',teacher)).status,200);
assert.deepEqual({...db.prepare('SELECT name, phone, email, school, subjects, about, notice_version FROM teacher_applications').get()},
  {name:'Teacher',phone:null,email:'t@example.org',school:'middle',subjects:'Math',about:'One\nTwo',notice_version:'teacher-contact-v1'});
for (const path of ['/slides','/deck/','/deck/meeting/','/deck/p01.webp','/deck/p10.webp']) {
  const response = await worker.fetch(new Request(origin+path),env);
  assert.equal(response.status,200,path);
  if (path.startsWith('/deck/') && path.endsWith('/')) {
    assert.equal(response.headers.get('x-frame-options'),'SAMEORIGIN');
    assert.doesNotMatch(response.headers.get('content-security-policy'),/unsafe-inline|unsafe-eval/);
    assert.match(await response.text(),/slidev:version/);
  }
}

// /slides lists the decks. Each card links to its deck, so it opens without the popup script too.
{
  const page = await (await worker.fetch(new Request(origin+'/slides'),env)).text();
  const decks = [...page.matchAll(/<a class="button" href="([^"]+)" target="_blank" data-slides="(\d+)" data-deck="[^"]+"/g)].map(match=>match.slice(1));
  assert.deepEqual(decks,[['/deck/meeting/','24'],['/deck/','10']]);
  assert.match(page,/<dialog class="deck-popup"/);
  const slides = [...page.matchAll(/src="(\/images\/deck-[^"]+)"/g)].map(match=>match[1]);
  assert.equal(slides.length,8);
  for (const file of slides) assert.ok(readFileSync('static'+file).length > 0,file);
}

// Every download that a page links to exists in static/, which Cloudflare serves without the Worker.
for (const path of ['/slides']) {
  const page = await (await worker.fetch(new Request(origin+path),env)).text();
  const files = [...page.matchAll(/(?:href|src)="(\/downloads\/[^"]+)"/g)].map(match=>match[1]);
  assert.ok(files.some(file=>file.endsWith('.potx')),path);
  for (const file of files) assert.ok(readFileSync('static'+file).length > 0,file);
}

// Every page names the site icons, and the icon files exist in static/.
for (const path of ['/','/pedagogy','/interest','/thanks','/community','/teachers','/faculty','/calendar','/slides','/events/2026-12-27?view=summary','/deck/','/admin']) {
  const page = await (await worker.fetch(new Request(origin+path),env)).text();
  const icons = [...page.matchAll(/<link rel="(?:icon|apple-touch-icon)"[^>]*href="([^"]+)"/g)].map(match=>match[1]);
  assert.ok(icons.includes('/favicon.ico'),path);
  for (const icon of icons) assert.ok(readFileSync('static'+icon).length > 0,path+' '+icon);
}
// An event with a start time keeps its schedule until midnight in Israel.
const timed = { title:'Timed', start:'2026-12-27T19:45:00+02:00', location:'', note:'Schedule' };
const during = iso => renderCommunity(x=>x, { events:[timed], materials:[] }, Date.parse(iso), timed);
for (const iso of ['2026-12-27T18:30:00Z','2026-12-27T21:59:59Z']) {
  assert.match(during(iso).EVENT_NOTE, /<p>Schedule<\/p>/);
  assert.match(during(iso).NEXT, /Timed/);
}
assert.match(during('2026-12-27T22:00:00Z').EVENT_NOTE, /<p>המפגש עבר\.<\/p>/);
assert.doesNotMatch(during('2026-12-27T22:00:00Z').EVENT_NOTE, /Schedule/);
assert.doesNotMatch(during('2026-12-27T22:00:00Z').EVENTS, /Timed/);

// Addresses in the text of an event become links. The text around them stays, and nothing in it becomes markup.
const link = (href, shown) => `<a href="${href}"><bdi dir="ltr">${shown}</bdi></a>`;
for (const [value, html] of [
  ['ראו https://a.example/b?c=1&d=2.', 'ראו ' + link('https://a.example/b?c=1&amp;d=2', 'a.example/b?c=1&amp;d=2') + '.'],
  ['(http://a.example/x)', '(' + link('https://a.example/x', 'a.example/x') + ')'],
  ['ב־www.a.example, או hertzel.co.il!', 'ב־' + link('https://www.a.example/', 'www.a.example') + ', או ' + link('https://hertzel.co.il/', 'hertzel.co.il') + '!'],
  ['https://a.example/wiki/A_(b)', link('https://a.example/wiki/A_(b)', 'a.example/wiki/A_(b)')],
  ['info@a.example.org', link('mailto:info@a.example.org', 'info@a.example.org')],
  ['https://a.example/"><script>x</script>', link('https://a.example/', 'a.example') + '&quot;&gt;&lt;script&gt;x&lt;/script&gt;'],
  ['javascript:alert(1) 20.12.2026 3.5 וכו.', 'javascript:alert(1) 20.12.2026 3.5 וכו.'],
  ['https://user:pass@a.example https://', 'https://user:pass@a.example https://'],
]) assert.equal(withLinks(value, escapeHtml), html, value);
const planned = richText('Come\nearly\n\n20:00 · A <b>\n20:30 - hertzel.co.il\n\nhttps://calendar.app.google/x', escapeHtml);
assert.equal(planned, '<p>Come<br>early</p><ol class="schedule"><li><time>20:00</time><span>A &lt;b&gt;</span></li><li><time>20:30</time><span>' +
  link('https://hertzel.co.il/', 'hertzel.co.il') + '</span></li></ol><p><a class="secondary" href="https://calendar.app.google/x">פתיחה ביומן Google ↗</a></p>');
assert.equal(withoutLinks('Join: https://a.example/b.'), 'Join: .');

// Every page has a title and a description for search and sharing, and every image it names is in static/.
const pages = ['/','/pedagogy','/interest','/community','/teachers','/faculty','/calendar','/slides','/events/2026-12-27?view=summary'];
const live = path => worker.fetch(new Request(origin+path),env);
for (const path of pages) {
  const page = await (await live(path)).text();
  for (const tag of ['name="description"','property="og:title"','property="og:description"','property="og:url"','property="og:image"'])
    assert.equal(page.split('<meta '+tag+' content="').length, 2, path+' '+tag);
  assert.doesNotMatch(page, /content=""/, path);
  assert.match(page, /<a class="skip" href="#main">[^]*id="main"/, path);
  const files = [...page.matchAll(/\/images\/[\w-]+\.(?:webp|jpg)/g)].map(match=>match[0]);
  assert.ok(files.length > 0, path);
  for (const file of files) assert.ok(readFileSync('static'+file).length > 0, path+' '+file);
}
assert.match(await (await live('/')).text(), /srcset="\/images\/meadow-480\.webp 480w, .*meadow\.webp 1254w"/);

// The event data for search engines cannot close its script tag early.
const risky = renderCommunity(x=>x, { events:[], materials:[] }, Date.parse('2026-12-01'),
  { title:'</script><b>', start:'2026-12-27T19:45:00+02:00', location:'School, Street 1', note:'', url:'/events/9' }, origin).EVENT_DATA;
assert.equal(risky.split('</script>').length, 2);
assert.equal(JSON.parse(risky.slice(risky.indexOf('{'), -'</script>'.length)).name, '</script><b>');

// Scripts and styles named with their current version are kept for a year. Others are checked again soon.
const style = (await (await live('/')).text()).match(/\/school-style-v15\.css\?v=\w+/)[0];
assert.match((await live(style)).headers.get('cache-control'), /immutable/);
assert.doesNotMatch((await live('/school-style-v15.css?v=old')).headers.get('cache-control'), /immutable/);
assert.equal((await live('/interest')).headers.get('cache-control'), 'no-store');
assert.equal((await live('/')).headers.get('cache-control'), 'no-cache');

// Old and mistyped addresses lead somewhere useful.
const goesTo = async (address, status, location) => {
  const response = await worker.fetch(new Request(address), env);
  assert.deepEqual([response.status, response.headers.get('location')], [status, location], address);
};
await goesTo('http://example.org/interest?a=1', 301, 'https://example.org/interest?a=1');
await goesTo(origin+'/calendar/', 301, '/calendar');
// The parents' page and the two pages that joined others keep their addresses, with the label of a printed code.
await goesTo(origin+'/parents', 301, '/community#join');
await goesTo(origin+'/parents/?utm_source=qr', 301, '/community?utm_source=qr#join');
await goesTo(origin+'/school/community', 301, '/community');
await goesTo(origin+'/community.html', 301, '/community');
await goesTo(origin+'/school/team?utm_source=qr', 301, '/faculty?utm_source=qr#pre');
await goesTo(origin+'/team.html', 301, '/faculty#pre');
await goesTo(origin+'/meadow.webp', 301, '/images/meadow.webp');
await goesTo(origin+'//example.com/', 404, null);
const missing = await live('/missing');
assert.equal(missing.status, 404);
assert.match(await missing.text(), /<title>העמוד לא נמצא/);

// The footer of every page links to all inner pages, and the word the school chose not to use stays out.
const inner = ['/pedagogy','/faculty','/teachers','/community','/calendar','/slides','/interest'];
for (const path of [...pages,'/thanks','/missing']) {
  const page = await (await live(path)).text();
  const footer = page.slice(page.indexOf('<footer'), page.indexOf('</footer>'));
  for (const link of inner) assert.ok(footer.includes('href="'+link+'"'), path+' '+link);
  assert.equal(footer.includes('aria-current="page"'), inner.includes(path), path);
}
for (const path of [...pages,'/llms.txt'])
  assert.doesNotMatch(await (await live(path)).text(), /ליב[הת]/, path);
