import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test("home page exposes account setup and a strict CSP", async ({ page }) => {
  const response = await page.goto("/");

  expect(response?.status()).toBe(200);
  await expect(page.getByRole("main")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Your place starts with a profile." })).toBeVisible();
  await expect(page.getByRole("link", { name: "Create account" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();
  await expect(page.getByLabel("Account setup status")).toContainText("Email sign-in");
  await expect(page.getByLabel("Account setup status")).not.toContainText("Google");
  const logo = page.locator('img[src="/ahoya-logo.png"]');
  await expect(logo).toBeVisible();
  await expect
    .poll(() => logo.evaluate((image) => (image as HTMLImageElement).naturalWidth))
    .toBeGreaterThan(0);

  const headers = await response?.allHeaders();
  expect(headers?.["content-security-policy"]).toContain("'strict-dynamic'");
  expect(headers?.["x-content-type-options"]).toBe("nosniff");
  expect(headers?.["x-request-id"]).toBeTruthy();
});

test("home page remains usable at 320 CSS pixels and has no axe violations", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 780 });
  await page.goto("/");

  await expect(page.getByRole("main")).toBeVisible();
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(320);

  const accessibility = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(accessibility.violations).toEqual([]);
});

test("health endpoint reports process liveness", async ({ request }) => {
  const response = await request.get("/health");

  expect(response.status()).toBe(200);
  await expect(response).toBeOK();
  expect(await response.json()).toEqual({ status: "ok" });
});

test("on-device OCR worker and English language model are served locally", async ({ request }) => {
  const worker = await request.get("/ocr/worker.min.js");
  const language = await request.get("/ocr/lang/eng.traineddata.gz");

  expect(worker.status()).toBe(200);
  expect(worker.headers()["content-type"]).toContain("javascript");
  expect(language.status()).toBe(200);
  expect(language.headers()["content-type"]).toContain("application/gzip");
});

test("profile API does not expose an unauthenticated account", async ({ request }) => {
  const response = await request.get("/api/profile");

  expect(response.status()).toBe(401);
  expect(await response.json()).toMatchObject({ code: "UNAUTHENTICATED" });

  const accountExport = await request.get("/api/account/export");
  expect(accountExport.status()).toBe(401);
  expect(await accountExport.json()).toMatchObject({ code: "UNAUTHENTICATED" });
});

test("sign-up and sign-in pages expose email password forms", async ({ page }) => {
  await page.goto("/signup");
  await expect(page.getByRole("heading", { name: "Create your Ahoya account" })).toBeVisible();
  await expect(page.getByLabel("Email")).toBeVisible();
  await expect(page.locator('input[name="password"]')).toBeVisible();
  await expect(page.getByLabel("Confirm password")).toBeVisible();
  await expect(page.getByRole("button", { name: "Create account" })).toBeEnabled();

  await page.goto("/signin");
  await expect(page.getByRole("heading", { name: "Sign in to Ahoya" })).toBeVisible();
  await expect(page.getByLabel("Email")).toBeVisible();
  await expect(page.getByLabel("Password")).toBeVisible();

  await page.goto("/forgot-password");
  await expect(page.getByRole("heading", { name: "Reset your password" })).toBeVisible();
});

test("protected pages send signed-out members to sign-in with a callback", async ({ page }) => {
  await page.goto("/feed");
  await expect(page).toHaveURL(/\/signin\?callbackUrl=\/feed$/);
  await expect(page.getByRole("heading", { name: "Sign in to Ahoya" })).toBeVisible();

  await page.goto("/onboarding");
  await expect(page).toHaveURL(/\/signin\?callbackUrl=\/onboarding$/);
  await expect(page.getByRole("heading", { name: "Sign in to Ahoya" })).toBeVisible();

  await page.goto("/u/Some_User");
  await expect(page).toHaveURL(/\/signin\?callbackUrl=%2Fu%2Fsome_user$/);
});

test("auth pages fit a 320px viewport without axe violations", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 780 });
  for (const path of ["/signup", "/signin", "/forgot-password"]) {
    await page.goto(path);
    const width = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(width).toBeLessThanOrEqual(320);
    const accessibility = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(accessibility.violations).toEqual([]);
  }
});

test("sign-in callback cannot leave the site and forms never submit by GET", async ({ page }) => {
  for (const callback of [
    "//evil.example",
    "/%09/evil.example",
    "/%0A/evil.example",
    "/%0D/evil.example",
    "https://evil.example",
    "/\\evil.example",
  ]) {
    await page.goto(`/signin?callbackUrl=${encodeURIComponent(callback)}`);
    await expect(page.getByRole("heading", { name: "Sign in to Ahoya" })).toBeVisible();
    expect(new URL(page.url()).hostname).toBe("127.0.0.1");
  }
  await page.goto("/signup");
  await expect(page.locator("form")).toHaveAttribute("method", "post");
  await page.goto("/signin");
  await expect(page.locator("form")).toHaveAttribute("method", "post");
});

test("legal pages hydrate under the CSP nonce and metadata routes respond", async ({ page, request }) => {
  for (const path of ["/privacy", "/terms", "/cookies", "/id-processing"]) {
    const response = await page.goto(path);
    expect(response?.status()).toBe(200);
    await expect(page.getByRole("main")).toBeVisible();
  }
  // The cookie notice is client-rendered; dismissing it proves hydration ran.
  await page.goto("/privacy");
  const notice = page.getByRole("button", { name: "Got it" });
  await expect(notice).toBeVisible();
  await notice.click();
  await expect(notice).toBeHidden();

  const robots = await request.get("/robots.txt");
  expect(robots.status()).toBe(200);
  expect(await robots.text()).toContain("Disallow: /api/");
  const icon = await request.get("/icon.svg");
  expect(icon.status()).toBe(200);
  expect(icon.headers()["content-type"]).toContain("image/svg+xml");
  const sitemap = await request.get("/sitemap.xml");
  expect(sitemap.status()).toBe(200);
});

test("sign-up form collects name and consent and states mail limits honestly", async ({ page }) => {
  await page.goto("/signup");
  await expect(page.getByLabel("Your name")).toBeVisible();
  await expect(page.getByLabel(/I accept the terms of service/)).toBeVisible();
  await expect(page.getByLabel(/I accept the privacy notice/)).toBeVisible();
  await expect(page.getByRole("main")).toContainText(
    "Email verification and password-reset mail are not configured yet",
  );
  await expect(page.getByRole("button", { name: "Continue with Google" })).toHaveCount(0);
});

test("privacy and terms describe email/password accounts accurately", async ({ page }) => {
  for (const path of ["/privacy", "/terms"]) {
    await page.goto(path);
    await expect(page.getByRole("main")).toContainText("email/password");
    await expect(page.getByRole("main")).toContainText("not configured yet");
    await expect(page.getByRole("main")).not.toContainText(
      "Email/password sign-in and password reset are not implemented",
    );
    await expect(page.getByRole("main")).not.toContainText("supports Google sign-in. Email");
  }
});
