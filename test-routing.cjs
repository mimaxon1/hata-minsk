const fs = require("node:fs"),
  vm = require("node:vm"),
  assert = require("node:assert/strict"),
  crypto = require("node:crypto").webcrypto;
const cities = require("./data/cities.json"),
  snapshot = JSON.parse(
    fs.readFileSync(process.argv[2] || "data/snapshot.json", "utf8"),
  );
const worker = fs.readFileSync("routing.js", "utf8");
async function test(city) {
  let out;
  const context = vm.createContext({
    fetch: async (path) => new Response(fs.readFileSync(path)),
    postMessage: (m) => (out = m),
    crypto,
    DecompressionStream,
    Blob,
    Response,
    TextDecoder,
  });
  vm.runInContext(worker, context);
  const send = async (data) => {
    await context.onmessage({ data });
    return out;
  };
  const init = {
    type: "init",
    entry: snapshot.cities[city.id],
    date: snapshot.sourceDate,
    city,
  };
  const { info, type, message } = await send(init);
  assert.equal(type, "ready", city.name + " " + message);
  assert(
    info.counts.nodes > 100 &&
      info.addresses.length > 0 &&
      info.map.features.length > 0 &&
      info.counts.candidates > 0,
  );
  const [lat, lon] = vm.runInContext("info.candidates[0]", context);
  const calc = async (opt = {}) =>
    send({
      type: "calculate",
      mode: "walk",
      limit: 30,
      lat,
      lon,
      amenities: {},
      ...opt,
    });
  const match = await calc();
  assert.equal(match.type, "result");
  assert(match.items.length > 0, city.name);
  if (["Минск", "Барановичи", "Дисна"].includes(city.name)) {
    const [, a, b] =
      city.name === "Минск"
        ? info.addresses.find((x) => x[0] === "проспект Независимости 58")
        : ["", lat, lon];
    console.log(city.name, info.counts, info.addresses.length);
    for (const mode of ["walk", "car", "transit"]) {
      let count = 0;
      for (const limit of [5, 15, 30, 60]) {
        const result = await calc({ mode, lat: a, lon: b, limit });
        assert.equal(result.type, "result");
        assert(result.items.length >= count);
        count = result.items.length;
        assert(result.items.every((x) => x.seconds <= limit * 60));
        if (limit === 30) {
          const listings = result.items.slice(0, 20);
          const exact = await calc({ mode, lat: a, lon: b, limit, listings });
          assert(exact.flats.length > 0);
          for (const f of exact.flats) {
            assert(f.route.legs.length);
            assert(
              Math.abs(
                f.route.legs.reduce(
                  (s, l) => s + l.seconds,
                  mode === "car" ? 300 : 0,
                ) - f.seconds,
              ) <= 3,
            );
            assert.equal(f.route.legs[0].points[0][0], f.lat);
            assert.equal(f.route.legs.at(-1).points.at(-1)[1], b);
          }
          console.log(
            mode,
            limit,
            count,
            "zones,",
            exact.flats.length,
            "routes",
          );
        }
      }
      assert(count > 0);
    }
    for (const amenities of [{ shop: 5 }, { park: 10, water: 15 }]) {
      const result = await calc({ lat: a, lon: b, amenities });
      assert(
        result.items.every((x) =>
          Object.entries(amenities).every(([k, n]) => x.near[k] <= n),
        ),
      );
    }
    for (const opt of [
      { mode: "plane" },
      { limit: 0 },
      { limit: 61 },
      { lon: 10 },
      { lat: NaN },
      { amenities: { shop: 20 } },
    ])
      assert.equal((await calc(opt)).type, "error");
    assert.equal(
      (await send({ ...init, entry: { ...init.entry, sha256: "invalid" } }))
        .type,
      "error",
    );
  }
  return info.counts.states > 0;
}
(async () => {
  assert.equal(cities.length, 115);
  assert.equal(new Set(cities.map((c) => c.id)).size, 115);
  assert.equal(new Set(cities.map((c) => c.name)).size, 115);
  assert.equal(Object.keys(snapshot.cities).length, 115);
  let transit = 0;
  for (const c of cities) transit += Number(await test(c));
  console.log("PASS", cities.length, "cities,", transit, "with transit states");
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
