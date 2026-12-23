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
  await door.getByLabel('Ticket code').fill(codes[0]);
  await door.getByRole('button', { name: 'Check in' }).click();
  await expect(door.getByTestId('checkin-result')).toContainText('Admit');
  await door.getByLabel('Ticket code').fill(codes[0]);
  await door.getByRole('button', { name: 'Check in' }).click();
  await expect(door.getByTestId('checkin-result')).toContainText('Already used');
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

test('non-admins cannot open the admin console', async ({ page }) => {
  await register(page, 'Casey');
  await page.goto('/admin');
  await expect(page).toHaveURL(/\/$/);
});
