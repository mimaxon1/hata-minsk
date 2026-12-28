"use strict";
const $ = (s) => document.querySelector(s),
  all = (s) => [...document.querySelectorAll(s)];
const el = (tag, content, cls) => {
  const e = document.createElement(tag);
  if (content != null) e.textContent = content;
  if (cls) e.className = cls;
  return e;
};
function icon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg"),
    use = document.createElementNS(svg.namespaceURI, "use");
  svg.setAttribute("class", "ico " + name);
  svg.setAttribute("aria-hidden", "true");
  use.setAttribute("href", "vendor/lucide/icons.svg#" + name);
  svg.append(use);
  return svg;
}
all("[data-i]").forEach((e) => e.replaceWith(icon(e.dataset.i)));
const button = (text, fn, cls) => {
  const b = el("button", text, cls);
  b.type = "button";
  b.onclick = fn;
  return b;
};
const press = (b, on) => b.setAttribute("aria-pressed", String(on));
const norm = (s) =>
  s
    .toLowerCase()
    .replaceAll("ё", "е")
    .replace(/[^a-zа-яіў0-9/]+/g, " ")
    .trim();
const date = (d) =>
  new Date(d).toLocaleDateString("ru-RU", { timeZone: "Europe/Minsk" });
const money = (n) => (n ? n.toLocaleString("ru-RU") + " BYN" : "Без цены");
const notice = (t) => ($("#notice").textContent = t);
for (let i = 5; i <= 60; i += 5)
  $("#time").add(new Option("До " + i + " мин", i, false, i === 30));
for (const n of [
  500, 700, 900, 1000, 1200, 1500, 1800, 2000, 2500, 3000, 4000, 5000,
])
  $("#budget").add(new Option("До " + n + " BYN", n, false, n === 1500));
const labels = {
  walk: "пешком",
  transit: "транспорт",
  car: "авто",
  bus: "автобус",
  trolleybus: "троллейбус",
  tram: "трамвай",
  subway: "метро",
  train: "поезд",
  surface: "транспорт",
  park: "парк",
  shop: "магазин",
  water: "водоём",
};
const map = L.map("map", {
  zoomControl: false,
  preferCanvas: true,
  minZoom: 10,
  maxZoom: 18,
}).setView([53.9, 27.56], 12);
map.attributionControl
  .setPrefix(false)
  .addAttribution(
    '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a> · ODbL',
  );
L.control
  .zoom({
    position: "bottomright",
    zoomInTitle: "Приблизить",
    zoomOutTitle: "Отдалить",
  })
  .addTo(map);
L.control.scale({ position: "bottomright", imperial: false }).addTo(map);
new ResizeObserver(() => map.invalidateSize()).observe($("#map"));
const layer = () => L.layerGroup().addTo(map),
  zones = layer(),
  points = layer(),
  routes = layer(),
  pins = layer();
let cities = [],
  manifest,
  city,
  worker,
  info,
  base,
  work,
  home,
  preferred = "transit",
  mode = "transit",
  request = 0,
  starred = false,
  demo = true,
  index = [],
  selected = [],
  areas = [],
  feed = { items: [] },
  expiryTimer,
  feedVersion = 0;
const wants = new Set();
function read(key) {
  try {
    const x = JSON.parse(localStorage.getItem(key));
    return Array.isArray(x) ? x : [];
  } catch {
    return [];
  }
}
const personal = read("hata-addresses-v2").filter(
    (x) => x && typeof x.title === "string" && typeof x.id === "string",
  ),
  stars = new Set(read("hata-stars-v2"));
