import { expect, test } from '@playwright/test';

const root = 'http://127.0.0.1:4173';
const repo = 'saumit-querocura/saumit-qc-project';
const tag = 'gappe-windows';
const version = '0.2.0';
const name = `Gappe-Setup-${version}-x64.exe`;
const url = `https://github.com/${repo}/releases/download/${tag}/${name}`;
const release = {
  tag_name: tag, name: `Gappé for Windows v${version}`, draft: false, prerelease: false,
  assets: [{name, state:'uploaded', size:98000000, browser_download_url:url, digest:'sha256:' + 'd'.repeat(64)}],
};
const match = 'https://api.github.com/repos/' + repo + '/releases/tags/' + tag;
test.use({serviceWorkers:'block'});

test('the home page links to Gappé for Windows, which offers the checked installer', async ({page}) => {
  await page.route(match, route=>route.fulfill({json:release}));
  await page.goto(root + '/home.html');
  await page.getByRole('link', {name:/New: Gappé private chat for your Windows laptop/}).click();
  await expect(page).toHaveURL(/\/gappe-windows\.html$/);
  const button = page.getByRole('link', {name:'Download for Windows', exact:true});
  await expect(button).toHaveAttribute('href', url);
  await expect(page.getByRole('status')).toHaveText('Gappé 0.2.0 · Windows 10 and 11 (64-bit) · 98 MB');
  await page.getByText('Installer checksum (SHA-256)').click();
  await expect(page.locator('#gappe-checksum')).toHaveText('d'.repeat(64));
  await expect(page.getByText('Profile → Linked devices → Link a laptop')).toBeVisible();
});

test('the Gappé button fits on a phone screen', async ({page}) => {
  await page.setViewportSize({width:360, height:780});
  await page.goto(root + '/home.html');
  await expect(page.getByRole('link', {name:/New: Gappé/})).toBeVisible();
  expect(await page.locator('body').evaluate(e=>e.scrollWidth <= innerWidth)).toBeTruthy();
});

for (const [label, invalid] of [
  ['preview', {...release, prerelease:true}],
  ['foreign URL', {...release, assets:[{...release.assets[0], browser_download_url:'https://other.invalid/Gappe.exe'}]}],
  ['missing digest', {...release, assets:[{...release.assets[0], digest:null}]}],
  ['renamed file', {...release, assets:[{...release.assets[0], name:'Gappe.exe'}]}],
]) {
  test(`does not offer a download for a ${label}`, async ({page}) => {
    await page.route(match, route=>route.fulfill({json:invalid}));
    await page.goto(root + '/gappe-windows.html');
    await expect(page.getByRole('status')).toContainText('unavailable');
    await expect(page.locator('#gappe-install')).toBeHidden();
  });
}

test('no release yet: the page says so instead of a broken link', async ({page}) => {
  await page.route(match, route=>route.fulfill({status:404, json:{message:'Not Found'}}));
  await page.goto(root + '/gappe-windows.html');
  await expect(page.getByRole('status')).toContainText('unavailable');
  await expect(page.locator('#gappe-install')).toBeHidden();
});
