import { expect, test } from '@playwright/test';
import { mkdir, rm } from 'node:fs/promises';
import path from 'node:path';

test('storefront loads fixture images and supports multi-photo product galleries', async ({ page }) => {
  const listingResponse = await page.request.get('http://127.0.0.1:4173/api/v1/products?limit=100&page=1');
  expect(listingResponse.ok()).toBe(true);
  const listings = (await listingResponse.json()).products as Array<{ id: string; title: string; images: string[]; imageUrls: string[]; imageUrl?: string }>;
  const imageListing = listings.find((item) => item.title === 'Browser test listing 1');
  expect(imageListing?.imageUrls).toHaveLength(2);
  expect(imageListing?.images).toEqual(imageListing?.imageUrls);
  expect(imageListing?.imageUrl).toBe(imageListing?.imageUrls[0]);
  const detailResponse = await page.request.get(`http://127.0.0.1:4173/api/v1/products/${imageListing!.id}`);
  expect(detailResponse.ok()).toBe(true);
  expect((await detailResponse.json()).product).toMatchObject({
    images: imageListing!.imageUrls,
    imageUrls: imageListing!.imageUrls,
    imageUrl: imageListing!.imageUrls[0],
  });

  const failedImages: string[] = [];
  page.on('requestfailed', (request) => { if (request.resourceType() === 'image') failedImages.push(request.url()); });
  page.on('response', (response) => { if (response.request().resourceType() === 'image' && response.status() >= 400) failedImages.push(response.url()); });

  await page.goto('/');
  const homeImage = page.locator('main img').first();
  await expect.poll(() => homeImage.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0)).toBe(true);
  await mkdir('test-results/screenshots', { recursive: true });
  await page.screenshot({ path: 'test-results/screenshots/image-loading-home.png', fullPage: true, animations: 'disabled' });

  await page.goto('/shop');
  await expect.poll(() => page.locator('main img').evaluateAll((images) => images.some((image) => (image as HTMLImageElement).complete && (image as HTMLImageElement).naturalWidth > 0))).toBe(true);
  await page.screenshot({ path: 'test-results/screenshots/image-loading-shop.png', fullPage: true, animations: 'disabled' });
  const fallback = page.getByRole('img', { name: /photo unavailable/i }).first();
  await expect(fallback).toBeVisible();
  const fallbackBox = await fallback.boundingBox();
  expect(fallbackBox?.height).toBeGreaterThan(100);
  expect(failedImages.some((url) => url.includes('/api/v1/uploads/'))).toBe(true);

  await page.getByRole('button', { name: 'View Browser test listing 11' }).click();
  await expect(page).toHaveURL(/\/products\//);
  await expect.poll(() => page.locator('main img').first().evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0)).toBe(true);
  await expect.poll(() => page.getByRole('button', { name: 'View Product photo full screen' }).evaluate((button) => Number(getComputedStyle(button).opacity))).toBeGreaterThan(0.99);
  await page.screenshot({ path: 'test-results/screenshots/image-loading-product.png', fullPage: true, animations: 'disabled' });
  await page.goto(`/products/${imageListing!.id}`);
  await expect(page.getByRole('heading', { name: 'Browser test listing 1', exact: true })).toBeVisible();
  const secondPhoto = page.getByRole('button', { name: 'Select photo 2 of 2 for Browser test listing 1' });
  await expect(secondPhoto).toBeVisible();
  await secondPhoto.click();
  await expect(page.getByRole('button', { name: 'View Product photo 2 full screen' })).toBeVisible();
});
const widths = [
  { width: 1440, height: 1000 },
  { width: 1280, height: 900 },
  { width: 768, height: 1024 },
  { width: 390, height: 844 },
];

test('home, navigation, catalog search/filters, product detail and protected routes', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'GOSH home' })).toBeVisible();
  await expect(page.locator('h1').first()).toBeVisible();
  await page.getByRole('button', { name: 'mens', exact: true }).click();
  await expect(page).toHaveURL(/\/shop\?category=mens/);
  await page.getByRole('button', { name: 'Shop all' }).first().click();
  await expect(page).toHaveURL(/\/shop/);
  await expect(page.getByRole('heading', { name: 'Blue cotton shirt fixture' })).toBeVisible();
  await page.getByRole('button', { name: 'Filters' }).click();
  await page.getByLabel('Maximum price').fill('2200');
  await page.getByLabel('Minimum price').fill('2200');
  await page.getByLabel('Size').selectOption({ label: 'L' });
  await expect(page.getByText('1 listing')).toBeVisible();
  await expect(page.getByRole('button', { name: /Remove filter/ })).toHaveCount(4);
  await page.getByRole('button', { name: 'Clear all filters' }).click();
  await page.getByRole('button', { name: 'Search items' }).click();
  await page.getByRole('searchbox', { name: 'Search by item, category, brand, or size' }).fill('Blue cotton');
  await page.getByRole('button', { name: 'Submit search' }).click();
  await expect(page).toHaveURL(/q=Blue/);
  await expect(page.getByRole('heading', { name: 'Blue cotton shirt fixture' })).toBeVisible();
  await page.getByRole('button', { name: 'View Blue cotton shirt fixture' }).click();
  await expect(page).toHaveURL(/\/products\/[a-f\d]{24}/);
  await expect(page.getByRole('heading', { name: 'Blue cotton shirt fixture' })).toBeVisible();

  await page.goto('/account');
  await expect(page.getByRole('heading', { name: /sign in|welcome/i })).toBeVisible();
  const catalog = await page.request.get('http://127.0.0.1:4173/api/v1/products');
  const { products } = await catalog.json() as { products: Array<{ id: string }> };
  await page.addInitScript((productId: string) => localStorage.setItem('gosh-cart', JSON.stringify([{ productId }])), products[0].id);
  await page.goto('/checkout');
  await expect(page.getByRole('heading', { name: 'Checkout', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: /sign in to checkout|create an account to checkout/i })).toBeVisible();
  await page.goto('/admin');
  await expect(page.getByText(/administrator|sign in|access denied/i)).toBeVisible();
});

