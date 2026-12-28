/* Worker: local OSM routing estimates, no external requests. */
let pos,
  N,
  E,
  T,
  walk,
  car,
  trans,
  info,
  walkDegree,
  carDegree,
  poiCache = {},
  stateRoad,
  stateWait;
let lonScale;
async function bytes({ file, sha256 }) {
  if (!/^\d+-[a-f0-9]{12}\.gz$/.test(file)) throw Error("Ошибка версии карты");
  const r = await fetch("data/by/" + file);
  if (!r.ok) throw Error("Карта не загружена");
  const raw = await r.arrayBuffer();
  const hash = await crypto.subtle.digest("SHA-256", raw);
  if (
    [...new Uint8Array(hash)]
      .map((v) => v.toString(16).padStart(2, "0"))
      .join("") !== sha256
  )
    throw Error("Не совпала контрольная сумма карты");
  return new Response(
    new Blob([raw]).stream().pipeThrough(new DecompressionStream("gzip")),
  ).arrayBuffer();
}
function csr(size, edgeArray, mode) {
  const degree = new Uint32Array(size);
  function visit(cb) {
    for (let i = 0; i < edgeArray.length; i += 5) {
      const u = edgeArray[i],
        v = edgeArray[i + 1],
        w = edgeArray[i + 2],
        f = edgeArray[i + 3],
        b = edgeArray[i + 4];
      if (mode === "car") {
        if (f) cb(v, u, f);
        if (b) cb(u, v, b);
      } else if (w) {
        cb(u, v, w);
        cb(v, u, w);
      }
    }
    if (mode === "transit")
      for (let i = 0; i < T.length; i += 3) cb(T[i + 1], T[i], T[i + 2]);
  }
  visit((u) => degree[u]++);
  const start = new Uint32Array(size + 1);
  for (let i = 0; i < size; i++) start[i + 1] = start[i] + degree[i];
  const n = start[size],
    dest = new Uint32Array(n),
    times = new Uint32Array(n),
    head = start.slice(0, size);
  visit((u, v, w) => {
    const j = head[u]++;
    dest[j] = v;
    times[j] = w;
  });
  return { start, dest, times, degree };
}
class Heap {
  constructor() {
    this.a = [];
    this.d = [];
  }
  push(n, d) {
    let i = this.a.length;
    this.a.push(n);
    this.d.push(d);
    while (i) {
      const p = (i - 1) >> 1;
      if (this.d[p] <= d) break;
      this.a[i] = this.a[p];
      this.d[i] = this.d[p];
      i = p;
    }
    this.a[i] = n;
    this.d[i] = d;
  }
  pop() {
    if (!this.a.length) return null;
    const n = this.a[0],
      d = this.d[0],
      a = this.a.pop(),
      b = this.d.pop();
    if (this.a.length) {
      let i = 0;
      while (i * 2 + 1 < this.a.length) {
        let j = i * 2 + 1;
        if (j + 1 < this.a.length && this.d[j + 1] < this.d[j]) j++;
        if (this.d[j] >= b) break;
        this.a[i] = this.a[j];
        this.d[i] = this.d[j];
        i = j;
      }
      this.a[i] = a;
      this.d[i] = b;
    }
    return [n, d];
  }
}
function dijkstra(g, seeds, max, next = null) {
  const out = new Float32Array(g.degree.length);
  out.fill(Infinity);
  let heap = new Heap();
  for (const [n, d] of seeds)
    if (d < out[n]) {
      out[n] = d;
      heap.push(n, d);
    }
  let item;
  while ((item = heap.pop())) {
    const [u, d] = item;
    if (d > max) break;
    if (d !== out[u]) continue;
    for (let j = g.start[u]; j < g.start[u + 1]; j++) {
      const v = g.dest[j],
        vDist = d + g.times[j];
      if (vDist < out[v] && vDist <= max) {
        out[v] = vDist;
        if (next) next[v] = u;
        heap.push(v, vDist);
      }
    }
  }
  return out;
}
function snap(lat, lon, g) {
  let best = -1,
    min = Infinity;
  for (let i = 0; i < N; i++) {
    if (!g.degree[i]) continue;
    let a = (pos[2 * i] / 1e5 - lat) * 111195,
      b = (pos[2 * i + 1] / 1e5 - lon) * lonScale,
      x = a * a + b * b;
    if (x < min) {
      best = i;
      min = x;
    }
  }
  return [best, Math.sqrt(min)];
}
async function init({ entry, city, date }) {
  const bin = await bytes(entry);
  const head = new Uint32Array(bin, 0, 4);
  N = head[0];
  pos = new Int32Array(bin, 16, N * 2);
  E = new Uint32Array(bin, 16 + N * 8, head[1] * 5);
  T = new Uint32Array(bin, 16 + N * 8 + head[1] * 20, head[2] * 3);
  info = JSON.parse(
    new TextDecoder().decode(
      new Uint8Array(bin, 16 + N * 8 + head[1] * 20 + head[2] * 12),
    ),
  );
  if (info.city !== city.id || info.generated !== date)
    throw Error("Карта другой версии");
  lonScale = 111195 * Math.cos((city.lat * Math.PI) / 180);
  poiCache = {};
  stateRoad = new Int32Array(head[3]);
  stateRoad.fill(-1);
  stateWait = new Uint16Array(head[3]);
  const exit = new Uint16Array(head[3]);
  for (let i = 0; i < T.length; i += 3) {
    const u = T[i],
      v = T[i + 1],
      w = T[i + 2];
    if (u >= N && v < N) {
      stateRoad[u - N] = v;
      exit[u - N] = w;
    } else if (u < N && v >= N) {
      stateWait[v - N] = w;
    }
  }
  for (let i = 0; i < stateWait.length; i++)
    stateWait[i] = Math.max(0, stateWait[i] - exit[i]);
  walk = csr(N, E, "walk");
  car = csr(N, E, "car");
  trans = csr(N + head[3], E, "transit");
  postMessage({
    type: "ready",
    info: {
      map: info.map,
      bbox: info.bbox,
      generated: info.generated,
      addresses: info.addresses,
      places: info.places,
      shops:
        info.shopLocations ||
        info.poi.shop.map(([i, seconds]) => [
          pos[2 * i] / 1e5,
          pos[2 * i + 1] / 1e5,
          seconds,
        ]),
      counts: {
        nodes: N,
        edges: head[1],
        states: head[3],
        candidates: info.candidates.length,
      },
    },
  });
}
function coord(n) {
  const k = n >= N ? stateRoad[n - N] : n;
  return n >= N && info.transitMeta?.[n - N]?.coord
    ? info.transitMeta[n - N].coord
    : k < 0
      ? null
      : [pos[2 * k] / 1e5, pos[2 * k + 1] / 1e5];
}
function compact(points) {
  const clean = points.filter(
    (p, i) =>
      p &&
      (i === 0 ||
        !points[i - 1] ||
        p[0] !== points[i - 1][0] ||
        p[1] !== points[i - 1][1]),
  );
  if (clean.length <= 220) return clean;
  const stride = Math.ceil(clean.length / 219);
  return clean.filter((p, i) => i % stride === 0 || i === clean.length - 1);
}
function describeRoute(q, target, next, dists, mode, a, work) {
  let u = q,
    steps = 0,
    legs = [],
    leg = null,
    rides = 0,
    guard = new Set();
  const begin = (type, p, meta = null) => {
    leg = {
      type,
      points: [p],
      seconds: 0,
      stops: 0,
      ref: meta?.ref || "",
      from: meta?.stop || "",
      to: "",
      boarding: meta?.coord || null,
      alighting: null,
    };
    if (type !== "walk" && type !== "car") rides++;
  };
  const end = () => {
    if (!leg) return;
    leg.points = compact(leg.points);
    if (leg.points.length > 1 || leg.seconds > 0) legs.push(leg);
    leg = null;
  };
  const ground = mode === "car" ? "car" : "walk";
  begin(ground, [a.lat, a.lon]);
  leg.points.push(coord(u));
  leg.seconds = Math.round(
    Math.hypot(
      (a.lat - coord(u)[0]) * 111195,
      (a.lon - coord(u)[1]) * lonScale,
    ) / 1.25,
  );
  while (u !== target && steps++ < 15000 && !guard.has(u)) {
    guard.add(u);
    const v = next[u];
    if (v < 0) return null;
    const p = coord(u),
      r = coord(v);
    if (!p || !r) return null;
    if (u < N && v >= N) {
      end();
      const md = info.transitMeta?.[v - N];
      const kind =
        md?.type ||
        (stateWait[v - N] === 240
          ? "subway"
          : stateWait[v - N] === 480
            ? "train"
            : "surface");
      begin(kind, p, md);
      leg.points.push(r);
    } else if (u >= N && v >= N) {
      if (!leg) return null;
      leg.points.push(r);
      leg.stops++;
      leg.to = info.transitMeta?.[v - N]?.stop || "";
      leg.alighting = info.transitMeta?.[v - N]?.coord || null;
    } else if (u >= N && v < N) {
      if (!leg) return null;
      leg.points.push(r);
      leg.seconds += Math.max(0, Math.round(dists[u] - dists[v]));
      end();
      begin(ground, r);
      u = v;
      continue;
    } else {
      if (!leg) begin(ground, p);
      leg.points.push(r);
    }
    leg.seconds += Math.max(0, Math.round(dists[u] - dists[v]));
    u = v;
  }
  if (u !== target) return null;
  if (!leg) begin(ground, coord(target));
  leg.points.push(work);
  leg.seconds += Math.max(
    0,
    Math.round(dists[target] - (mode === "car" ? 300 : 0)),
  );
  end();
  return { rides, transfers: Math.max(0, rides - 1), legs };
}
function calculate({ lat, lon, mode, limit, amenities, listings = [] }) {
  const [south, west, north, east] = info.bbox;
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    lat < south ||
    lat > north ||
    lon < west ||
    lon > east
  )
    throw Error("Точка за пределами выбранного города");
  if (
    !["walk", "transit", "car"].includes(mode) ||
    !Number.isFinite(limit) ||
    limit < 5 ||
    limit > 60
  )
    throw Error("Проверь время и транспорт");
  if (
    Object.entries(amenities).some(
      ([k, v]) =>
        !["park", "shop", "water"].includes(k) || ![5, 10, 15].includes(v),
    )
  )
    throw Error("Проверь фильтры");
  const g = mode === "car" ? car : mode === "transit" ? trans : walk;
  const [n, d] = snap(lat, lon, g);
  if (n < 0 || d > 350)
    throw Error(
      "Точка слишком далеко от известной дорожной сети. Выбери точку рядом с дорогой или зданием.",
    );
  const parking = mode === "car" ? 300 : 0,
    workAccess = Math.ceil(d / 1.25) + parking;
  const max = limit * 60;
  const next = new Int32Array(g.degree.length);
  next.fill(-1);
  const dists = dijkstra(g, [[n, workAccess]], max, next);
  for (const cat of Object.keys(amenities))
    if (!poiCache[cat]) poiCache[cat] = dijkstra(walk, info.poi[cat], 25 * 60);
  const items = [];
  for (const a of info.candidates) {
    const [y, x, wn, wd, dn, dd, name, apt] = a;
    let q = mode === "car" ? dn : wn,
      access = mode === "car" ? dd : wd;
    if (mode === "car" && access > 350) continue;
    const seconds = dists[q] + access / 1.25;
    if (!Number.isFinite(seconds) || seconds > max) continue;
    const near = {};
    let good = true;
    for (const [cat, m] of Object.entries(amenities)) {
      const t = poiCache[cat][wn] + wd / 1.25;
      near[cat] = Math.ceil(t / 60);
      if (!Number.isFinite(t) || t > m * 60) {
        good = false;
        break;
      }
    }
    if (good)
      items.push({
        lat: y,
        lon: x,
        name,
        apt,
        min: Math.ceil(seconds / 60),
        seconds: Math.round(seconds),
        near,
      });
  }
  items.sort((a, b) => a.seconds - b.seconds || b.apt - a.apt);
  const flats = [];
  for (const a of listings) {
    if (!(a.lat >= south && a.lat <= north && a.lon >= west && a.lon <= east))
      continue;
    const [q, access] = snap(a.lat, a.lon, g),
      [wn, wd] = mode === "car" ? snap(a.lat, a.lon, walk) : [q, access];
    if (q < 0 || wn < 0 || access > 350 || wd > 350) continue;
    const seconds = dists[q] + access / 1.25;
    if (!Number.isFinite(seconds) || seconds > max) continue;
    const near = {};
    let good = true;
    for (const [cat, m] of Object.entries(amenities)) {
      const t = poiCache[cat][wn] + wd / 1.25;
      near[cat] = Math.ceil(t / 60);
      if (!Number.isFinite(t) || t > m * 60) {
        good = false;
        break;
      }
    }
    if (good)
      flats.push({
        ...a,
        min: Math.ceil(seconds / 60),
        seconds: Math.round(seconds),
        near,
        route: describeRoute(q, n, next, dists, mode, a, [lat, lon]),
      });
  }
  flats.sort((a, b) => a.seconds - b.seconds || a.price - b.price);
  return { items, flats };
}
onmessage = async (e) => {
  try {
    if (e.data.type === "init") await init(e.data);
    else if (e.data.type === "calculate")
      postMessage({ type: "result", id: e.data.id, ...calculate(e.data) });
  } catch (err) {
    postMessage({ type: "error", id: e.data.id, message: err.message });
  }
};
