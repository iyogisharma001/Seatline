import { expect, test, type Page } from '@playwright/test';

/**
 * The whole product in one journey, against a seeded database:
 * sign up → pick seats → declined payment → successful retry → QR tickets →
 * seats show as sold to other buyers → staff check-in admits each ticket once.
 */

const EVENT = '/events/midnight-frequencies';
const { ADMIN_EMAIL = '', ADMIN_PASSWORD = '' } = process.env;

async function register(page: Page, name: string) {
  const email = `${name.toLowerCase()}-${Date.now()}@e2e.test`;
  await page.goto(`/register?next=${encodeURIComponent(EVENT)}`);
  await fillRegistration(page, name, email);
}

async function fillRegistration(page: Page, name: string, email = `${name.toLowerCase()}-${Date.now()}@e2e.test`) {
  await page.getByLabel('Name').fill(name);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.waitForURL(`**${EVENT}`);
}

test('buyer books seats end to end and staff admit the tickets once', async ({ page, browser }) => {
  expect(ADMIN_EMAIL && ADMIN_PASSWORD, 'set ADMIN_EMAIL and ADMIN_PASSWORD, then seed').toBeTruthy();
  await register(page, 'Riley');
  await expect(page.getByRole('heading', { name: 'Midnight Frequencies' })).toBeVisible();

  // Pick the first two free seats in the standard section.
  const free = page.locator('button[data-seat]:not([disabled])');
  const labels: string[] = [];
  for (let i = 0; i < 2; i++) {
    const seat = free.nth(20 + i);
    labels.push((await seat.getAttribute('data-seat'))!);
    await seat.click();
  }
  await expect(page.getByRole('button', { name: 'Hold 2 seats' })).toBeEnabled();
  await page.getByRole('button', { name: 'Hold 2 seats' }).click();

  await page.waitForURL('**/checkout/**');
  await expect(page.getByRole('heading', { name: 'Checkout' })).toBeVisible();
  await expect(page.getByTestId('countdown')).toHaveText(/^0?\d:\d\d$/);
  for (const label of labels) await expect(page.getByText(`Seat ${label}`)).toBeVisible();

  // A declined card keeps the hold, so the buyer can try again.
  await page.getByLabel('Simulate a declined card').check();
  await page.getByRole('button', { name: /^Pay / }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'declined' })).toBeVisible();
  await page.getByLabel('Simulate a declined card').uncheck();
  await page.getByRole('button', { name: /^Pay / }).click();

  await page.waitForURL('**/orders/**');
  await expect(page.getByText('Payment confirmed')).toBeVisible();
  await expect(page.getByTestId('ticket')).toHaveCount(2);
  const codes = await page.getByTestId('ticket-code').allTextContents();
  expect(codes).toHaveLength(2);

  // Another buyer sees those seats as sold.
  const other = await browser.newContext();
  const otherPage = await other.newPage();
  await otherPage.goto(EVENT);
  for (const label of labels) await expect(otherPage.locator(`button[data-seat="${label}"]`)).toBeDisabled();
  await other.close();

  // Door staff admit the first ticket exactly once.
  const staff = await browser.newContext();
  const door = await staff.newPage();
  await door.goto('/login?next=/admin/check-in');
  await door.getByLabel('Email').fill(ADMIN_EMAIL);
  await door.getByLabel('Password').fill(ADMIN_PASSWORD);
  await door.getByRole('button', { name: 'Sign in' }).click();
  await door.waitForURL('**/admin/check-in');
  // The account is called Admin too, so the name is left out next to the Admin link.
  await expect(door.getByRole('navigation', { name: 'Main' }).getByText('Admin', { exact: true })).toHaveCount(1);
  const button = await door.getByRole('button', { name: 'Check in' }).boundingBox();
  expect(button!.height).toBeLessThan(60); // one line of text
  await door.getByLabel('Ticket code').fill(codes[0]);
  await door.getByRole('button', { name: 'Check in' }).click();
  await expect(door.getByTestId('checkin-result')).toContainText('Admit');
  await door.getByLabel('Ticket code').fill(codes[0]);
  await door.getByRole('button', { name: 'Check in' }).click();
  await expect(door.getByTestId('checkin-result')).toContainText(/Already used at \d+:\d\d [AP]M IST/);
  await staff.close();

  // The buyer's ticket wallet shows the check-in.
  await page.goto('/tickets');
  await expect(page.getByText('CHECKED IN')).toHaveCount(1);
});

test('signed-out visitors are sent to sign in before holding seats', async ({ page }) => {
  await page.goto(EVENT);
  await page.locator('button[data-seat]:not([disabled])').first().click();
  await page.getByRole('button', { name: 'Hold 1 seat' }).click();
  await page.waitForURL('**/login?next=*');
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
});

