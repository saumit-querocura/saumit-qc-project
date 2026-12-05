import { expect, test } from '@playwright/test';

const root = 'http://127.0.0.1:4173';
const repo = 'saumit-querocura/saumit-qc-project';
const tag = 'agram-android';
const version = '2.17.8';
const name = `Agram-Android-${version}.apk`;
const url = `https://github.com/${repo}/releases/download/${tag}/${name}`;
const release = {
  tag_name: tag, name: `Agram for Android v${version}`, draft: false, prerelease: false,
  assets: [{name, state:'uploaded', size:2700000, browser_download_url:url, digest:'sha256:' + 'c'.repeat(64)}],
};
const match = 'https://api.github.com/repos/' + repo + '/releases/tags/' + tag;
test.use({viewport:{width:360,height:780},hasTouch:true,isMobile:true,serviceWorkers:'block'});

test('Android site path shows the matching direct APK, checksum and browser fallback', async ({page}) => {
  await page.route(match, route=>route.fulfill({json:release}));
  await page.goto(root + '/home.html');
  await page.getByRole('link', {name:/Android View APK download/}).tap();
  const button=page.getByRole('link',{name:'Download Android app',exact:true});
  await expect(button).toHaveAttribute('href',url);
  await expect(page.getByRole('status')).toHaveText('Agram 2.17.8 · Signed APK · 2.7 MB');
  await page.getByText('Installer checksum (SHA-256)').tap();
  await expect(page.locator('#android-checksum')).toHaveText('c'.repeat(64));
  await expect(page.getByRole('link',{name:'Use Agram in your browser'})).toHaveAttribute('href','/app');
  expect(await page.locator('body').evaluate(e=>e.scrollWidth <= innerWidth)).toBeTruthy();
});

for(const [label, invalid] of [
  ['preview', {...release, prerelease:true}],
  ['foreign URL', {...release, assets:[{...release.assets[0], browser_download_url:'https://other.invalid/Agram.apk'}]}],
  ['missing digest', {...release, assets:[{...release.assets[0], digest:null}]}],
]) {
  test(`does not show a download for a ${label}`, async ({page}) => {
    await page.route(match, route=>route.fulfill({json:invalid}));
    await page.goto(root + '/android.html');
    await expect(page.getByRole('status')).toContainText('unavailable');
    await expect(page.locator('#android-install')).toBeHidden();
    await expect(page.getByRole('link',{name:'Use Agram in your browser'})).toBeVisible();
  });
}
