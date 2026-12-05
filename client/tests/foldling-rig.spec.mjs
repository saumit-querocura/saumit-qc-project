import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

const base = 'http://127.0.0.1:4174';
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
test.use({ viewport: { width: 390, height: 834 }, isMobile:true, hasTouch:true });

async function seed(page, request) {
  const user = await request.post(base + '/api/auth/register', { data: {
    name: 'Leena Rao', email: `rig-${randomUUID()}@test.invalid`, password:'paper violet rain',
  } });
  expect(user.status()).toBe(201);
  const { token } = await user.json();
  const h = { Authorization:`Bearer ${token}` };
  const workspace = await request.post(base + '/api/teams', { headers:h, data:{name:'Rig studio',timezone:'UTC'} });
  expect(workspace.ok()).toBeTruthy();
  const { team } = await workspace.json();
  const data = await request.get(base + '/api/bootstrap', {headers:{...h,'X-Team':String(team.id)}});
  const { me } = await data.json();
  await page.addInitScript(({token,id,who,v})=>{
    // Nine acts per performer; draw the prop scene (index seven), not the ordinary nap.
    Math.random = () => .85;
    localStorage.setItem('qc.token',token);
    localStorage.setItem('qc.team',String(id));
    localStorage.setItem('qc.welcomed.'+who,'1');
    localStorage.setItem('qc.launchDone.'+id,'1');
    localStorage.setItem('qc.seenVersion.'+who,v);
  },{token,id:team.id,who:me.id,v:version});
  await page.clock.install();
  await page.goto(base+'/app');
}

async function waitForActor(page, actor) {
  await expect(actor).toBeVisible();
  await actor.scrollIntoViewIfNeeded();
  await actor.evaluate(el=>new Promise(resolve=>{
    const observer = new IntersectionObserver(([entry])=>{
      if (entry.intersectionRatio < .65) return;
      observer.disconnect();
      resolve();
    },{threshold:.65});
    observer.observe(el);
  }));
  await page.clock.runFor(8750);
}
async function isolatePermanentCast(page){
  await page.addStyleTag({content:'.foldling-perch {display:none !important}'});
}
const nav = page=>page.getByRole('navigation',{name:'Main',exact:true});

test('Veylo lights the bulb and follows it with independent eyes and hand', async ({page,request})=>{
  await seed(page,request);
  await nav(page).getByRole('button',{name:'My work'}).tap();
  const actor = page.locator('.foldling-perch [data-character-name=Veylo]');
  await waitForActor(page,actor);
  await expect(actor.locator('[data-prop=bulb]')).toBeVisible();
  await expect(actor.locator('.cast-right-hand')).toHaveCSS('animation-name','hold-and-reach');
  await expect(actor.locator('.face-pupil-track').first()).toHaveCSS('animation-name','follow-work');
  await expect(actor.locator('.prop-light')).toHaveCSS('animation-name','lamp-switch');
});

test('Mimri settles onto a couch with feet tucked under a blanket', async ({page,request})=>{
  await seed(page,request);
  await isolatePermanentCast(page);
  await page.getByRole('button',{name:'Plan my day'}).tap();
  const actor = page.locator('.empty-art [data-character-name=Mimri]').first();
  await waitForActor(page,actor);
  await expect(actor.locator('[data-prop=couch]')).toBeVisible();
  await expect(actor.locator('[data-prop=blanket]')).toBeVisible();
  await expect(actor.locator('.cast-left-foot')).toHaveCSS('animation-name','couch-feet');
  await expect(actor.locator('.foldling-face')).toHaveAttribute('data-expression','sleepy');
});

test('Brackit holds an open book and tracks the page as it turns', async ({page,request})=>{
  await seed(page,request);
  await isolatePermanentCast(page);
  await nav(page).getByRole('button',{name:'More'}).tap();
  await page.getByRole('dialog',{name:'Explore workspace'}).getByRole('button',{name:'Team board',exact:true}).tap();
  await waitForActor(page,page.locator('.board-empty-phone [data-character-name=Brackit]').first());
  const actor = page.locator('[data-routine=stack-book]');
  await expect(actor).toHaveCount(1);
  await expect(actor.locator('[data-prop=book]')).toBeVisible();
  await expect(actor.locator('.prop-book-page')).toHaveCSS('animation-name','turn-page');
  await expect(actor.locator('.cast-left-hand')).toHaveCSS('animation-name','book-left');
  await expect(actor.locator('.cast-right-hand')).toHaveCSS('animation-name','book-right');
  await expect(actor.locator('.cast-right-foot')).toHaveCSS('animation-name','soft-plant');
  await expect(actor.locator('.face-pupil-track').first()).toHaveCSS('animation-name','reading-eyes');
});