test('prices are in rupees and the seat map total is the checkout total', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('main')).toContainText('₹799');
  await expect(page.locator('body')).not.toContainText('$');

  await register(page, 'Asha');
  await expect(page.getByText('₹799 to ₹1,999')).toBeVisible();
  await expect(page.getByText('plus ₹30 booking fee a seat')).toBeVisible();
  // One line per tier, even when some sold seats still carry an older price.
  await expect(page.getByRole('list', { name: 'Key' }).getByRole('listitem')).toHaveText(['Premium ₹1,999', 'Standard ₹799', 'Your pick', 'On hold', 'Sold']);

  await page.locator('button[data-seat][aria-label*="Premium"]:not([disabled])').first().click();
  await page.locator('button[data-seat][aria-label*="Standard"]:not([disabled])').first().click();
  await expect(page.getByTestId('total')).toHaveText('₹2,858'); // 1,999 + 799 + 2 × 30
  await expect(page.locator('body')).not.toContainText('$');
  await page.getByRole('button', { name: 'Hold 2 seats' }).click();
  await page.waitForURL('**/checkout/**');
  await expect(page.locator('dl dd')).toHaveText(['₹2,798', '₹60', '₹2,858']);
  await expect(page.getByRole('button', { name: 'Pay ₹2,858' })).toBeVisible();
  await expect(page.locator('body')).not.toContainText('$');
  await page.getByRole('button', { name: 'Cancel and release seats' }).click();
  await page.waitForURL(`**${EVENT}`);
});

/** Picks free seats by position and returns their labels. */
async function pick(page: Page, positions: number[]) {
  const free = page.locator('button[data-seat]:not([disabled])');
  const labels = await Promise.all(positions.map(async (n) => (await free.nth(n).getAttribute('data-seat'))!));
  for (const label of labels) await page.locator(`button[data-seat="${label}"]`).click();
  return labels;
}

const picked = (page: Page) => page.locator('button[data-seat][aria-pressed="true"]');

test('seats picked while signed out survive registration, except any taken meanwhile', async ({ page, browser }) => {
  await page.goto(EVENT);
  const [first, second, taken] = await pick(page, [30, 31, 32]);
  await page.getByRole('button', { name: 'Hold 3 seats' }).click();
  await page.waitForURL('**/login?next=*');
  await page.getByRole('link', { name: 'Create an account' }).click();
  await page.waitForURL('**/register?next=*');

  // Someone else holds one of the seats while this buyer fills in the form.
  const other = await browser.newContext();
  const rival = await other.newPage();
  await register(rival, 'Rival');
  await rival.locator(`button[data-seat="${taken}"]`).click();
  await rival.getByRole('button', { name: 'Hold 1 seat' }).click();
  await rival.waitForURL('**/checkout/**');

  await fillRegistration(page, 'Morgan');
  await expect(page.getByRole('status')).toHaveText(`Seat ${taken} is no longer available, so we removed it from your selection.`);
  await expect(picked(page)).toHaveCount(2);
  for (const label of [first, second]) await expect(page.locator(`button[data-seat="${label}"]`)).toHaveAttribute('aria-pressed', 'true');

  // A dropped connection keeps the selection and says what to do.
  await page.route('**/api/orders', (r) => r.abort());
  await page.getByRole('button', { name: 'Hold 2 seats' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'press Hold again' })).toBeVisible();
  await page.unroute('**/api/orders');
  await page.getByRole('button', { name: 'Hold 2 seats' }).click();
  await page.waitForURL('**/checkout/**');

  // The hold took over, so once it is released nothing is left selected.
  await page.getByRole('button', { name: 'Cancel and release seats' }).click();
  await page.waitForURL(`**${EVENT}`);
  await expect(page.getByRole('button', { name: 'Select seats' })).toBeVisible();
  await page.reload();
  await expect(picked(page)).toHaveCount(0);

  await rival.getByRole('button', { name: 'Cancel and release seats' }).click();
  await rival.waitForURL(`**${EVENT}`);
  await other.close();
});

test('picked seats survive sign-in when the browser blocks session storage', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'sessionStorage', { get() { throw new DOMException('Blocked', 'SecurityError'); } });
  });
  await page.goto(EVENT);
  const [label] = await pick(page, [40]);
  await page.getByRole('button', { name: 'Hold 1 seat' }).click();
  await page.getByRole('link', { name: 'Create an account' }).click();
  await page.waitForURL('**/register?next=*');
  await fillRegistration(page, 'Avery');
  await expect(page.locator(`button[data-seat="${label}"]`)).toHaveAttribute('aria-pressed', 'true');
});

