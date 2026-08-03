import { test, expect } from '@playwright/test';

const NAME = `పరీక్ష ${Date.now()}`;

test('a new customer typed on the daily sheet gets a ledger page and an index entry', async ({ page }) => {
  await page.goto('/daily');

  // Type a name that cannot exist yet, and take the create option.
  //
  // NOTE: the brief's original test used page.getByLabel('customer'/'bags'/'rate'),
  // matching the English aria-label text. Telugu is this app's default language
  // (by spec), so those fields' actual accessible names are Telugu ("కస్టమర్",
  // "సంచులు", "ధర") and getByLabel('customer') times out waiting for a match that
  // never appears -- confirmed by actually running it before making this change.
  // The inputs already carry data-testid="customer"/"bags"/"rate" for exactly this
  // reason (the same brief test already used getByTestId for 'amount'), so this
  // uses those instead: stable regardless of which language is active.
  // The dropdown's create option is reached by test id, not by its text: the main
  // navigation now has an "add customer" link carrying the same words, so matching
  // on text alone is ambiguous.
  await page.getByTestId('customer').fill(NAME);
  await page.getByTestId('create-customer').click();

  await page.getByTestId('bags').fill('40');
  await page.getByTestId('rate').fill('1420');
  await expect(page.getByTestId('amount')).toHaveText('₹56,800.00');

  await page.getByRole('button', { name: /సేవ్ & కొత్తది|Save & New/ }).click();

  // The row lands on today's sheet.
  await expect(page.getByText(NAME)).toBeVisible();

  // The customer now appears in the Telugu index under ప, with the balance.
  await page.goto('/index');
  await page.getByRole('button', { name: 'ప', exact: true }).click();
  await expect(page.getByText(NAME)).toBeVisible();
  await expect(page.getByText('₹56,800.00').first()).toBeVisible();

  // Opening the ledger shows the running balance on the row.
  await page.getByText(NAME).click();
  await expect(page.getByRole('heading', { name: NAME })).toBeVisible();
  await expect(page.getByText('₹56,800.00').first()).toBeVisible();
});
