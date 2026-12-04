import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { LOCAL_FOCUS_TRACKS, ONLINE_FOCUS_TRACKS, FOCUS_MUSIC_ORIGIN } from '../src/components/focus-tracks.js';

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const base = 'http://127.0.0.1:4174';
const fixtureAudio = readFileSync(new URL('../public/audio/cloud-watching.mp3', import.meta.url));

test('focus radio plays bundled audio without the network, loads the opt-in catalog and can recover', async ({ page, request }) => {
  const remoteRequests = [];
  const remotePattern = FOCUS_MUSIC_ORIGIN + '/audio/**';
  let reachable = true;
  await page.route(remotePattern, async (route) => {
    remoteRequests.push(route.request().url());
    if (reachable) await route.fulfill({ contentType:'audio/mpeg', body: fixtureAudio });
    else await route.abort('internetdisconnected');
  });
  const signup = await request.post(base+'/api/auth/register', {data:{name:'Test Music',email:`music-${Date.now()}@test.invalid`,password:'silver kite orange'}});
  expect(signup.status()).toBe(201);
  const {token} = await signup.json();
  const Authorization = 'Bearer '+token;
  const teamResponse = await request.post(base+'/api/teams',{headers:{Authorization},data:{name:'Audio test',timezone:'UTC'}});
  expect(teamResponse.ok()).toBeTruthy();
  const {team} = await teamResponse.json();
  const headers={Authorization,'X-Team':String(team.id)};
  const {me} = await (await request.get(base+'/api/bootstrap',{headers})).json();
  await request.post(base+'/api/tasks',{headers,data:{title:'Review schedule',assignee_ids:[me.id]}});
  await page.addInitScript(({token,id,user,version})=>{
    localStorage.setItem('qc.token',token);
    localStorage.setItem('qc.team',String(id));
    localStorage.setItem('qc.welcomed.'+user,'1');
    localStorage.setItem('qc.seenVersion.'+user,version);
    localStorage.setItem('qc.launchDone.'+id,'1');
  },{token,id:team.id,user:me.id,version});
  const app = await page.goto(base+'/app');
  expect(app.headers()['content-security-policy']).toContain('https://purrplecat-audio.pages.dev/audio/');
  await page.getByRole('button',{name:'Focus on next task',exact:true}).click();
  const radio = page.getByRole('region',{name:'Focus music'});
  const audio = radio.locator('audio');
  const play = radio.getByRole('button',{name:'Play focus music'});
  await radio.getByText('Choose a track',{exact:true}).click();
  const trackPicker = radio.getByRole('combobox',{name:'Track selection'});
  await expect(trackPicker.locator('option')).toHaveCount(15);
  await trackPicker.selectOption(String(LOCAL_FOCUS_TRACKS.length-1));
  await radio.getByRole('button',{name:'Next track'}).click();
  await expect(trackPicker).toHaveValue('0');
  await play.click();
  await expect.poll(() => audio.evaluate(el=>el.currentTime)).toBeGreaterThan(0);
  expect(remoteRequests).toEqual([]);
  await radio.getByRole('button',{name:'Pause focus music'}).click();

  await trackPicker.selectOption({label:ONLINE_FOCUS_TRACKS[0].title});
  expect(remoteRequests).toEqual([]);
  await play.click();
  await expect.poll(() => audio.evaluate(el=>el.currentTime)).toBeGreaterThan(0);
  expect(remoteRequests[0]).toBe(ONLINE_FOCUS_TRACKS[0].stream);
  reachable = false;
  await radio.getByRole('button',{name:'Next track'}).click();
  await expect(radio.getByRole('status')).toContainText('This online track couldn');
  await radio.getByRole('button',{name:'Play a bundled track'}).click();
  await expect.poll(() => audio.evaluate(el=>el.currentTime)).toBeGreaterThan(0);
  await expect(trackPicker).toHaveValue('0');
});