test.describe('from a browser in New York', () => {
  test.use({ timezoneId: 'America/New_York' });

  test('an event entered as 8 PM starts at 8 PM at the venue', async ({ page, request }) => {
    await page.goto('/login?next=/admin/events/new');
    await page.getByLabel('Email').fill(ADMIN_EMAIL);
    await page.getByLabel('Password').fill(ADMIN_PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.waitForURL('**/admin/events/new');
    await expect(page.getByText('Local time at the venue (Asia/Kolkata)')).toBeVisible();

    const year = new Date().getFullYear() + 1;
    await page.getByLabel('Title').fill('Timezone check');
    await page.getByLabel('Description').fill('Created by the browser tests.');
    await page.getByLabel('Starts at').fill(`${year}-12-24T20:00`);
    await page.getByLabel('Publish').selectOption('DRAFT'); // keeps it off the public listing
    await page.getByRole('button', { name: 'Create event' }).click();
    await page.waitForURL('**/events/timezone-check-*');
    await expect(page.getByText('8:00 PM IST')).toBeVisible();
    await expect(page.getByText(`24 Dec ${year}`)).toBeAttached(); // phone layout of the same date

    // It is a draft, so nobody else learns its title, not even from the preview tags or image.
    const hidden = await request.get(page.url());
    expect(hidden.status()).toBe(404);
    expect(await hidden.text()).not.toContain('Timezone check');
    expect((await request.get(`${page.url()}/opengraph-image`)).status()).toBe(404);
  });
});

test('non-admins cannot open the admin console', async ({ page }) => {
  await register(page, 'Casey');
  await page.goto('/admin');
  await expect(page).toHaveURL(/\/$/);
  expect((await page.request.get('/api/admin/events')).status()).toBe(403);
});

test('anyone can see the organiser view, but nothing private and no controls', async ({ page, request }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'See the organiser view' }).click();
  await expect(page.getByRole('heading', { name: 'Organiser view' })).toBeVisible();
  await expect(page.locator('tbody tr')).toHaveCount(6);
  await expect(page.locator('tbody')).toContainText('On sale');
  await expect(page.locator('main').locator('button, select, input, form')).toHaveCount(0);
  await expect(page.getByText('Recent activity')).toHaveCount(0);

  // What the server sends, as a page and as client-navigation data: more can be in there than on the screen.
  for (const headers of [{}, { RSC: '1' }] as Record<string, string>[]) {
    const body = await (await request.get('/organiser', { headers })).text();
    expect(body).toContain('Midnight Frequencies');
    // Buyers, the admin, the draft and the activity types left by the tests above.
    for (const secret of ['Riley', 'Rival', 'Other buyers', '@e2e.test', '@demo.test', ADMIN_EMAIL, 'Timezone check', 'order.paid', 'ticket.checked_in']) {
      expect(body).not.toContain(secret);
    }
  }

  // The real console stays shut.
  await page.goto('/admin');
  await expect(page).toHaveURL(/\/login\?next=/);
  const locked = await Promise.all([
    request.get('/api/admin/events'),
    request.post('/api/admin/events', { data: {} }),
    request.patch('/api/admin/events/any', { data: { status: 'CANCELLED' } }),
    request.post('/api/admin/check-in', { data: { code: 'ABCD' } }),
  ]);
  expect(locked.map((r) => r.status())).toEqual([401, 401, 401, 401]);
});

test.describe('shared links', () => {
  const pages = [
    { path: '/', title: 'Seatline · Live event tickets', description: /Pick your exact seat/ },
    { path: '/organiser', title: 'Organiser view · Seatline', description: /view-only look/ },
    { path: EVENT, title: 'Midnight Frequencies · Seatline', description: /^₹799 to ₹1,999\. \w{3}, \w{3} \d+, \d{4}, 8:00 PM IST at Lumen Concert Hall, Bengaluru\./ },
  ];
  for (const { path, title, description } of pages) {
    test(`${path} has a title, description and image for previews`, async ({ page, request }) => {
      // The last one is not on the list of preview bots Next.js knows, so it proves the tags reach everyone.
      for (const bot of ['LinkedInBot/1.0', 'WhatsApp/2.23', 'TelegramBot (like TwitterBot)', 'SomeNewApp/1.0']) {
        const html = await (await request.get(path, { headers: { 'user-agent': bot } })).text();
        const head = html.slice(0, html.indexOf('</head>'));
        for (const tag of ['og:title', 'og:description', 'og:image', 'twitter:card']) expect(head, `${tag} for ${bot}`).toContain(`"${tag}"`);
      }
      await page.goto(path);
      const meta = (name: string) => page.locator(`meta[property="${name}"], meta[name="${name}"]`);
      await expect(page).toHaveTitle(title);
      for (const name of ['og:title', 'twitter:title']) await expect(meta(name)).toHaveAttribute('content', title);
      for (const name of ['description', 'og:description', 'twitter:description']) await expect(meta(name)).toHaveAttribute('content', description);
      await expect(meta('twitter:card')).toHaveAttribute('content', 'summary_large_image');

      const url = new URL((await meta('og:image').getAttribute('content'))!); // throws unless it is a full address
      expect(url.pathname).toMatch(path === '/' ? /^\/opengraph-image/ : new RegExp(`^${path}/opengraph-image`));
      const image = await request.get(url.pathname + url.search);
      expect(image.headers()['content-type']).toBe('image/png');
      const png = await image.body();
      expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
    });
  }

  test('the site has an icon', async ({ page, request }) => {
    await page.goto('/');
    const icons = await page.locator('link[rel="icon"], link[rel="apple-touch-icon"]').evaluateAll((links) => links.map((l) => l.getAttribute('href')!));
    expect(icons).toHaveLength(3);
    for (const href of icons) expect((await request.get(href)).headers()['content-type']).toMatch(/^image\//);
  });
});
