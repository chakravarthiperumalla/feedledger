import { test, expect } from '@playwright/test';

const MILL = `మిల్లు ${Date.now()}`;

/**
 * The purchase chain end to end in a real browser: record a delivery against a supplier
 * created on the spot, and prove it lands in the supplier's ledger, raises the feed's
 * stock, and shows up in the purchase report.
 *
 * Test ids are used rather than labels for the same reason the sales spec gives: Telugu
 * is the default language, so the accessible names are Telugu and matching English text
 * would never resolve.
 */
test('a purchase posts to the supplier, raises stock, and reaches the report', async ({ page }) => {
  await page.goto('/daily');

  // The daily screen opens on Sales; the purchase half is behind the toggle.
  await page.getByTestId('mode-PURCHASE').click();
  await expect(page.getByTestId('supplier')).toBeVisible();

  // Read the first feed's current stock before buying anything, so the assertion below
  // is against this run's real starting figure rather than a hardcoded number that any
  // earlier test run would invalidate.
  await page.goto('/products');
  const feedRow = page.locator('tbody tr').first();
  const feedName = ((await feedRow.locator('td').nth(1).textContent()) ?? '').trim();
  const stockBefore = Number(((await feedRow.locator('td').nth(5).textContent()) ?? '0').trim());

  await page.goto('/daily');
  await page.getByTestId('mode-PURCHASE').click();
  await page.getByTestId('supplier').fill(MILL);
  await page.getByTestId('create-supplier').click();
  await page.getByTestId('purchase-invoice').fill('MILL-E2E-1');
  await page.getByTestId('purchase-feed').selectOption({ index: 1 });

  // Picking a feed must NOT fill in a rate -- there is no automatic pricing anywhere.
  await expect(page.getByTestId('purchase-rate')).toHaveValue('');

  await page.getByTestId('purchase-bags').fill('20');
  await page.getByTestId('purchase-rate').fill('1300');
  await expect(page.getByTestId('purchase-amount')).toHaveText('₹26,000.00');

  await page.getByRole('button', { name: /సేవ్ & కొత్తది|Save & New/ }).click();

  // The row lands on the day's purchase sheet, under the mill just created.
  await expect(page.getByText(MILL)).toBeVisible();
  await expect(page.getByText('MILL-E2E-1')).toBeVisible();

  // The supplier now carries what the shop owes them.
  await page.goto('/suppliers');
  await expect(page.getByText(MILL)).toBeVisible();
  await expect(page.getByText('₹26,000.00').first()).toBeVisible();

  // Stock rose by the bags delivered.
  await page.goto('/products');
  const stockAfter = Number(
    ((await page.locator('tbody tr').first().locator('td').nth(5).textContent()) ?? '0').trim(),
  );
  expect(stockAfter).toBe(stockBefore + 20);

  // And the delivery shows up in the month's purchase report against that feed.
  await page.goto('/reports/purchases');
  await expect(page.getByText(feedName, { exact: false }).first()).toBeVisible();
});
