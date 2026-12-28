"use strict";
const Catalog = (() => {
  const day = 86400000;
  function link(value, domain) {
    try {
      const u = new URL(value);
      return u.protocol === "https:" &&
        !u.username &&
        !u.password &&
        !u.port &&
        (!domain || domain === u.hostname)
        ? u.href
        : null;
    } catch {
      return null;
    }
  }
  function inside(x, c) {
    return (
      Number.isFinite(x.lat) &&
      Number.isFinite(x.lon) &&
      Math.abs(x.lat - c.lat) * 111.195 <= c.km &&
      Math.abs(x.lon - c.lon) * 111.195 * Math.cos((c.lat * Math.PI) / 180) <=
        c.km
    );
  }
  function timestamp(s) {
    if (
      typeof s !== "string" ||
      !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/.test(s) ||
      !Number.isFinite(Date.parse(s))
    )
      throw Error("Дата недействительна");
    return Date.parse(s);
  }
  function read(data, cities, providers, now = Date.now()) {
    if (
      data.schema !== 2 ||
      !Array.isArray(data.listings) ||
      data.listings.length > 2000
    )
      throw Error("Формат каталога");
    if (
      data.state === "disconnected" &&
      !data.listings.length &&
      data.asOf === null
    )
      return { items: [], status: "Каталог пока не подключён" };
    const p = providers.find(
      (p) => p.id === data.provider && p.permission && p.domain && p.name,
    );
    if (!p || data.state !== "active") throw Error("Источник не подтверждён");
    const t = timestamp(data.asOf);
    if (t > now) throw Error("Будущая дата");
    const used = new Set(),
      items = [];
    let expires = t + day;
    for (const row of data.listings) {
      const city = cities.find((c) => c.id === row.city);
      const url = link(row.url, p.domain),
        checked = timestamp(row.checkedAt);
      if (
        !city ||
        !inside(row, city) ||
        typeof row.id !== "string" ||
        !row.id ||
        used.has(row.id) ||
        !url ||
        !Number.isFinite(row.price) ||
        row.price <= 0 ||
        row.price > 100000 ||
        row.currency !== "BYN" ||
        row.period !== "month" ||
        typeof row.title !== "string" ||
        !row.title.trim() ||
        row.title.length > 160 ||
        checked > t ||
        !Number.isInteger(row.rooms) ||
        row.rooms < 1 ||
        row.rooms > 20 ||
        typeof row.active !== "boolean"
      )
        throw Error("Некорректная запись");
      used.add(row.id);
      if (!row.active || now - checked >= day) continue;
      expires = Math.min(expires, checked + day);
      items.push({
        id: p.id + ":" + row.id,
        city: city.id,
        title: row.title,
        lat: row.lat,
        lon: row.lon,
        price: row.price,
        rooms: row.rooms,
        url,
        checkedAt: row.checkedAt,
      });
    }
    return {
      items: now >= t + day ? [] : items,
      status:
        now >= t + day
          ? "Каталог устарел"
          : p.name + " · обновлено " + new Date(t).toLocaleString("ru-RU"),
      fresh: now < t + day,
      expires,
    };
  }
  return { read, link, inside };
})();
if (typeof module !== "undefined") module.exports = Catalog;