test('registration, account session, login/logout, wishlist and cart navigation', async ({ page }) => {
  const email = `buyer-${Date.now()}@browser.test`;
  await page.goto('/register');
  await page.getByLabel('Name').fill('Browser Buyer');
  await page.getByLabel('Email', { exact: true }).fill('seller@browser.test');
  await page.locator('input[type="password"]').fill('BrowserTest!2026');
  await page.getByRole('button', { name: 'Create buyer account' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.locator('input[type="password"]').fill('BrowserTest!2026');
  await page.getByRole('button', { name: 'Create buyer account' }).click();
  await expect(page).toHaveURL('/account');
  await expect(page.getByText(email, { exact: true })).toBeVisible();
  await page.getByLabel('Your name').fill('Browser Buyer Updated');
  await page.getByRole('button', { name: 'Save name' }).click();
  await expect(page.getByRole('heading', { name: 'Hello, Browser Buyer Updated' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Main navigation' }).getByRole('button', { name: 'Browser Buyer Updated' })).toBeVisible();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL('/');
  await page.goto('/login');
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.locator('input[type="password"]').fill('BrowserTest!2026');
  await page.locator('#main-content').getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL('/account');
  await expect(page.getByRole('navigation', { name: 'Main navigation' }).getByRole('button', { name: 'Browser Buyer Updated' })).toBeVisible();

  await page.goto('/shop');
  await page.getByRole('button', { name: 'Add to wishlist' }).first().click();
  await page.getByRole('button', { name: /^Wishlist/ }).first().click();
  await expect(page.getByRole('heading', { name: /wishlist/i })).toBeVisible();
  await page.getByRole('button', { name: /^Shopping bag/ }).first().click();
  await expect(page.getByRole('heading', { name: 'Shopping bag' })).toBeVisible();
});

test('seller studio navigation and mobile navigation dialog', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email', { exact: true }).fill('seller@browser.test');
  await page.locator('input[type="password"]').fill('BrowserTest!2026');
  await page.locator('#main-content').getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL('/account');
  await page.getByRole('button', { name: /Sell with GOSH/ }).first().click();
  await expect(page.getByRole('heading', { name: 'Your GOSH listings' })).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const trigger = page.getByRole('button', { name: 'Open navigation menu' });
  await trigger.click();
  const dialog = page.getByRole('dialog', { name: 'Navigation menu' });
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Shift+Tab');
  await expect(dialog.locator(':focus')).toBeVisible();
  const focusVisible = await page.evaluate(() => (document.activeElement as HTMLElement).matches(':focus-visible'));
  expect(focusVisible).toBe(true);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test('seller uploads multiple photos, displays them, and keeps them when editing', async ({ page }) => {
  const uploadedImageUrls: string[] = [];
  try {
    await page.goto('/login');
    await page.getByLabel('Email', { exact: true }).fill('seller@browser.test');
    await page.locator('input[type="password"]').fill('BrowserTest!2026');
    await page.locator('#main-content').getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL('/account');
    await page.goto('/seller');

    const title = `Uploaded photos ${Date.now()}`;
    await page.getByLabel('Title').fill(title);
    await page.getByLabel('Description').fill('A photo upload fixture for the isolated browser suite.');
    await page.getByLabel('Price (₹)').fill('125.50');
    await page.getByLabel(/Photos \(0\/5/).setInputFiles(['assets/images/black_top.jpeg', 'assets/images/black_top.jpeg']);
    await expect(page.getByRole('region', { name: 'Preview and arrange listing photos' }).getByRole('button', { name: /Remove photo/ })).toHaveCount(2);
    const uploadResponsePromises = Array.from({ length: 2 }, () => page.waitForResponse((response) =>
      response.url().includes('/api/v1/seller/products/images') && response.request().method() === 'POST' && response.status() === 201,
    ));
    await page.getByRole('button', { name: 'Submit for review' }).click();
    const uploadResults = await Promise.all(uploadResponsePromises);
    uploadedImageUrls.push(...await Promise.all(uploadResults.map(async (response) => (await response.json() as { imageUrl: string }).imageUrl)));

    const listing = page.getByRole('listitem').filter({ hasText: title });
    const photo = listing.locator('img');
    await expect(photo).toBeVisible();
    await expect.poll(() => photo.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0)).toBe(true);
    expect(uploadedImageUrls).toHaveLength(2);
    for (const uploadedImageUrl of uploadedImageUrls) {
      expect(uploadedImageUrl).toMatch(/^\/api\/v1\/uploads\//);
      const imageResponse = await page.request.get(`http://127.0.0.1:4173${uploadedImageUrl}`);
      expect(imageResponse.status()).toBe(200);
      expect(imageResponse.headers()['cross-origin-resource-policy']).toBe('cross-origin');
    }
    const initialSource = await photo.getAttribute('src');
    expect(initialSource).toBeTruthy();

    await listing.getByRole('button', { name: 'Edit' }).click();
    await expect(page.getByRole('region', { name: 'Preview and arrange listing photos' }).getByRole('button', { name: /Remove photo/ })).toHaveCount(2);
    await page.getByLabel('Description').fill('Updated details while retaining the original product photos.');
    await page.getByRole('button', { name: 'Update listing' }).click();
    const updatedListing = page.getByRole('listitem').filter({ hasText: title });
    await expect(updatedListing.locator('img')).toHaveAttribute('src', initialSource!);
  } finally {
    for (const uploadedImageUrl of uploadedImageUrls) {
      const match = uploadedImageUrl.match(/^\/api\/v1\/uploads\/([a-f\d]{24})\/([a-f\d-]{36}\.(?:jpg|png|webp))$/i);
      if (match) await rm(path.join('server', 'uploads', match[1]!, match[2]!), { force: true });
    }
  }
});

test('responsive screenshots, no horizontal overflow and basic automated accessibility assertions', async ({ page }) => {
  await mkdir('test-results/screenshots', { recursive: true });
  const cases = [
    ['home', '/'], ['shop', '/shop'], ['category', '/shop?category=womens'],
    ['product', '/shop'], ['cart', '/cart'], ['checkout', '/checkout'],
    ['account', '/account'], ['register', '/register'],
  ] as const;

  for (const viewport of widths) {
    await page.setViewportSize(viewport);
    for (const [name, route] of cases) {
      await page.goto(route);
      if (name === 'product') {
        const productCard = page.getByRole('button', { name: /View Browser test listing/ }).first();
        const productTitle = ((await productCard.getAttribute('aria-label')) || '').replace(/^View /, '');
        await productCard.click();
        await expect(page).toHaveURL(/\/products\//);
        await expect(page.getByRole('heading', { name: productTitle, level: 1, exact: true })).toBeVisible();
        await expect(page.getByRole('button', { name: 'Add to bag' })).toBeVisible();
      }
      if (name === 'checkout') await expect(page.getByText(/bag is empty/)).toBeVisible();
      else await expect(page.locator('main h1')).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `test-results/screenshots/${viewport.width}-${name}.png`, fullPage: true, animations: 'disabled' });
      const dimensions = await page.evaluate(() => ({ width: document.documentElement.scrollWidth, viewport: window.innerWidth }));
      expect(dimensions.width, `${name} at ${viewport.width}px overflows horizontally`).toBeLessThanOrEqual(dimensions.viewport);
      const h1Count = await page.locator('main h1').count();
      expect(h1Count, `${name} at ${viewport.width}px should have one primary heading`).toBeLessThanOrEqual(1);
      const unlabeledControls = await page.locator('main button').evaluateAll((buttons) => buttons.filter((button) => !button.getAttribute('aria-label') && !button.textContent?.trim() && !button.querySelector('svg[aria-hidden="true"]')).length);
      expect(unlabeledControls, `${name} has unlabeled buttons`).toBe(0);
    }
  }

  await page.goto('/register');
  const unlabeledInputs = await page.locator('#main-content input').evaluateAll((inputs) => inputs.filter((input) => {
    const element = input as HTMLInputElement;
    return !(element.labels?.length || element.getAttribute('aria-label') || element.getAttribute('aria-labelledby'));
  }).length);
  expect(unlabeledInputs).toBe(0);
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => (document.activeElement as HTMLElement).matches(':focus-visible'))).toBe(true);

  const ctaContrast = await page.getByRole('button', { name: 'Create buyer account' }).evaluate((element) => {
    const parse = (value: string) => value.match(/[\d.]+/g)?.map(Number) || [];
    const foreground = parse(getComputedStyle(element).color);
    const background = parse(getComputedStyle(element).backgroundColor);
    const luminance = ([red, green, blue]: number[]) => [red, green, blue].map((channel) => channel / 255).map((channel) => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4).reduce((sum, channel, index) => sum + channel * [0.2126, 0.7152, 0.0722][index], 0);
    const values = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
    return (values[0] + 0.05) / (values[1] + 0.05);
  });
  expect(ctaContrast).toBeGreaterThanOrEqual(4.5);
});