function save() {
  try {
    localStorage.setItem("hata-addresses-v2", JSON.stringify(personal));
    localStorage.setItem("hata-stars-v2", JSON.stringify([...stars]));
  } catch {
    notice("Не удалось сохранить в этом браузере");
  }
}
const get = async (path) => {
  const r = await fetch(path, {
    cache: "no-cache",
    signal: AbortSignal.timeout(30000),
  });
  if (!r.ok) throw Error("Нет данных");
  return r.json();
};
let rawFeed, providers;
function updateFeed() {
  clearTimeout(expiryTimer);
  try {
    feed = Catalog.read(rawFeed, cities, providers);
    if (feed.expires > Date.now())
      expiryTimer = setTimeout(updateFeed, feed.expires - Date.now() + 10);
  } catch {
    feed = { items: [], status: "Каталог недоступен" };
  }
  $("#feed").textContent = feed.status;
  calculate();
}
async function loadFeed() {
  const n = ++feedVersion;
  try {
    const [data, list] = await Promise.all([
      get("data/listings.json"),
      get("data/partners.json"),
    ]);
    if (n !== feedVersion) return;
    rawFeed = data;
    providers = list;
  } catch {
    if (n !== feedVersion) return;
    rawFeed = null;
  }
  updateFeed();
}
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && cities.length) {
    updateFeed();
    loadFeed();
  }
});
setInterval(() => {
  if (!document.hidden && cities.length) loadFeed();
}, 15 * 60000);
function menu() {
  const q = norm($("#lookup").value),
    box = $("#options");
  box.replaceChildren();
  for (const c of cities.filter((c) =>
    [c.name, c.be].some((name) => norm(name).includes(q)),
  )) {
    const b = button(c.name, () => {
      $("#cities").close();
      if (c.id !== city?.id) choose(c, false);
    });
    b.append(el("small", c.region));
    box.append(b);
  }
  if (!box.childElementCount)
    box.append(el("p", "Город не найден. Проверь название."));
}
$("#city").onclick = () => {
  $("#lookup").value = "";
  menu();
  $("#cities").showModal();
  $("#lookup").focus();
};
$("#lookup").oninput = menu;
all(".close").forEach((b) => (b.onclick = () => b.closest("dialog").close()));
$("#info").onclick = $("#help").onclick = () => {
  $("#source").textContent =
    $("#stamp").textContent +
    ". " +
    $("#feed").textContent +
    ". Данные о квартирах старше суток скрываются.";
  $("#about").showModal();
};
function failure(text) {
  notice(text);
  $("#retry").hidden = false;
  $("#check").disabled = !info;
  $("#summary").textContent = text;
}
async function boot() {
  $("#retry").hidden = true;
  try {
    const list = await get("data/cities.json");
    if (!Array.isArray(list) || !list.length) throw Error();
    cities = list;
    $("#city").disabled = false;
    manifest = await get("data/snapshot.json");
    if (
      manifest.schema !== 1 ||
      !manifest.cities ||
      !Number.isFinite(Date.parse(manifest.sourceDate))
    )
      throw Error();
    const age = Math.floor(
      (Date.now() - Date.parse(manifest.sourceDate)) / 86400000,
    );
    $("#stamp").textContent =
      "Карта от " +
      date(manifest.sourceDate) +
      (age > 14 ? " · данные устарели" : "") +
      " · время в пути примерное";
    loadFeed();
    choose(cities.find((c) => c.id === city?.id) || cities[0], !city);
  } catch {
    failure(
      "Не удалось открыть список городов или снимок карты. Повтори загрузку.",
    );
  }
}
$("#retry").onclick = boot;
function center() {
  if (city)
    map.setView(
      work ? [work.lat, work.lon] : [city.lat, city.lon],
      city.km > 10 ? (innerWidth >= 1100 && work ? 13 : 12) : 14,
      { animate: false },
    );
}
$("#center").onclick = center;
function choose(c, example) {
  worker?.terminate();
  ++request;
  city = c;
  info = work = home = null;
  selected = [];
  areas = [];
  demo = example && c.name === "Минск";
  index = [];
  [zones, pins, points, routes].forEach((g) => g.clearLayers());
  map.closePopup();
  base?.remove();
  base = null;
  $("#cards").replaceChildren();
  $("#districts").replaceChildren();
  $("#count").textContent = "Квартиры";
  $("#summary").textContent = "";
  $("#work").value = "";
  $("#work").disabled = true;
  $("#add").reset();
  $("#add").hidden = true;
  $("#check").disabled = true;
  $("#retry").hidden = true;
  $("#importStatus").textContent = "";
  $("#check").replaceChildren(icon("Plus"), "Проверить адрес квартиры");
  $("#transit").textContent = "";
  $("#zone").textContent = "Загрузка…";
  $("#city span").textContent = c.name;
  $("#where").textContent =
    c.name === "Минск"
      ? "в Минске"
      : c.name === "Барановичи"
        ? "в Барановичах"
        : "• " + c.name;
  all(".suggestions").forEach((x) => (x.hidden = true));
  map.setMaxBounds(null);
  center();
  notice("Загружаем карту…");
  const entry = manifest?.cities?.[c.id];
  if (!entry)
    return failure("Для этого города пока нет карты. Выбери другой город.");
  const w = (worker = new Worker("routing.js"));
  w.onerror = () => {
    if (worker === w) failure("Не удалось запустить расчёт. Повтори загрузку.");
  };
  w.onmessage = (e) => {
    const m = e.data;
    if (worker !== w || (m.id != null && m.id !== request)) return;
    if (m.type === "error") {
      failure(m.message);
      return;
    }
    if (m.type === "ready") {
      info = m.info;
      const [s, l, n, r] = info.bbox;
      map.setMaxBounds([
        [s, l],
        [n, r],
      ]);
      base = basemap(info.map, wants).addTo(map);
      index = info.addresses.map(([title, lat, lon]) => ({
        title,
        lat,
        lon,
        key: norm(title),
      }));
      $("#check").disabled = false;
      $("#work").disabled = false;
      const first =
        demo && index.find((a) => a.key === "проспект независимости 58");
      if (first) setWork(first, true);
      else calculate();
    } else if (m.type === "result") {
      areas = m.items;
      selected = m.flats;
      render();
    }
  };
  w.postMessage({ type: "init", city: c, entry, date: manifest.sourceDate });
}
function valid(p) {
  if (!info) return false;
  const [s, w, n, e] = info.bbox;
  return (
    Number.isFinite(p.lat) &&
    Number.isFinite(p.lon) &&
    p.lat >= s &&
    p.lat <= n &&
    p.lon >= w &&
    p.lon <= e
  );
}
function setWork(p, sample = false) {
  if (!valid(p)) return notice("Выбери точку в пределах карты города");
  demo = sample;
  work = p;
  $("#work").value = p.title;
  $("#workList").hidden = true;
  pins.clearLayers();
  const tag = el("div", null, "pin");
  tag.append(icon("MapPin"), el("strong", p.title));
  L.marker([p.lat, p.lon], {
    icon: L.divIcon({
      html: tag,
      className: "",
      iconAnchor: [22, 47],
      iconSize: [200, 50],
    }),
    interactive: false,
    zIndexOffset: 3000,
  }).addTo(pins);
  center();
  calculate();
}
function setHome(p) {
  if (!valid(p)) return notice("Выбери точку в пределах карты города");
  home = p;
  $("#home").value = p.title;
  $("#homeList").hidden = true;
  $("#formHint").textContent = "Адрес выбран. Можно добавить цену и ссылку.";
}
function lookup(id, choosePoint) {
  const input = $("#" + id),
    box = $("#" + id + "List");
  input.oninput = () => {
    if (id === "home") home = null;
    else if (work) {
      work = null;
      demo = false;
      pins.clearLayers();
      calculate();
    }
    box.replaceChildren();
    const q = norm(input.value),
      parts = q
        .split(" ")
        .filter(
          (x) =>
            ![
              "г",
              "улица",
              "ул",
              "проспект",
              "пр",
              "вуліца",
              "праспект",
              norm(city?.name || ""),
            ].includes(x),
        );
    box.hidden = !q;
    if (!q) return;
    let matches = index
      .filter((a) =>
        parts.every((t) =>
          /^\d/.test(t) ? a.key.split(" ").includes(t) : a.key.includes(t),
        ),
      )
      .slice(0, 10);
    for (const p of matches) box.append(button(p.title, () => choosePoint(p)));
    if (!matches.length)
      box.append(el("p", "Адрес не найден. Выбери точку на карте.", "muted"));
  };
  input.onkeydown = (e) => {
    if (e.key === "Escape") box.hidden = true;
    if (!box.hidden && e.key === "Enter") {
      e.preventDefault();
      box.querySelector("button")?.click();
    }
  };
  input.onfocus = () => {
    if (
      !box.hidden ||
      !input.value ||
      (id === "work" && work) ||
      (id === "home" && home)
    )
      return;
    input.oninput();
  };
}
lookup("work", setWork);
lookup("home", setHome);
document.addEventListener("click", (e) => {
  if (!e.target.closest(".search"))
    all(".suggestions").forEach((b) => (b.hidden = true));
});
$("#clear").onclick = () => {
  $("#work").value = "";
  $("#work").oninput();
  $("#work").focus();
};
map.on("click", (e) => {
  if (!info) return;
  const p = {
    lat: e.latlng.lat,
    lon: e.latlng.lng,
    title: "Точка " + e.latlng.lat.toFixed(4) + ", " + e.latlng.lng.toFixed(4),
  };
  if ($("#add").hidden) setWork(p);
  else {
    setHome(p);
    $("#add").scrollIntoView({ block: "nearest" });
  }
});
function pool() {
  const budget = +$("#budget").value;
  return [...personal, ...feed.items].filter(
    (x) =>
      x.city === city.id &&
      valid(x) &&
      (!starred || stars.has(x.id)) &&
      (!budget || !x.price || x.price <= budget),
  );
}
function calculate() {
  if (!info) return;
  const noTransit = info.counts.states === 0;
  mode = noTransit && preferred === "transit" ? "walk" : preferred;
  $('[data-mode="transit"]').disabled = noTransit;
  $("#transit").textContent = noTransit
    ? "Нет данных о транспорте в этом городе." +
      (preferred === "transit" ? " Считаем пешком." : "")
    : "";
  all("[data-mode]").forEach((b) => press(b, b.dataset.mode === mode));
  $("#zone").textContent =
    "До " + $("#time").value + " мин (" + labels[mode] + ")";
  ++request;
  routes.clearLayers();
  zones.clearLayers();
  points.clearLayers();
  selected = [];
  areas = [];
  $("#cards").replaceChildren();
  $("#districts").replaceChildren();
  $("#retry").hidden = true;
  if (!work) {
    selected = pool();
    render();
    return;
  }
  notice("Считаем дорогу…");
  worker.postMessage({
    type: "calculate",
    id: request,
    lat: work.lat,
    lon: work.lon,
    mode,
    limit: +$("#time").value,
    amenities: Object.fromEntries(
      [...wants].map((k) => [k, +$("#near").value]),
    ),
    listings: pool(),
  });
}
for (const b of all("[data-mode]"))
  b.onclick = () => {
    preferred = b.dataset.mode;
    calculate();
  };
