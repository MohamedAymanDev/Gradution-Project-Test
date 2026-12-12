/**
 * Visual check for a screen (needs puppeteer-core: `npm i -D puppeteer-core`; it is
 * deliberately not a project dependency, so the app's own install stays as it is).: logs in (mock mode), opens a route, screenshots it.
 *
 * Usage (from frontend/):
 *   node scripts/visual-check.mjs <route> <out.png> [--file <path>] [--upload]
 *
 * Expects a dev server on VITE_DEV_URL (default http://127.0.0.1:5173).
 */
import puppeteer from "puppeteer-core";

const route = process.argv[2] ?? "/upload";
const out = process.argv[3] ?? "screenshot.png";
const fileIndex = process.argv.indexOf("--file");
const fileToPick = fileIndex > -1 ? process.argv[fileIndex + 1] : null;
const shouldUpload = process.argv.includes("--upload");
const thenIndex = process.argv.indexOf("--then");
const thenRoute = thenIndex > -1 ? process.argv[thenIndex + 1] : null;
const askIndex = process.argv.indexOf("--ask");
const askText = askIndex > -1 ? process.argv[askIndex + 1] : null;

const base = process.env.VITE_DEV_URL ?? "http://127.0.0.1:5173";
const email = process.env.VITE_MOCK_EMAIL ?? "maisoun.ebrahim@agentica.ai";
const password = process.env.VITE_MOCK_PASSWORD ?? "demo-phase1-password";

const browser = await puppeteer.launch({
  executablePath: "/usr/bin/google-chrome",
  headless: "new",
  args: ["--no-sandbox", "--disable-dev-shm-usage", "--force-device-scale-factor=1"],
  defaultViewport: { width: 1440, height: 1000 },
});

try {
  const page = await browser.newPage();
  page.on("console", (message) => {
    if (message.type() === "error") console.error("[page]", message.text());
  });

  await page.goto(`${base}/login`, { waitUntil: "networkidle2" });
  await page.type("#login-email", email);
  await page.type("#login-password", password);
  await Promise.all([
    page.waitForNavigation({ waitUntil: "networkidle2", timeout: 15000 }).catch(() => {}),
    page.click('button[type="submit"]'),
  ]);
  await new Promise((resolve) => setTimeout(resolve, 1200));

  await page.goto(`${base}${route}`, { waitUntil: "networkidle2" });
  await new Promise((resolve) => setTimeout(resolve, 800));
  await page.screenshot({ path: out.replace(".png", "-1-initial.png"), fullPage: true });

  if (fileToPick) {
    const input = await page.$('input[type="file"]');
    if (!input) throw new Error("no file input on the page");
    await input.uploadFile(fileToPick);
    await new Promise((resolve) => setTimeout(resolve, 400));
    await page.screenshot({ path: out.replace(".png", "-2-selected.png"), fullPage: true });
  }

  if (shouldUpload) {
    const [button] = await page.$$("xpath/.//button[contains(., 'Upload')]");
    if (!button) throw new Error("no Upload button on the page");
    await button.click();
    await page.waitForSelector('[data-testid="upload-success"], [role="alert"]', {
      timeout: 60000,
    });
    await new Promise((resolve) => setTimeout(resolve, 600));
    await page.screenshot({ path: out, fullPage: true });
    const alertText = await page.evaluate(() => {
      const node = document.querySelector('[data-testid="upload-success"]');
      return node ? node.textContent : null;
    });
    console.log(JSON.stringify({ successPanel: alertText }));
  } else {
    await page.screenshot({ path: out, fullPage: true });
  }

  if (thenRoute) {
    await page.goto(`${base}${thenRoute}`, { waitUntil: "networkidle2" });
    await new Promise((resolve) => setTimeout(resolve, 1500));
    if (askText) {
      await page.type("#chat-question", askText);
      await page.keyboard.press("Enter");
      await page.waitForSelector('[data-testid="chat-answer"]', { timeout: 60000 });
      await new Promise((resolve) => setTimeout(resolve, 500));
      const answer = await page.evaluate(() => {
        const node = document.querySelector('[data-testid="chat-answer"]');
        return node ? node.textContent.slice(0, 400) : null;
      });
      console.log(JSON.stringify({ answer }));
    }
    await page.screenshot({
      path: out.replace(".png", `-${thenRoute.replace(/\//g, "")}.png`),
      fullPage: true,
    });
  }

  const title = await page.title();
  console.log(JSON.stringify({ route, title, out }));
} finally {
  await browser.close();
}
