const fs = require("node:fs"),
  catalog = require("./catalog.js"),
  cities = require("./data/cities.json"),
  partners = require("./data/partners.json");
async function update(id, request = fetch, target = "data/listings.json") {
  const p = partners.find(
    (x) => x.id === id && x.permission && x.domain && x.name,
  );
  if (!p || !catalog.link(p.endpoint, p.domain))
    throw Error("No approved endpoint");
  const response = await request(p.endpoint, {
    redirect: "error",
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw Error("Feed unavailable");
  let bytes = 0,
    chunks = [];
  for await (const chunk of response.body) {
    if ((bytes += chunk.length) > 4e6) throw Error("Feed too large");
    chunks.push(chunk);
  }
  const data = JSON.parse(Buffer.concat(chunks).toString());
  if (data.provider !== id || data.state !== "active")
    throw Error("Wrong source");
  const result = catalog.read(data, cities, partners);
  if (!result.fresh) throw Error("Stale source");
  const prev = JSON.parse(fs.readFileSync(target));
  if (prev.asOf && Date.parse(data.asOf) < Date.parse(prev.asOf))
    throw Error("Old snapshot");
  const listings = result.items.map((r) => ({
    ...r,
    id: r.id.slice(id.length + 1),
    currency: "BYN",
    period: "month",
    active: true,
  }));
  const out = JSON.stringify({
    schema: 2,
    state: "active",
    provider: id,
    asOf: data.asOf,
    listings,
  });
  fs.writeFileSync(target + ".tmp", out);
  fs.renameSync(target + ".tmp", target);
  console.log("Snapshot", data.asOf, listings.length);
}
if (require.main === module)
  update(process.argv[2]).catch(() => {
    console.error("Partner update failed. Previous snapshot retained.");
    process.exitCode = 1;
  });
module.exports = update;
