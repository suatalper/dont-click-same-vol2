import { test as base, expect } from '@playwright/test';

const test = base.extend({
  clients: async ({ browser }, use) => {
    const contexts = [];
    const errors = [];
    await use(async (nickname, { code, route = '/lobby', lang = 'en', viewport } = {}) => {
      const context = await browser.newContext({ viewport });
      contexts.push(context);
      await context.addInitScript(({ nickname, lang }) => {
        sessionStorage.setItem('dcs_nickname', nickname);
        localStorage.setItem('dcs_lang', lang);
      }, { nickname, lang });
      const page = await context.newPage();
      page.on('pageerror', error => errors.push(error.message));
      await page.goto(`http://localhost:4321${route}${code ? `?code=${code}` : ''}`);
      await expect(page.getByText(nickname, { exact: true }).last()).toBeVisible();
      return { page, code: new URL(page.url()).searchParams.get('code') };
    });
    for (const context of contexts) await context.close();
    expect(errors).toEqual([]);
  },
});

async function startGame(host, guests) {
  for (const guest of guests) await guest.page.getByRole('button', { name: 'GET READY!', exact: true }).click();
  await host.page.getByRole('button', { name: /START GAME!/ }).click();
  for (const client of [host, ...guests]) {
    await expect(client.page.getByText('SURVIVE!', { exact: true })).toBeVisible({ timeout: 10000 });
  }
}

async function interrupt(page, { automatic = true, title = 'Connection lost' } = {}) {
  const socket = await page.evaluateHandle(async () => (await import('/src/lib/socket.js')).socket);
  const oldId = await socket.evaluate(socket => socket.id);
  if (!automatic) await socket.evaluate(socket => socket.io.reconnection(false));
  await page.context().setOffline(true);
  await socket.evaluate(socket => {
    socket.io.engine.close();
    // Exercise an input arriving before React has unmounted the old arena.
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Q' }));
  });
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
  expect(await socket.evaluate(socket => socket.sendBuffer.length)).toBe(0);
  return { socket, oldId };
}

async function restore(page, interrupted) {
  await page.context().setOffline(false);
  await expect(page.getByRole('status')).toHaveText('Connected again. You can try to rejoin the room.', { timeout: 10000 });
  expect(await interrupted.socket.evaluate(socket => socket.id)).not.toBe(interrupted.oldId);
  await expect(page.getByRole('heading', { name: 'Connection lost', exact: true })).toBeVisible();
}

test('guest reconnects from lobby, explicitly rejoins and plays a new game', async ({ clients }, testInfo) => {
  const host = await clients('Host');
  const guest = await clients('Guest', { code: host.code });
  const disconnected = await interrupt(guest.page);
  await expect(host.page.getByText('Guest', { exact: true })).toHaveCount(0);
  await expect(guest.page.getByRole('link', { name: 'Rejoin room', exact: true })).toHaveCount(0);
  await expect(guest.page.getByRole('link', { name: 'Return to Main Menu' })).toBeVisible();
  await restore(guest.page, disconnected);
  await guest.page.screenshot({ path: testInfo.outputPath('connection-lost-desktop.png') });
  const rejoin = guest.page.getByRole('link', { name: 'Rejoin room', exact: true });
  await expect(rejoin).toHaveAttribute('href', `/lobby?code=${host.code}`);
  await rejoin.click();
  await expect(guest.page.getByRole('button', { name: 'GET READY!', exact: true })).toBeVisible();
  await expect(host.page.getByText('Guest', { exact: true })).toBeVisible();
  await startGame(host, [guest]);
});

