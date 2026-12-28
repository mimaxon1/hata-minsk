const assert = require("node:assert/strict"),
  fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const C = require("./catalog.js"),
  cities = require("./data/cities.json"),
  providers = require("./data/partners.json"),
  update = require("./feed.cjs");
const now = Date.now(),
  asOf = new Date(now - 1000).toISOString();
assert.equal(
  C.read(
    { schema: 2, state: "disconnected", asOf: null, listings: [] },
    cities,
    providers,
  ).items.length,
  0,
);
const p = {
  id: "test",
  domain: "example.invalid",
  name: "Test",
  permission: "fixture",
  endpoint: "https://example.invalid/data",
};
const source = {
  schema: 2,
  state: "active",
  provider: "test",
  asOf,
  listings: [],
};
assert.throws(() => C.read(source, cities, []));
assert.throws(() => C.read({ ...source, asOf: "bad" }, cities, [p]));
assert.throws(() =>
  C.read({ ...source, asOf: new Date(now + 3600000).toISOString() }, cities, [
    p,
  ]),
);
assert.match(C.read(source, cities, [p], now + 86400000).status, /устарел/);
assert.equal(C.link("javascript:void(0)"), null);
assert.equal(
  C.link("https://example.invalid@other.invalid", "example.invalid"),
  null,
);
const city = cities[0];
// Test protocol only, never included in the application.
const sample = {
  id: "check",
  city: city.id,
  lat: city.lat,
  lon: city.lon,
  title: "Test",
  price: 1,
  rooms: 1,
  currency: "BYN",
  period: "month",
  active: true,
  url: "https://example.invalid/",
  checkedAt: asOf,
};
const read = (x) =>
  C.read({ ...source, listings: [{ ...sample, ...x }] }, cities, [p], now).items
    .length;
assert.equal(read({}), 1);
assert.equal(read({ active: false }), 0);
assert.equal(read({ checkedAt: new Date(now - 86400000).toISOString() }), 0);
for (const bad of [
  { price: 0 },
  { lat: 12 },
  { currency: "USD" },
  { url: "http://example.invalid" },
  { period: "day" },
])
  assert.throws(() => read(bad));
(async () => {
  providers.push(p);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hata-test-")),
    file = path.join(dir, "current.json");
  fs.writeFileSync(file, "{}");
  await update(
    p.id,
    async () =>
      Response.json({
        ...source,
        listings: [{ ...sample, contact: "discard" }],
      }),
    file,
  );
  const before = fs.readFileSync(file, "utf8");
  assert(!before.includes("contact"));
  for (const response of [
    new Response("bad"),
    new Response("", { status: 500 }),
    Response.json({ ...source, asOf: new Date(now - 90000000).toISOString() }),
  ]) {
    await assert.rejects(() => update(p.id, async () => response, file));
    assert.equal(fs.readFileSync(file, "utf8"), before);
  }
  await update(p.id, async () => Response.json(source), file);
  assert.equal(JSON.parse(fs.readFileSync(file)).listings.length, 0);
  fs.unlinkSync(file);
  fs.rmdirSync(dir);
  console.log(
    "PASS disconnected, expired, wrong domain, withdrawn, malformed, atomic preservation",
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
