const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const url = process.env.HATA_URL || "http://127.0.0.1:4173/";
(async () => {
  const browser = await chromium.launch(
    process.env.CHROME ? { executablePath: process.env.CHROME } : {},
  );
  const errors = [];
  try {
    for (const width of [1487, 390, 320, 1280]) {
      const p = await browser.newPage({
        viewport: {
          width,
          height: width === 1487 ? 1058 : width === 1280 ? 720 : 844,
        },
        hasTouch: width < 700,
      });
      p.setDefaultTimeout(12000);
      p.on("pageerror", (e) => {
        console.log("page error", e.message);
        errors.push(e.message);
      });
      p.on("request", (r) => {
        if (new URL(r.url()).origin !== new URL(url).origin)
          errors.push(r.url());
      });
      const visible = async (s) =>
        p.locator(s).first().waitFor({ state: "visible" });
      const choose = async (name) => {
        await p.click("#city");
        await p.fill("#lookup", name);
        await p.click("#options button");
        await p.waitForFunction(
          () => !document.querySelector("#check").disabled,
        );
      };
      const done = async () =>
        p.waitForFunction(
          () =>
            !document.querySelector("#notice").innerText.includes("Считаем"),
        );
      const shot = async (suffix) => {
        if (process.env.HATA_SHOTS)
          await p.screenshot({
            path: process.env.HATA_SHOTS + "/" + width + suffix + ".png",
            fullPage: true,
          });
      };
      await p.goto(url);
      await visible("#districts button");
      assert.match(await p.innerText("#feed"), /не подключён/);
      assert.equal(await p.locator("#cards article").count(), 0);
      assert.equal(
        await p.evaluate(() => document.documentElement.scrollWidth),
        width,
      );
      assert((await p.locator("#map canvas").count()) > 0);
      await shot("minsk");
      if (width === 390 || width === 1487) {
        await p.click("#check");
        await p.fill("#home", "Независимости 58");
        await p.click("#homeList button:first-child");
        await p.click("#add button.primary");
        await visible("#cards article .route");
        await p.click("#cards .route");
        await p.click('[aria-label="В избранное"]');
        await p.click("#saved");
        await visible("#cards article");
        await p.click("#rent");
        await p.selectOption("#time", "60");
        await p.click('[data-mode="car"]');
        await done();
        await p.click('[data-mode="walk"]');
        await p.selectOption("#time", "5");
        await done();
        await p.click('[data-cat="shop"]');
        await done();
        await p.click('[data-cat="shop"]');
        await done();
        await p.selectOption("#budget", "500");
        await visible("#cards article .route");
        await p.click('[aria-label="Удалить адрес"]');
        await done();
        await p.click("#city");
        assert.equal(await p.locator("#options button").count(), 115);
        await p.fill("#lookup", "XYZ");
        assert.match(await p.innerText("#options"), /не найден/);
        await p.click("#cities .close");
        await p.selectOption("#time", "30");
        await p.click('[data-mode="transit"]');
        await choose("Баранавічы");
        assert.equal(await p.inputValue("#work"), "");
        assert.match(await p.innerText("#city"), /Барановичи/);
        await p.fill("#work", "улица Ленина 1");
        await p.click("#workList button:first-child");
        await visible("#districts button");
        assert.equal(await p.inputValue("#work"), "улица Ленина 1");
        console.log(width, "Барановичи", await p.innerText("#notice"));
        await shot("baranovichi");
        await choose("Дзісна");
        assert.equal(await p.inputValue("#work"), "");
        assert.match(await p.innerText("#transit"), /Нет данных/);
        assert(await p.isDisabled('[data-mode="transit"]'));
        await p.click("#map", {
          position: {
            x: Math.round((await p.locator("#map").boundingBox()).width / 2),
            y: 150,
          },
        });
        await done();
        assert.match(await p.inputValue("#work"), /Точка/);
        await choose("Минск");
        assert.equal(await p.inputValue("#work"), "");
        assert.equal(await p.innerText("#transit"), "");
        assert.equal(
          await p.getAttribute('[data-mode="transit"]', "aria-pressed"),
          "true",
        );
        await p.click("#help");
        await visible("#about");
        await p.click("#about .close");
      }
      console.log("PASS viewport", width);
      await p.close();
    }
    for (const kind of [
      "missing",
      "corrupt",
      "unlisted",
      "expired",
      "offline",
      "empty",
    ]) {
      const p = await browser.newPage();
      p.on("pageerror", (e) => errors.push(e.message));
      if (kind === "missing")
        await p.route("**/data/cities.json", (r) => r.fulfill({ json: [] }));
      if (kind === "corrupt")
        await p.route("**/data/by/**", (r) => r.fulfill({ body: "corrupt" }));
      if (kind === "unlisted")
        await p.route("**/data/snapshot.json", (r) =>
          r.fulfill({
            json: { schema: 1, cities: {}, sourceDate: "2026-01-01T00:00:00Z" },
          }),
        );
      if (kind === "expired" || kind === "empty") {
        await p.route("**/data/partners.json", (r) =>
          r.fulfill({
            json: [
              {
                id: "test",
                domain: "example.invalid",
                permission: "fixture",
                name: "fixture",
              },
            ],
          }),
        );
        await p.route("**/data/listings.json", (r) =>
          r.fulfill({
            json: {
              schema: 2,
              state: "active",
              asOf:
                kind === "empty"
                  ? new Date(Date.now() - 1000).toISOString()
                  : "2020-01-01T00:00:00Z",
              listings: [],
              provider: "test",
            },
          }),
        );
      }
      if (kind === "offline")
        await p.route("**/data/listings.json", (r) => r.abort());
      await p.goto(url);
      if (["expired", "offline", "empty"].includes(kind)) {
        await p.waitForSelector("#districts button");
        if (kind === "empty")
          assert.match(await p.innerText("#summary"), /нет объявлений/);
        else assert.match(await p.innerText("#feed"), /устарел|недоступен/);
      } else {
        await p.waitForSelector("#retry");
        assert.match(await p.innerText("#notice"), /сумма|список|нет карты/);
      }
      console.log("PASS", kind);
      await p.close();
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