for (const b of all("[data-cat]"))
  b.onclick = () => {
    const k = b.dataset.cat;
    if (wants.has(k)) wants.delete(k);
    else wants.add(k);
    press(b, wants.has(k));
    base?.redraw();
    calculate();
  };
for (const id of ["time", "budget", "near"]) $("#" + id).onchange = calculate;
$("#sort").onchange = () => {
  if (info) render();
};
function drawRoute(a) {
  routes.clearLayers();
  if (!a.route) {
    map.setView([a.lat, a.lon], 15);
    return;
  }
  const bounds = L.latLngBounds([work.lat, work.lon], [a.lat, a.lon]);
  for (const leg of a.route.legs) {
    if (leg.points.length < 2) continue;
    L.polyline(leg.points, {
      color: leg.type === "walk" ? "#454262" : "#5121e0",
      weight: 5,
      dashArray: leg.type === "walk" ? "6 7" : null,
      interactive: false,
    }).addTo(routes);
    leg.points.forEach((p) => bounds.extend(p));
  }
  map.fitBounds(bounds, { padding: [45, 45], maxZoom: 16 });
  if (innerWidth <= 760) $("#mapwrap").scrollIntoView({ block: "center" });
}
function card(a, excluded = false) {
  const node = el("article", null, "card"),
    row = el("div", null, "row");
  const favorite = button("", () => {
    if (stars.has(a.id)) stars.delete(a.id);
    else stars.add(a.id);
    save();
    calculate();
  });
  favorite.setAttribute(
    "aria-label",
    stars.has(a.id) ? "Убрать из избранного" : "В избранное",
  );
  favorite.append(icon("Heart"));
  press(favorite, stars.has(a.id));
  row.append(el("h3", a.title), favorite);
  node.append(row);
  const detail = [
    money(a.price),
    a.rooms ? a.rooms + " комн." : "",
    a.checkedAt ? "Проверено " + date(a.checkedAt) : "Мой адрес",
    ...Object.entries(a.near || {}).map(
      ([k, v]) => labels[k] + " " + v + " мин",
    ),
  ];
  node.append(el("p", detail.filter(Boolean).join(" · "), "muted"));
  const actions = el("div", null, "row");
  if (!excluded) {
    const b = button(
      a.route
        ? "≈ " +
            a.min +
            " мин · " +
            (a.route.rides
              ? a.route.transfers
                ? "пересадок " + a.route.transfers
                : "без пересадок"
              : mode === "car"
                ? "авто"
                : "пешком")
        : "На карте",
      () => drawRoute(a),
      "route",
    );
    actions.append(b);
  } else actions.append(el("small", "Вне фильтров или нет пути"));
  if (Catalog.link(a.url)) {
    const link = el("a", "Оригинал ↗");
    link.href = a.url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    actions.append(link);
  }
  if (!a.checkedAt) {
    const remove = button("", () => {
      const i = personal.findIndex((x) => x.id === a.id);
      if (i !== -1) personal.splice(i, 1);
      stars.delete(a.id);
      save();
      calculate();
    });
    remove.append(icon("Trash2"));
    remove.setAttribute("aria-label", "Удалить адрес");
    actions.append(remove);
  }
  node.append(actions);
  if (a.route) {
    const d = el("details");
    d.append(el("summary", "Дорога по шагам"));
    for (const leg of a.route.legs)
      d.append(
        el(
          "p",
          [
            labels[leg.type],
            leg.ref,
            leg.from && leg.to ? leg.from + " → " + leg.to : "",
            Math.ceil(leg.seconds / 60) + " мин",
          ]
            .filter(Boolean)
            .join(" · "),
          "muted",
        ),
      );
    if (mode === "car")
      d.append(el("p", "Включено 5 мин на парковку.", "muted"));
    node.append(d);
  }
  return node;
}
function render() {
  const box = $("#cards"),
    districts = $("#districts");
  box.replaceChildren();
  districts.replaceChildren();
  zones.clearLayers();
  points.clearLayers();
  const list = [...selected];
  if ($("#sort").value === "price")
    list.sort((a, b) => (a.price ?? Infinity) - (b.price ?? Infinity));
  $("#count").textContent =
    (starred ? "В избранном" : feed.fresh ? "Квартиры" : "Мои адреса") +
    " · " +
    list.length;
  $("#summary").textContent = starred
    ? "Сохранённые варианты в выбранном городе."
    : list.length
      ? "По заданным условиям"
      : !feed.fresh
        ? "Можно проверить и сравнить свои адреса."
        : !feed.items.some((a) => a.city === city.id)
          ? "В этом городе пока нет объявлений."
          : "Нет предложений по этим условиям.";
  notice(
    !$("#add").hidden
      ? "Нажми на дом, чтобы добавить квартиру"
      : !work
        ? "Укажи место работы на карте или введи адрес"
        : (demo ? "Пример · " : "") +
          (areas.length
            ? "Жилых точек — " + areas.length
            : "Нет подходящих точек. Измени условия."),
  );
  const groups = new Map();
  for (const a of areas) {
    if (!groups.has(a.name)) groups.set(a.name, a);
    L.circle([a.lat, a.lon], {
      radius: 280,
      weight: 0,
      fillColor: "#8150ff",
      fillOpacity: 0.21,
      interactive: false,
    }).addTo(zones);
  }
  if (wants.has("shop"))
    for (const [y, x, name] of info.shops)
      L.circleMarker([y, x], {
        radius: 4,
        color: "#fff",
        weight: 1,
        fillColor: "#d0690a",
        fillOpacity: 1,
      })
        .addTo(zones)
        .bindTooltip(el("span", String(name)));
  for (const a of list) {
    box.append(card(a));
    const html = el(
      "span",
      a.price
        ? money(a.price)
        : a.min != null
          ? "≈ " + a.min + " мин"
          : "Мой адрес",
    );
    L.marker([a.lat, a.lon], {
      icon: L.divIcon({
        html,
        className: "priceTag",
        iconAnchor: [28, 32],
        iconSize: [80, 32],
      }),
    })
      .addTo(points)
      .bindTooltip(el("span", a.title))
      .on("click", () => drawRoute(a));
  }
  const excluded = personal.filter(
    (x) =>
      x.city === city.id &&
      (!starred || stars.has(x.id)) &&
      !list.some((a) => a.id === x.id),
  );
  if (excluded.length) {
    const d = el("details");
    d.append(el("summary", "Мои адреса вне условий · " + excluded.length));
    for (const a of excluded) d.append(card(a, true));
    box.append(d);
  }
  if (!starred && groups.size) {
    districts.append(el("p", "Ближайшие жилые точки · ориентиры", "muted"));
    for (const [name, a] of groups) {
      const b = button(name, () => {
        map.setView([a.lat, a.lon], 15);
        L.popup()
          .setLatLng([a.lat, a.lon])
          .setContent(el("strong", name + " · ≈ " + a.min + " мин до работы"))
          .openOn(map);
        if (innerWidth <= 760) $("#mapwrap").scrollIntoView();
      });
      b.append(el("span", "≈ " + a.min + " мин"));
      districts.append(b);
    }
  }
}
function favorites(on) {
  starred = on;
  press($("#saved"), on);
  press($("#rent"), !on);
  calculate();
  $("#results").scrollTop = 0;
  if (innerWidth <= 760) (on ? $("#results") : $(".filters")).scrollIntoView();
}
$("#saved").onclick = () => favorites(true);
$("#rent").onclick = () => favorites(false);
function toggleAdd(on) {
  $("#add").hidden = !on;
  $("#check").replaceChildren(
    icon(on ? "X" : "Plus"),
    on ? "Отмена" : "Проверить адрес квартиры",
  );
  if (on) {
    $("#home").focus();
    $("#add").scrollIntoView({ block: "nearest" });
  } else {
    home = null;
    $("#add").reset();
    $("#homeList").hidden = true;
  }
  calculate();
}
$("#check").onclick = () => toggleAdd($("#add").hidden);
function addPersonal(p) {
  const url = p.url ? Catalog.link(p.url) : null,
    price = p.price ? Number(p.price) : null;
  if (
    !valid(p) ||
    typeof p.title !== "string" ||
    !p.title.trim() ||
    (p.url && !url) ||
    (p.price && !(price > 0 && price <= 100000)) ||
    personal.length >= 2000
  )
    return false;
  const id = crypto.randomUUID();
  personal.push({
    id,
    lat: p.lat,
    lon: p.lon,
    title: p.title.slice(0, 160),
    url,
    price,
    city: city.id,
  });
  if (starred) stars.add(id);
  return true;
}
$("#add").onsubmit = (e) => {
  e.preventDefault();
  if (
    !home ||
    !addPersonal({ ...home, url: $("#url").value, price: $("#price").value })
  ) {
    $("#formHint").textContent =
      "Выбери адрес из списка или на карте. Ссылка должна начинаться с https://";
    return;
  }
  save();
  toggleAdd(false);
};
$("#import").onchange = async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const id = city?.id;
  try {
    if (file.size > 2e6 || !info) throw Error();
    const raw = JSON.parse(await file.text()),
      rows = Array.isArray(raw) ? raw : raw.listings;
    if (!Array.isArray(rows) || rows.length > 2000 || id !== city.id)
      throw Error();
    const count = rows.filter(
      (a) =>
        a &&
        (!a.currency || a.currency === "BYN") &&
        (!a.city || a.city === id) &&
        addPersonal(a),
    ).length;
    save();
    calculate();
    $("#importStatus").textContent =
      "Добавлено адресов: " + count + " из " + rows.length;
  } catch {
    $("#importStatus").textContent =
      "Проверь файл (JSON до 2 МБ) и выбранный город.";
  }
  e.target.value = "";
};
boot();
