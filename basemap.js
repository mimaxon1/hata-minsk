"use strict";
function basemap(data, filters) {
  const groups = {
    green: [],
    park: [],
    waterFill: [],
    river: [],
    local: [],
    medium: [],
    main: [],
  };
  const project = (p) => L.CRS.EPSG3857.latLngToPoint(L.latLng(p), 12);
  for (const [kind, pts] of data.features) {
    const path = pts.map(project);
    groups[kind].push({ path, b: L.bounds(path) });
  }
  const labels = data.labels
    .map(([name, y, x, type]) => ({ name, p: project([y, x]), type }))
    .sort((a, b) => score(b.type) - score(a.type));
  function score(t) {
    return (
      {
        city: 8,
        town: 7,
        suburb: 6,
        park: 5,
        quarter: 4,
        main: 3,
        neighbourhood: 2,
        medium: 1,
      }[t] || 0
    );
  }
  const layer = L.gridLayer({
    tileSize: 512,
    keepBuffer: 1,
    updateWhenIdle: true,
    noWrap: true,
  });
  layer.createTile = function (coords) {
    const el = document.createElement("canvas"),
      dpr = Math.min(2, window.devicePixelRatio || 1);
    el.width = el.height = 512 * dpr;
    const ctx = el.getContext("2d"),
      z = coords.z,
      f = 2 ** (z - 12),
      x = coords.x * 512,
      y = coords.y * 512;
    const frame = L.bounds(
      [(x - 16) / f, (y - 16) / f],
      [(x + 528) / f, (y + 528) / f],
    );
    ctx.scale(dpr, dpr);
    ctx.fillStyle = "#eeeae4";
    ctx.fillRect(0, 0, 512, 512);
    ctx.lineCap = ctx.lineJoin = "round";
    function draw(kind, color, width = 0) {
      ctx.strokeStyle = ctx.fillStyle = color;
      ctx.lineWidth = width || 1;
      for (const { path, b } of groups[kind]) {
        if (!frame.intersects(b)) continue;
        ctx.beginPath();
        for (let i = 0; i < path.length; i++) {
          const p = path[i];
          if (i === 0) ctx.moveTo(p.x * f - x, p.y * f - y);
          else ctx.lineTo(p.x * f - x, p.y * f - y);
        }
        if (width) ctx.stroke();
        else ctx.fill();
      }
    }
    const w = Math.min(8, Math.sqrt(f));
    draw("green", "#c4ec99");
    draw("park", filters.has("park") ? "#94dd6a" : "#b8eb90");
    draw("waterFill", filters.has("water") ? "#52bcee" : "#82cef9");
    draw("river", "#91d4f7", 2 * w);
    draw("local", "#fff", 1.25 * w);
    draw("medium", "#fff", 3 * w);
    draw("main", "#eac274", 5 * w);
    draw("main", "#fff", 3.6 * w);
    draw("main", "#ffe39b", 1.9 * w);
    const used = new Set(),
      seen = new Set();
    for (const { name, p, type } of labels) {
      const priority = score(type);
      if (priority < (z <= 11 ? 6 : z === 12 ? 4 : z === 13 ? 2 : 0)) continue;
      const a = p.x * f,
        b = p.y * f,
        key = Math.floor(a / 138) + ":" + Math.floor(b / 50);
      if (used.has(key) || seen.has(name)) continue;
      used.add(key);
      seen.add(name);
      if (a < x - 130 || a > x + 642 || b < y - 40 || b > y + 552) continue;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font =
        (priority >= 6 ? "bold " : "") +
        (type === "city" ? 25 : priority >= 4 ? 13 : 11) +
        "px Arial";
      ctx.lineWidth = 3;
      ctx.strokeStyle = "#ffffffee";
      ctx.fillStyle =
        type === "park" ? "#286527" : type === "city" ? "#191428" : "#4c4946";
      const text = type === "suburb" ? name.toUpperCase() : name;
      ctx.strokeText(text, a - x, b - y, 155);
      ctx.fillText(text, a - x, b - y, 155);
    }
    return el;
  };
  return layer;
}
