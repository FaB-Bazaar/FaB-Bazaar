import { test, expect } from '@playwright/test';

// Decks to Beat opens on the current month plus the two before it ("Last 3
// months") when ANY format has featured decks in that span — one month alone
// was empty at the start of every month. Picking a month, or a ?date= link,
// shows that single month. Only when the whole span is empty in every format
// does the page revert to the latest month that has decks.

const ymKey = (year: number, month: number) => year * 12 + (month - 1);
const iso = (key: number) => `${Math.floor(key / 12)}-${String((key % 12) + 1).padStart(2, '0')}-01`;

test('opens on the last three months, with no date in the URL', async ({ page }) => {
  const now = new Date();
  const nowKey = ymKey(now.getFullYear(), now.getMonth() + 1);

  // Guard: the latest featured month must be inside the span, or the page
  // correctly reverts to one month and this scenario is vacuous — fail loudly.
  const latest = await (await page.request.get('/api/decks/featured-latest-month')).json();
  const latestKey = ymKey(latest.data.year, latest.data.month);
  expect(latestKey, 'local DB has no featured decks in the last 3 months').toBeGreaterThanOrEqual(nowKey - 2);

  const decksRequest = page.waitForRequest((r) => r.url().includes('/api/decks/community') && r.url().includes('featured=true'));
  const eventsRequest = page.waitForRequest((r) => r.url().includes('/api/decks/events'));
  await page.goto('/decks/to-beat');

  const decksUrl = new URL((await decksRequest).url());
  expect(decksUrl.searchParams.get('dateFrom')).toBe(iso(nowKey - 2));
  expect(decksUrl.searchParams.get('dateTo')).toBe(iso(nowKey + 1));
  expect(decksUrl.searchParams.get('month')).toBeNull();
  expect(new URL((await eventsRequest).url()).searchParams.get('months')).toBe('3');

  await expect(page.getByRole('button', { name: 'Last 3 months' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('input[type="month"]')).toHaveValue('');
  await expect(page.getByText(/\d+ decks? for \w+( \d{4})? – \w+ \d{4}/)).toBeVisible();
  expect(new URL(page.url()).searchParams.get('date')).toBeNull();
});

test('picking a month shows that month alone; "Last 3 months" goes back', async ({ page }) => {
  await page.goto('/decks/to-beat');
  const recent = page.getByRole('button', { name: 'Last 3 months' });
  await expect(recent).toHaveAttribute('aria-pressed', 'true');

  const monthRequest = page.waitForRequest((r) => r.url().includes('/api/decks/community') && r.url().includes('month=7'));
  await page.locator('input[type="month"]').fill('2026-07');
  const monthUrl = new URL((await monthRequest).url());
  expect(monthUrl.searchParams.get('year')).toBe('2026');
  expect(monthUrl.searchParams.get('dateFrom')).toBeNull();
  await expect(recent).toHaveAttribute('aria-pressed', 'false');
  await expect(page).toHaveURL(/date=july2026/);
  await expect(page.getByText(/for July 2026/)).toBeVisible();

  await recent.click();
  await expect(recent).toHaveAttribute('aria-pressed', 'true');
  await expect(page).not.toHaveURL(/date=/);
  await expect(page.locator('input[type="month"]')).toHaveValue('');
});

test('a ?date= link opens that single month', async ({ page }) => {
  await page.goto('/decks/to-beat?date=july2026');
  await expect(page.locator('input[type="month"]')).toHaveValue('2026-07');
  await expect(page.getByRole('button', { name: 'Last 3 months' })).toHaveAttribute('aria-pressed', 'false');
  await expect(page).toHaveURL(/date=july2026/);
});