test('disconnect during active play removes the arena and allows rejoining the reset lobby', async ({ clients }) => {
  const host = await clients('Host');
  const guest = await clients('Guest', { code: host.code });
  await startGame(host, [guest]);
  const disconnected = await interrupt(guest.page);
  await expect(guest.page.getByText('SURVIVE!', { exact: true })).toHaveCount(0);
  await expect(host.page.getByRole('button', { name: /START GAME!/ })).toBeDisabled();
  await restore(guest.page, disconnected);
  await guest.page.keyboard.press('Q');
  expect(await disconnected.socket.evaluate(socket => socket.sendBuffer.length)).toBe(0);
  await guest.page.getByRole('link', { name: 'Rejoin room', exact: true }).click();
  await expect(guest.page.getByRole('button', { name: 'GET READY!', exact: true })).toBeVisible();
  await startGame(host, [guest]);
});

test('a disconnected host rejoins as a guest after host transfer', async ({ clients }) => {
  const host = await clients('Host');
  const guest = await clients('Guest', { code: host.code });
  const disconnected = await interrupt(host.page);
  await expect(guest.page.getByRole('button', { name: /START GAME!/ })).toBeVisible();
  await restore(host.page, disconnected);
  await host.page.getByRole('link', { name: 'Rejoin room', exact: true }).click();
  await expect(host.page.getByRole('button', { name: 'GET READY!', exact: true })).toBeVisible();
  await startGame(guest, [host]);
});

test('rejoining an ongoing game shows the server rejection instead of the old arena', async ({ clients }) => {
  const host = await clients('Host');
  const guest = await clients('Guest', { code: host.code });
  const third = await clients('Third', { code: host.code });
  await startGame(host, [guest, third]);
  const disconnected = await interrupt(guest.page);
  await restore(guest.page, disconnected);
  await guest.page.getByRole('link', { name: 'Rejoin room', exact: true }).click();
  await expect(guest.page.getByText('Oyun başlamış! / Game already in progress!', { exact: true })).toBeVisible();
  await expect(guest.page.getByRole('link', { name: 'Return to Main Menu' })).toBeVisible();
  await expect(guest.page.getByText('SURVIVE!', { exact: true })).toHaveCount(0);
  await expect(host.page.getByText(/ROUND \d+\/7/)).toBeVisible();
});

test('a room removed after the last player disconnects has a clear rejoin error', async ({ clients }) => {
  const host = await clients('Host');
  const disconnected = await interrupt(host.page);
  await restore(host.page, disconnected);
  await host.page.getByRole('link', { name: 'Rejoin room', exact: true }).click();
  await expect(host.page.getByText('Oda bulunamadı! / Room not found!', { exact: true })).toBeVisible();
  await expect(host.page.getByRole('link', { name: 'Return to Main Menu' })).toBeVisible();
});

test('manual reconnect remains available in Turkish on a mobile screen', async ({ clients }, testInfo) => {
  const host = await clients('Kurucu', { lang: 'tr', viewport: { width: 375, height: 812 } });
  const disconnected = await interrupt(host.page, { automatic: false, title: 'Bağlantı kesildi' });
  await host.page.context().setOffline(false);
  await host.page.getByRole('button', { name: 'Bağlantıyı tekrar dene', exact: true }).click();
  await expect(host.page.getByRole('status')).toHaveText('Bağlantı yeniden kuruldu. Odaya tekrar katılmayı deneyebilirsin.');
  await expect(host.page.getByRole('link', { name: 'Odaya tekrar katıl', exact: true })).toBeVisible();
  expect(await disconnected.socket.evaluate(socket => socket.id)).not.toBe(disconnected.oldId);
  await expect(host.page.getByRole('heading', { name: 'Bağlantı kesildi', exact: true })).toBeVisible();
  await host.page.screenshot({ path: testInfo.outputPath('connection-lost-mobile.png') });
});

test('the direct arena route uses the same connection recovery screen', async ({ clients }) => {
  const host = await clients('Host', { route: '/arena' });
  const disconnected = await interrupt(host.page);
  await restore(host.page, disconnected);
  await expect(host.page.getByRole('link', { name: 'Rejoin room', exact: true })).toHaveAttribute('href', `/lobby?code=${host.code}`);
});
