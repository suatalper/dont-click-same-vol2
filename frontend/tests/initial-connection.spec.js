import { test, expect } from '@playwright/test';

const backend = 'http://localhost:3001/socket.io/**';
const connectionError = 'Could not connect to the server. Check your connection and try again.';

async function openLobby(page, { code, lang = 'en' } = {}) {
  await page.addInitScript(lang => {
    sessionStorage.setItem('dcs_nickname', 'Waiting Player');
    localStorage.setItem('dcs_lang', lang);
  }, lang);
  await page.goto(`http://localhost:4321/lobby${code ? `?code=${code}` : ''}`);
}

async function countEntries(page) {
  await page.evaluate(async () => {
    const { socket } = await import('/src/lib/socket.js');
    window.entryRequests = [];
    socket.onAnyOutgoing(event => {
      if (event === 'create_room' || event === 'join_room') window.entryRequests.push(event);
    });
  });
}

test('a failed initial connection shows an error and retry creates exactly one room', async ({ page }) => {
  await page.route(backend, route => route.abort());
  await openLobby(page);
  await expect(page.getByText(connectionError, { exact: true })).toBeVisible();
  await expect(page.getByText('Connecting to server...', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Return to Main Menu' })).toBeVisible();
  await countEntries(page);
  await page.unroute(backend);
  await page.getByRole('button', { name: 'Retry connection', exact: true }).click();
  await expect(page.getByText('Waiting Player', { exact: true }).last()).toBeVisible();
  await expect(page.getByText('1/10', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => window.entryRequests)).toEqual(['create_room']);
});

test('automatic transport recovery does not silently retry an abandoned room entry', async ({ page }) => {
  await page.route(backend, route => route.abort());
  await openLobby(page);
  await expect(page.getByText(connectionError, { exact: true })).toBeVisible();
  await countEntries(page);
  await page.unroute(backend);
  await page.evaluate(async () => (await import('/src/lib/socket.js')).connectSocket());
  await expect.poll(() => page.evaluate(async () => (await import('/src/lib/socket.js')).socket.connected)).toBe(true);
  await expect(page.getByText(connectionError, { exact: true })).toBeVisible();
  expect(await page.evaluate(() => window.entryRequests)).toEqual([]);
  await page.getByRole('button', { name: 'Retry connection', exact: true }).click();
  await expect(page.getByText('Waiting Player', { exact: true }).last()).toBeVisible();
  expect(await page.evaluate(() => window.entryRequests)).toEqual(['create_room']);
});

test('an unresponsive connection leaves the loading screen within the deadline', async ({ page }) => {
  await page.clock.install();
  await page.route(backend, () => {});
  await openLobby(page);
  await expect(page.getByText('Connecting to server...', { exact: true })).toBeVisible();
  await page.clock.fastForward(15000);
  await expect(page.getByRole('button', { name: 'Retry connection', exact: true })).toBeVisible();
  await expect(page.getByText('Connecting to server...', { exact: true })).toHaveCount(0);
});

test('retry preserves the requested room and nickname on a Turkish mobile screen', async ({ page, browser }, testInfo) => {
  const hostContext = await browser.newContext();
  try {
    const host = await hostContext.newPage();
    await host.goto('http://localhost:4321/lobby');
    await expect(host).toHaveURL(/\?code=[A-Z0-9]{5}/);
    const code = new URL(host.url()).searchParams.get('code');
    await page.setViewportSize({ width: 375, height: 812 });
    await page.route(backend, route => route.abort());
    await openLobby(page, { code, lang: 'tr' });
    await expect(page.getByText('Sunucuya bağlanılamadı. Bağlantını kontrol edip tekrar dene.', { exact: true })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('initial-connection-error-mobile.png') });
    await page.unroute(backend);
    await page.getByRole('button', { name: 'Bağlantıyı tekrar dene', exact: true }).click();
    await expect(page.getByRole('button', { name: 'HAZIR OL!', exact: true })).toBeVisible();
    await expect(page.getByText(code, { exact: true })).toBeVisible();
    await expect(host.getByText('Waiting Player', { exact: true })).toBeVisible();
  } finally {
    await hostContext.close();
  }
});
