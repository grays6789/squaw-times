/* KT Times · private ski-day processor.
   Coordinates are [longitude, latitude] in WGS84. Times are Unix ms. Distances
   and sensor speeds are SI. Only the explicitly named mph fields use miles.
   This module performs no network, storage or location-service operations. */
(function (root) {
  'use strict';
  const MX = 86200, MY = 111195, CELL = 150, MAX_GAP = 45, MPH = 2.23693629;
  // Standing within this distance of a loader, in metres, counts as its line.
  const AT_LOADER = 60, LONG_STOP = 300000;
  // Crowds gather around a loader before the lifts open. Later in the day a
  // long, motionless stop this far from one is a break. Farther out, where a moving line
  // always creeps forward, standing completely still is a break much sooner.
  const AT_LOADER_LATER = 40, OPENING_HOUR = 10, STILL_STOP = 150000;
  const WALK_IN = 40, WALK_PACE = .7;
  // Around a loader the ground is level: skiers skate from lift to lift there,
  // along the last metres of mapped runs. Less than LAP_DROP is no descent.
  const BASE_AREA = 150, BASE_RISE = 8, LAP_DROP = 40, SKATE = 4.5;
  // Runs are mapped as one line, but faces and bowls are skied well to the
  // side of it. NEAR metres is a plain match. Up to WIDE metres is one only
  // when nothing is nearer and the skier follows that line for a while.
  const NEAR = 41, WIDE = 90;
  const X = lng => (lng + 120.4) * MX;
  const Y = lat => (lat - 39.1) * MY;
  const cellXY = (x, y) => Math.floor(x / CELL) + '_' + Math.floor(y / CELL);
  const cell = (lng, lat) => cellXY(X(lng), Y(lat));
  const center = id => {
    const [x, y] = String(id).split('_').map(Number);
    return [(x + .5) * CELL / MX - 120.4, (y + .5) * CELL / MY + 39.1];
  };
  const tahoe = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' });
  const hourCache = new Map();
  function clock(t) {
    const key = Math.floor(Number(t) / 3600000);
    if (!hourCache.has(key)) {
      if (hourCache.size > 512) hourCache.clear();
      const o = {};
      for (const p of tahoe.formatToParts(new Date(Number(t)))) o[p.type] = p.value;
      hourCache.set(key, Object.freeze({ date: o.year + '-' + o.month + '-' + o.day, hour: Number(o.hour) % 24 }));
    }
    return hourCache.get(key);
  }
  const number = v => v == null || v === '' || !Number.isFinite(+v) ? null : +v;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const dist = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
  function normalize(raw) {
    if (!raw) return null;
    const v = raw.coords || raw, lng = number(v.lng ?? v.lon ?? v.longitude),
      lat = number(v.lat ?? v.latitude), a = number(v.accuracy ?? v.horizontalAccuracy),
      alt = number(v.alt ?? v.altitude ?? v.ele), speed = number(v.speed),
      tv = raw.t ?? raw.timestamp ?? raw.time;
    let t = number(tv);
    if (t == null && typeof tv === 'string') t = number(Date.parse(tv));
    if (t != null && t >= 1e9 && t < 1e10) t *= 1000;
    if (lng == null || lat == null || t == null || Math.abs(lng) > 180 || Math.abs(lat) > 90 ||
        Math.abs(t) > 8.64e15 || (a != null && (a > 65 || a < 0))) return null;
    const p = { lng, lat, t: Math.round(t), alt: alt != null && alt > -500 && alt < 10000 ? alt : null,
      accuracy: a, speed: speed != null && speed >= 0 && speed < 52 ? speed : null };
    if (raw.break || raw.breakBefore) p.break = true;
    return p;
  }

  // Build a local metric segment index once per mountain. Every candidate is
  // scored against the actual polyline, never just its two endpoints.
  const indexed = new WeakMap();
  const empty = Object.freeze({ lifts: [], trails: [] });
  // Include the interiors of bowls and glades even away from a trail's
  // centreline. Rasterize at the same 150 m resolution as day counts.
  function addInterior(area, ring) {
    if (!Array.isArray(ring) || ring.length < 3) return;
    const edges = ring.map(p => [X(p[0]) / CELL, Y(p[1]) / CELL]);
    const ys = edges.map(p => p[1]);
    const lo = Math.floor(Math.min(...ys)), hi = Math.ceil(Math.max(...ys));
    if (!Number.isFinite(lo + hi) || hi - lo > 300) return;
    for (let row = lo; row < hi; ++row) {
      const y = row + .5, cuts = [];
      for (let i = 0, j = edges.length - 1; i < edges.length; j = i++) {
        const [ax, ay] = edges[j], [bx, by] = edges[i];
        if ((ay > y) !== (by > y)) cuts.push(ax + (y - ay) * (bx - ax) / (by - ay));
      }
      cuts.sort((a,b) => a - b);
      for (let k = 1; k < cuts.length; k += 2) {
        if (cuts[k] - cuts[k - 1] > 300) continue;
        for (let col = Math.ceil(cuts[k - 1] - .5); col + .5 < cuts[k]; col++)
          area.add(col + '_' + row);
      }
    }
  }
  function buildIndex(mountain) {
    if (indexed.has(mountain)) return indexed.get(mountain);
    const tiles = new Map(), area = new Set(), names = new Map(), lengths = new Map(), stations = [], slopes = new Map();
    for (const kind of ['lifts', 'trails']) {
      for (const f of mountain[kind] || []) {
        if (f.id == null || !Array.isArray(f.path) || f.path.length < 2) continue;
        const coords = f.path.filter(p => p && Number.isFinite(+p[0]) && Number.isFinite(+p[1]))
          .map(p => ({ x: X(p[0]), y: Y(p[1]), z: number(p[2]) }));
        if (coords.length < 2) continue;
        const cabin = f.type === 'gondola' || f.type === 'cable_car';
        const route = { id: f.id, key: f.id, cabin, carpet: f.type === 'magic_carpet', name: f.name || String(f.id), base: coords[0],
          top: coords[coords.length - 1], length: 0, lines: [] };
        names.set(f.id, route.name);
        for (let j = 1; j < coords.length; j++) {
          const a = coords[j - 1], b = coords[j], d = dist(a, b);
          if (!(d > .05) || d > 25000) continue;
          const line = { a, b, dx: (b.x - a.x) / d, dy: (b.y - a.y) / d,
            len: d, offset: route.length, route };
          route.length += d;
          route.lines.push(line);
          const minI = Math.floor((Math.min(a.x, b.x) - WIDE) / CELL);
          const maxI = Math.floor((Math.max(a.x, b.x) + WIDE) / CELL);
          const minJ = Math.floor((Math.min(a.y, b.y) - WIDE) / CELL);
          const maxJ = Math.floor((Math.max(a.y, b.y) + WIDE) / CELL);
          for (let i = minI; i <= maxI; i++) for (let k = minJ; k <= maxJ; k++) {
            const mid = { x: (i + .5) * CELL, y: (k + .5) * CELL };
            const reach = project(line, mid).cross;
            if (reach > WIDE + CELL * Math.SQRT1_2) continue;
            const key = i + '_' + k;
            if (!tiles.has(key)) tiles.set(key, { lifts: [], trails: [] });
            tiles.get(key)[kind].push(line);
            if (reach <= 175) area.add(key);
          }
        }
        lengths.set(f.id, route.length);
        if (kind === 'lifts' && route.length) stations.push(route);
        if (kind === 'trails') slopes.set(f.id, route.lines);
        if (kind === 'lifts' && cabin) {
          // A gondola download is neither a downhill run nor a new uphill wait.
          route.download = { id: f.id, key: 'download:' + f.id, name: route.name, cabin,
            base: route.top, top: route.base, length: route.length, descending: true };
        }
      }
    }
    const allowed = Array.isArray(mountain.cells) && mountain.cells.length ? new Set(mountain.cells) : null;
    if (!allowed) for (const ring of Object.values(mountain.boundaries || {})) addInterior(area, ring);
    // Practice runs that lie almost wholly on such ground still count.
    const level = new Set();
    for (const [id, lines] of slopes) {
      let own = 0;
      for (const l of lines) {
        const n = Math.max(1, Math.ceil(l.len / 10));
        for (let k = 0; k < n; k++) {
          const f = (k + .5) / n, p = { x: l.a.x + (l.b.x - l.a.x) * f, y: l.a.y + (l.b.y - l.a.y) * f };
          const z = l.a.z == null || l.b.z == null ? null : l.a.z + (l.b.z - l.a.z) * f;
          if (z == null || !stations.some(r => r.base.z != null && z - r.base.z < BASE_RISE && dist(p, r.base) < BASE_AREA)) own += l.len / n;
        }
      }
      if (own < Math.max(100, .5 * lengths.get(id))) level.add(id);
    }
    const idx = { names, lengths, tiles, area: allowed || area, stations, level };
    indexed.set(mountain, idx);
    return idx;
  }
  function project(l, p) {
    const x = p.x - l.a.x, y = p.y - l.a.y;
    const q = clamp(x * l.dx + y * l.dy, 0, l.len);
    return { route: l.route, s: l.offset + q,
      z: l.a.z == null || l.b.z == null ? null : l.a.z + (l.b.z - l.a.z) * q / l.len,
      cross: Math.sqrt((x - l.dx * q) ** 2 + (y - l.dy * q) ** 2) };
  }
  function nearest(route, p) {
    let best = null;
    for (const l of route.lines) {
      const q = project(l, p);
      if (!best || q.cross < best.cross) best = q;
    }
    return best;
  }
  // Every mapped run this fix could be on, not only the closest. Neighbours
  // often merge or run side by side, so one fix cannot tell them apart. The
  // whole descent decides which of them was skied, in _creditTrails.
  function matchTrails(lines, p, history) {
    const dx = p.x - history.x, dy = p.y - history.y, d = Math.hypot(dx, dy);
    const found = new Map();
    for (const l of lines) {
      const q = project(l, p);
      if (q.cross > WIDE) continue;
      const bearing = d > 4 ? Math.abs((dx * l.dx + dy * l.dy) / d) : 1;
      const wide = q.cross > NEAR;
      if (wide ? bearing < .5 || q.s <= 0 || q.s >= l.route.length ||
          (p.z != null && q.z != null && Math.abs(p.z - q.z) > 40)
        : q.cross + (1 - bearing) * 31 > 44) continue;
      const prev = found.get(l.route.id);
      if (!prev || q.cross < prev.cross) found.set(l.route.id, { s: q.s, z: q.z, cross: q.cross, wide });
    }
    let closest = Infinity;
    for (const q of found.values()) closest = Math.min(closest, q.cross);
    const reach = closest > NEAR ? closest + 10 : Math.min(NEAR, Math.max(20, closest + Math.max(15, Math.min(p.acc, 25))));
    for (const q of found.values()) q.likely = q.cross <= reach;
    return found;
  }
  const standReach = t => clock(t).hour < OPENING_HOUR ? AT_LOADER : AT_LOADER_LATER;
  function matchLifts(lines, p) {
    const found = new Map();
    for (const l of lines) {
      const q = project(l, p), prev = found.get(l.route.id);
      if (q.cross <= 54 && (!prev || q.cross < prev.cross)) {
        found.set(l.route.id, q);
        const r = l.route.download;
        if (r) found.set(r.key, { route: r, s: r.length - q.s, z: q.z, cross: q.cross });
      }
    }
    return found;
  }
  // Files exported without a speed sensor can jump around by several metres
  // even while standing still. Estimate velocity from a local line fit.
  function trend(hist, start, end) {
    const a = hist[start];
    let t = 0, tt = 0, x = 0, y = 0, xt = 0, yt = 0;
    for (let k = start; k <= end; ++k) {
      const h = hist[k], s = (h.t - a.t) / 1000;
      t += s; tt += s * s;
      x += h.x - a.x; y += h.y - a.y;
      xt += (h.x - a.x) * s; yt += (h.y - a.y) * s;
    }
    const n = end - start + 1;
    return Math.hypot(n * xt - x * t, n * yt - y * t) / Math.max(.01, n * tt - t * t);
  }

  class SkiEngine {
    constructor(mountain = {}, points = []) {
      this.index = buildIndex(mountain);
      this.points = [];
      this.waits = [];
      this.ascents = [];
      this._meta = [];
      this._pieces = [];
      this._dirty = 1;
      this._cut = false;
      this._first = 0;
      this._ride = null;
      this._grounded = 0;
      this._climb = null;
      this._credited = new Map();
      this._snapshot = null;
      this.rejected = 0;
      for (const p of points || []) this.add(p);
    }
    // A gap ends both line and ride inference, including across GPX segments.
    pause() { this._cut = true; this._ride = null; this._snapshot = null; }
    add(raw) {
      const p = normalize(raw), i = this.points.length, prev = this._meta[i - 1];
      if (raw && (raw.break || raw.breakBefore)) this.pause();
      if (!p || (prev && p.t <= prev.t)) { this.rejected++; this._snapshot = null; return null; }
      const m = { x: X(p.lng), y: Y(p.lat), t: p.t, z: p.alt, acc: p.accuracy ?? 6,
        speed: p.speed, motion: 0, dt: 0, horiz: 0, type: 'rest', liftId: null };
      const dt = prev ? (m.t - prev.t) / 1000 : 0;
      const gap = this._cut || !i || dt > MAX_GAP;
      // Reflections off rock and trees move a fix sideways while the speed
      // sensor stays steady. The allowance grows with time, so a real change
      // of position is accepted within a few seconds.
      const top = m.speed == null || prev?.speed == null ? 52
        : Math.min(52, Math.max(m.speed, prev.speed) * 1.5 + 8);
      if (!gap && (dt < .42 || dist(m, prev) > dt * 52 + Math.min(23, m.acc + prev.acc) ||
          dist(m, prev) > dt * top + 1.5 * (m.acc + prev.acc))) {
        this.rejected++; this._snapshot = null;
        return null;
      }
      if (gap) {
        const lost = !this._cut && prev ? this._bridgeLift(prev, m, dt) : null;
        if (lost !== null) { m.dt = dt; m.type = 'lift'; m.liftId = lost.id; }
        this._lastRide = null;
        this._first = i;
        this._ride = null;
        this._climb = lost === null ? null : this._rideThroughGap(i, lost);
        this._cut = false;
        if (i && lost === null) p.break = true;
      }
      this._snapshot = null;
      this.points.push(p);
      this._meta.push(m);
      const chunk = this.index.tiles.get(cellXY(m.x, m.y)) || empty;
      m.lifts = matchLifts(chunk.lifts, m);
      if (gap) return p;
      m.dt = dt;
      const anchor = this._back(i, 5), a = this._meta[anchor], span = (m.t - a.t) / 1000;
      const chord = dist(prev, m), motion = dist(m, a) / span, step = chord / dt;
      const device = m.speed != null && m.speed <= Math.max(7, motion * 2.5 + 2) ? m.speed : null;
      const fitStart = device === null ? this._back(i, clamp(m.acc * 1.15, 10, 21)) : anchor;
      const fitSpan = (m.t - this._meta[fitStart].t) / 1000;
      const fit = device == null ? trend(this._meta, fitStart, i) : device;
      const filtered = device == null ? fit : .85 * device + .15 * motion;
      const floor = device == null ? Math.max(2.1, m.acc * 2.15 / fitSpan) : 2.1;
      // A single phone jitter sample cannot create a ski run or a speed record.
      m.motion = motion; m.fit = fit;
      m.mph = clamp(filtered, 0, 47) * MPH;
      m.horiz = dt * (device != null ? .12 * Math.min(step, device + 4) + .88 * device
        : .35 * Math.min(step, fit + 2) + .65 * fit);
      if (prev.z != null && p.alt != null) {
        const delta = clamp(p.alt - prev.z, -Math.max(7, dt * 23), Math.max(7, dt * 23));
        m.z = prev.z + delta * (1 - Math.exp(-dt / 2.7));
      }
      const moving = (filtered >= floor || (prev.type === 'ski' && filtered >= .78 * floor))
        && (step > .85 || (device != null && device > 2));
      if (moving) {
        m.type = 'ski';
        if (m.acc <= 40) m.trails = matchTrails(chunk.trails, m, a);
      }
      m.ground = { type: m.type };
      if (this._ride && this._advanceRide(i)) return p;
      if (this._ride && this._grounded !== i && this._neverRose(this._meta[i - 1])) this._withdrawRide(i);
      if (this._ride && this._grounded !== i) this._lastRide = { ...this._ride, end: i - 1 };
      this._ride = null;
      if (m.lifts.size) this._findRide(i);
      if (this._ride) this._climb = null;
      else this._trackClimb(i);
      return p;
    }
    // Nobody skis steadily uphill. When a ride follows no cable closely enough
    // to be matched live, its climb still counts as a ride and separates the
    // runs on either side. It never measures or confirms a line.
    _trackClimb(i) {
      const hist = this._meta, m = hist[i], c = this._climb;
      if (m.z == null) return;
      if (!c || m.z <= hist[c.from].z || m.z < hist[c.top].z - 8) {
        this._climb = { from: i, top: i, marked: i, checked: 0, lift: null };
        return;
      }
      if (m.z <= hist[c.top].z) return;
      c.top = i;
      const low = hist[c.from], gain = m.z - low.z;
      if (c.checked !== Infinity && (gain < 40 || m.t - low.t < 30000)) return;
      if (gain >= c.checked + 20) {
        c.checked = gain;
        // Hiking up is slower than any chair, and driving up is faster.
        const chord = dist(low, m);
        let moved = 0;
        for (let k = c.from + 1; k <= i; k++) if (hist[k].type === 'ski' || hist[k].climb) moved += hist[k].horiz;
        c.ride = moved >= .6 * chord && chord <= 12.5 * (m.t - low.t) / 1000;
        const lift = c.ride ? this._climbLift(c.from, i) : null;
        if (lift !== c.lift) { c.lift = lift; c.marked = c.from; }
      }
      if (!c.ride) return;
      this._dirty = Math.min(this._dirty, c.marked + 1);
      while (c.marked < i) { const h = hist[++c.marked]; h.climb = true; h.climbLift = c.lift; }
    }
    // The cable that best explains a whole climb, or null when none does or
    // two neighbours explain it equally well.
    _climbLift(from, to) {
      const hist = this._meta, step = Math.max(1, Math.floor((to - from) / 12));
      let best = null, second = Infinity;
      for (const route of this.index.stations) {
        let last = null, first = 0, cross = 0, n = 0, fits = true;
        for (let k = from; fits && k <= to; k = k === to ? to + 1 : Math.min(to, k + step)) {
          const q = nearest(route, hist[k]);
          if (q.cross > 110 || (last != null && q.s < last - 30)) fits = false;
          if (last == null) first = q.s;
          last = q.s; cross += q.cross; n++;
        }
        const mean = cross / n;
        if (!fits || mean > 60 || last - first < Math.max(60, .8 * dist(hist[from], hist[to]))) continue;
        if (!best || mean < best.mean) { second = best ? best.mean : Infinity; best = { id: route.id, mean }; }
        else second = Math.min(second, mean);
      }
      return best && second - best.mean >= 10 ? best.id : null;
    }
    // The signal can drop inside a cabin or a deep pocket. If it was lost low
    // on a lift and came back higher on the same one, that was a ride.
    _bridgeLift(prev, m, dt) {
      if (dt > 2700 || prev.z == null || m.z == null || m.z - prev.z < 25) return null;
      let best = null, second = Infinity;
      for (const route of this.index.stations) {
        const a = nearest(route, prev), b = nearest(route, m), run = b.s - a.s;
        if (a.cross > 70 || b.cross > 70 || run < Math.max(100, .25 * route.length) ||
            run / dt < .5 || run / dt > 12.5 ||
            (a.z != null && b.z != null && Math.abs(b.z - a.z - (m.z - prev.z)) > 45)) continue;
        const cross = a.cross + b.cross;
        if (!best || cross < best.cross) { second = best ? best.cross : Infinity; best = { route, cross }; }
        else second = Math.min(second, cross);
      }
      return best && second - best.cross >= 15 ? best.route : null;
    }
    // The part of the ride recorded before the signal dropped, and the rest of
    // the climb after it came back, belong to the same trip.
    _rideThroughGap(i, route) {
      const hist = this._meta;
      let k = i - 1, s = nearest(route, hist[k]).s;
      while (hist[k].dt && hist[k].type === 'ski') {
        const q = nearest(route, hist[k]), before = nearest(route, hist[k - 1]);
        if (q.cross > 70 || before.s > s + 1 || before.s < 1) break;
        hist[k].climb = true; hist[k].climbLift = route.id;
        s = before.s; k--;
      }
      this._dirty = Math.min(this._dirty, k + 1);
      return { from: i, top: i, marked: i, checked: Infinity, lift: route.id, ride: true };
    }
    _kind(i) { const h = this._meta[i]; return h.climb && h.type !== 'lift' && h.type !== 'wait' ? 'lift' : h.type; }
    _liftAt(i) { const h = this._meta[i]; return h.liftId ?? (this._kind(i) === 'lift' ? h.climbLift ?? null : null); }
    _back(i, sec) {
      const limit = this._meta[i].t - sec * 1000;
      while (i > this._first && this._meta[i].t > limit) i--;
      return i;
    }
    _advanceRide(i) {
      const ride = this._ride, m = this._meta[i], q = m.lifts.get(ride.key);
      const tolerance = Math.min(22, m.acc * 1.6);
      if (!q || q.s < ride.best - 22 - tolerance || q.s - ride.best > m.dt * 15 + tolerance) return false;
      if (ride.best >= ride.length - 5 && q.s <= ride.best + 1.1 &&
          (m.speed == null || m.speed < 1.1 || q.cross > 6)) return false;
      if (ride.best > ride.length - 26 && (q.cross > 17 || q.s < ride.best - 8 ||
          (m.t - ride.lastMove > 10000 && ride.best >= ride.length - 10))) return false;
      if (q.s > ride.best + 1.5) { ride.lastMove = m.t; ride.best = q.s; }
      if (this._neverLeftGround(m, q)) { this._withdrawRide(i); return false; }
      m.type = 'lift'; m.liftId = ride.id;
      this._checkAscent(i);
      return true;
    }
    // Cables cross level ground on the way to other lifts. The Funitel passes
    // 15 m from the Wa She Shu loader, so walking or skating there follows it.
    // A supposed rider who then stops without having gained height is standing.
    _neverLeftGround(m, q) {
      const ride = this._ride;
      if (ride.descending || ride.wait?.verified) return false;
      const from = this._meta[ride.from], rise = m.z == null || from.z == null ? null : m.z - from.z;
      if (rise != null && rise >= 8) return false;
      const start = from.lifts.get(ride.key);
      const under = rise != null && q.z != null && start?.z != null && q.z - start.z - rise > 12;
      if (m.t - ride.lastMove < 20000) {
        // Still moving, but far below the cable and slower than any cabin.
        const k = Math.max(ride.from, this._back(this._meta.length - 1, 20)), before = this._meta[k].lifts.get(ride.key);
        return under && ride.cabin && !!before && m.t - this._meta[k].t >= 18000 &&
          (q.s - before.s) / ((m.t - this._meta[k].t) / 1000) < 4;
      }
      if (under) return true;
      return dist(m, q.route.base) > AT_LOADER &&
        this.index.stations.some(r => r.id !== ride.id && dist(m, r.base) < AT_LOADER);
    }
    // The same, once it is over: the cable climbed and the skier did not.
    _neverRose(m) {
      const ride = this._ride, from = this._meta[ride.from];
      if (ride.descending || ride.wait?.verified || m.z == null || from.z == null) return false;
      const a = from.lifts.get(ride.key), b = m.lifts.get(ride.key);
      if (!a || !b || a.z == null || b.z == null || b.s - a.s > 350) return false;
      return b.z - a.z >= 12 && m.z - from.z < .3 * (b.z - a.z);
    }
    // Restore what the fixes showed before the ride was assumed, including
    // any line that was measured for it. Verified rides are never withdrawn.
    _withdrawRide(i) {
      const hist = this._meta, ride = this._ride;
      let k = i;
      // A download that ended here is a ride of its own on the same lift.
      while (k > this._first && (k === i || (hist[k].liftId === ride.id &&
          (hist[k].type === 'lift' ? k > ride.from : ride.wait && hist[k].type === 'wait')))) {
        const h = hist[k--];
        h.type = h.ground.type; h.liftId = null;
      }
      if (ride.wait && this.waits.at(-1) === ride.wait) this.waits.pop();
      this._dirty = Math.min(this._dirty, k + 1);
      this._grounded = i;
    }
    _findRide(i) {
      const hist = this._meta, m = hist[i], first = Math.max(this._grounded, this._back(i, 30));
      if (first >= i - 1 || m.t - hist[first].t < 28000) return;
      let best = null;
      for (const pos of m.lifts.values()) {
        const id = pos.route.key;
        if (pos.cross > 35 || pos.s < 23) continue;
        let j = first, q;
        while (j < i && !(q = hist[j].lifts.get(id))) j++;
        if (!q || m.t - hist[j].t < 21500) continue;
        const advance = pos.s - q.s, seconds = (m.t - hist[j].t) / 1000;
        if (advance < Math.min(44, Math.max(23, pos.route.length * .28)) ||
            advance / seconds > 11.7 ||
            // Cabins outrun a person walking beneath their cable.
            advance / seconds < (pos.route.cabin ? 2.2 : .78) ||
            // Carpets move at walking pace, so skating past one is not riding it.
            (pos.route.carpet && hist.slice(j, i + 1).filter(h => h.mph > 1.8 * MPH).length > 3)) continue;
        let error = 0, count = 0, backward = 0, last = q.s, invalid = false;
        for (let k = j; k <= i; k++) {
          const h = hist[k], projection = h.lifts.get(id);
          if (!projection || h.type === 'lift' || h.type === 'wait') { invalid = true; break; }
          backward = Math.max(backward, last - projection.s);
          last = Math.max(last, projection.s);
          error += projection.cross;
          count++;
        }
        if (invalid || count < 3 || error / count > 27 || backward > 17) continue;
        const z = hist[j].z;
        if (pos.route.descending) {
          if (q.s > 205 || error / count > 14 || advance / seconds < 1.8 ||
            (m.z != null && z != null && m.z > z + 10)) continue;
        } else if (m.z != null && z != null && m.z < z - 10) continue;
        // At a busy base, adjacent chairs diverge. Prefer the path followed
        // consistently over the last half minute to the nearest terminal.
        const score = error / count + backward * .25 + pos.cross * .33;
        if (!best || score < best.score) best = { pos, j, score };
      }
      if (!best) return;
      const route = best.pos.route;
      const boarding = this._boarding(i, best.j, route);
      let k = boarding.index;
      // A rough patch of signal can lose the cable part way up. Picking the
      // same one up higher, without having come down, is still the same ride.
      const before = this._lastRide;
      if (!boarding.atBase && before?.key === route.key && before.end >= this._first && before.end < k &&
          best.pos.s >= before.best - 30 && hist[i].t - hist[before.end].t < 300000 &&
          (hist[i].z == null || hist[before.end].z == null || hist[i].z >= hist[before.end].z - 10)) {
        let same = true;
        for (let n = before.end + 1; n <= i && same; n++)
          same = hist[n].type !== 'lift' && hist[n].type !== 'wait' &&
            (hist[n].z == null || hist[before.end].z == null || hist[n].z >= hist[before.end].z - 12);
        if (same) k = before.end;
      }
      if (route.descending && (!boarding.atBase || m.t - hist[k].t < 44000)) return;
      if (m.t - hist[k].t < (route.length < 115 ? 14500 : 27000)) return;
      this._dirty = Math.min(k + 1, this._dirty);
      for (let j = k + 1; j <= i; j++) {
        hist[j].type = 'lift'; hist[j].liftId = route.id;
      }
      this._ride = { id: route.id, key: route.key, length: route.length, best: best.pos.s, lastMove: m.t,
        from: k, cabin: route.cabin, descending: !!route.descending };
      if (boarding.atBase && !route.descending) {
        this._ride.board = k;
        this._ride.wait = this._line(k, route, best.score);
        this._checkAscent(i);
      }
    }
    // A plausible ride in a personal replay is not sufficient evidence for a
    // shared report. Require a continuous, unambiguous trip from the loader
    // with sustained rise. Shallow starts may take longer to establish this.
    _checkAscent(i) {
      const ride = this._ride, wait = ride.wait;
      if (!wait?.accepted || wait.verified) return;
      const hist = this._meta, k = ride.board, end = hist[i], base = hist[k];
      const duration = (end.t - base.t) / 1000;
      // The mapped Alpine gondola profile dips after loading. On this cable
      // only, allow more time for subsequent sustained climbing to confirm
      // the earlier boarding. Delayed verification never triggers an alert.
      const delayed = ride.id === 'l-base-to-base-alpine' && duration <= 420;
      if (duration < 30 || (duration > 180 && !delayed) || i - k < 6) return;
      const pos = end.lifts.get(ride.key), start = base.lifts.get(ride.key);
      const progress = pos.s - start.s;
      if (progress < 85 || progress / duration < 1.8 || progress / duration > 11) return;

      let cross = 0, accuracy = 0, speeds = 0, moving = 0, good = 0;
      const low = [], high = [], middle = [];
      // The route must separate from adjacent chairs. A shared terminal or
      // crossing is fine, two essentially identical cables are ambiguous.
      const competing = new Set();
      for (const [id, q] of base.lifts)
        if (id !== ride.key && !q.route.descending && q.s < 40) competing.add(id);
      for (let j = k; j <= i; j++) {
        const h = hist[j], q = h.lifts.get(ride.key);
        if (!q || q.cross > 32 || h.acc > 25 || (j > k && h.dt > 12)) return;
        for (const id of competing) {
          const other = h.lifts.get(id);
          if (!other || other.cross > q.cross + Math.max(12, 2 * h.acc)) competing.delete(id);
        }
        cross += q.cross;
        accuracy += h.acc;
        if (j > k && h.speed != null) {
          speeds++;
          if (h.speed >= 1.5 && h.speed <= 12.5) moving++;
        }
        // Use independent raw altitude fixes so a single spike cannot
        // generate a run of correlated, smoothed samples above the threshold.
        const alt = this.points[j].alt;
        if (alt == null) continue;
        good++;
        const f = (h.t - base.t) / (end.t - base.t);
        if (f <= .2) low.push(alt);
        if (f >= .8) high.push(alt);
        if (f >= .3 && f <= .7) middle.push(alt);
      }
      const count = i - k + 1;
      if (competing.size || good < .75 * count || (speeds > 2 && moving < .7 * speeds) ||
          cross / count > 14 || accuracy / count > 16 ||
          low.length < 2 || high.length < 2 || middle.length < 2) return;
      const median = a => a.sort((a,b) => a - b)[Math.floor(a.length / 2)];
      // Conservative medians at both ends when there are only two samples.
      const first = median(low), last = -median(high.map(x => -x)), mid = median(middle);
      const rise = last - first;
      if (rise < 12 || rise > progress * .95) return;
      if (mid < first + 2 || mid > last - 2 || duration > 180) {
        if (!delayed || progress < 1200) return;
        // Retain net gain from loading, plus a rising final segment with
        // independent medians. Reject a level traverse or a lone spike.
        const tail = [[], [], []];
        for (let j = i; j >= k; j--) {
          const distance = pos.s - hist[j].lifts.get(ride.key).s;
          if (distance > 330) break;
          const height = this.points[j].alt;
          if (distance >= 0 && distance < 300 && height != null)
            tail[Math.floor(distance / 100)].push(height);
        }
        if (tail.some(group => group.length < 3)) return;
        const [finish, center, early] = tail.map(median);
        if (finish - center < 5 || center - early < 5 || finish - early < 15) return;
      }
      const quality = Math.min(wait.quality, Math.round((.99 - accuracy / count / 125
        - cross / count / 105) * 100) / 100);
      if (quality < .75) return;
      // Replace the row rather than mutating an earlier published snapshot.
      const verified = { ...wait, verified: true };
      this.waits[this.waits.length - 1] = ride.wait = verified;
      // A walk-on can measure a short wait. It is not proof of a queue
      // beginning to move and never contributes to a reopening alert.
      if (wait.seconds >= 15 && duration <= 180) this.ascents.push({
        liftId: ride.id, boardedAt: base.t, observedAt: end.t, queueSec: wait.seconds,
        riseM: Math.round(rise), progressM: Math.round(progress),
        durationSec: Math.round(duration), quality
      });
    }
    _boarding(i, j, route) {
      const hist = this._meta, id = route.key, lower = this._back(i, 105);
      let start = j, closest = Infinity, candidate = -1, last = hist[i].lifts.get(id).s;
      // Find the last credible crossing of the surveyed loading point.
      for (let k = i - 1; k >= lower; k--) {
        const h = hist[k], q = h.lifts.get(id);
        if (!q || h.type === 'lift' || h.type === 'wait' || q.s > last + 19) break;
        last = Math.min(last, q.s);
        const d = dist(h, route.base);
        if (d < 40 && q.s <= 30 && d < closest - (candidate === -1 ? 0 : 1.75)) {
          closest = d; candidate = k;
        }
        if (d < 2.5) break;
        if (k < start && q.s > 15) start = k;
      }
      if (candidate < 0) return { index: start, atBase: false };
      if (hist[candidate].speed == null) {
        // Sparse recordings can wander over the base symbol several times
        // before boarding. Estimate the start of a sustained ascent using
        // along-cable progress, independent of nearby points in the queue.
        let onset = candidate;
        for (let k = i - 1; k >= lower; k--) {
          const h = hist[k], pos = h.lifts.get(id);
          if (!pos || h.type === 'wait' || h.type === 'lift') break;
          if (pos.s > 20) continue;
          let later = k + 1;
          while (later < i && hist[later].t - h.t < 10000) later++;
          const future = hist[later].lifts.get(id);
          if (!future) break;
          if (future.s - pos.s < 1.35 * (hist[later].t - h.t) / 1000) {
            if (dist(hist[k + 1], route.base) < 25) onset = k + 1;
            break;
          }
        }
        if (hist[onset].t - hist[candidate].t >= 10000) candidate = onset;
      }
      // If the chair starts a few metres from its map symbol, correct an
      // early crossing using the last nearly stationary fix at the terminal.
      for (let k = candidate + 1; k < i; k++) {
        const h = hist[k], q = h.lifts.get(id);
        if (!q || q.s > 23 || dist(h, route.base) > 29) break;
        if ((h.speed != null && h.speed < .85) || (h.motion < .65 && h.dt > 0 && h.horiz < 2)) candidate = k;
      }
      for (let k = candidate; hist[candidate].speed > 1.2 && k > lower &&
          hist[candidate].t - hist[k].t < 12000; --k) {
        const h = hist[k - 1];
        if (h.type === 'wait' || h.type === 'lift' || dist(h, route.base) > 24) break;
        if (h.speed != null && h.speed <= 1.2) { candidate = k - 1; break; }
      }
      return { index: candidate, atBase: true };
    }
    // Standing at the loader is waiting in line, including for a lift that has
    // not opened yet. A long stop farther away, such as lunch, is not, so the
    // line starts after it. Report a line that opened with a long stop so the
    // time before a lift opened never becomes the wait other skiers see.
    _lineStart(j, k, route) {
      const hist = this._meta;
      let from = j, anchor = j, stood = false;
      for (let n = j + 1; n <= k; n++) {
        const a = hist[anchor], radius = Math.max(12, 2 * a.acc);
        const left = dist(hist[n], a) > radius;
        if (!left && n < k) continue;
        const stop = hist[n].t - a.t, far = dist(a, route.base) > AT_LOADER;
        if (far && stop >= STILL_STOP && stop < LONG_STOP && this._stoodStill(anchor, n, route)) { from = n; stood = false; }
        else if (stop >= LONG_STOP) {
          if (far || (dist(a, route.base) > standReach(a.t) && this._stoodStill(anchor, n, route))) { from = n; stood = false; }
          else {
            // Reached it straight away, or at walking pace rather than in a line.
            const before = (a.t - hist[from].t) / 1000;
            if (before <= 60 || dist(a, hist[from]) / before >= .6) stood = true;
          }
        }
        anchor = n;
      }
      return { from, stood };
    }
    // Walking up slowly is not waiting. Lines creep and stop, so moving on
    // steadily for WALK_IN metres from beyond the loader area is still the
    // approach. Returns where the last such walk ended, or j without one.
    _walkEnd(j, k, route) {
      const hist = this._meta;
      const later = (n, m = n) => { while (m < k && hist[m].t - hist[n].t < 20000) m++; return m; };
      const pace = (a, b) => b > a ? 1000 * dist(hist[a], hist[b]) / (hist[b].t - hist[a].t) : 0;
      let from = j, start = -1, ahead = j;
      for (let n = j; n < k; n++) {
        ahead = later(n, ahead);
        const now = pace(n, ahead);
        // GPS noise makes a steady walk look slower for a moment.
        if (ahead < k && now >= (start < 0 ? WALK_PACE : .7 * WALK_PACE)) { if (start < 0) start = n; continue; }
        if (start < 0) continue;
        // The last window is part walk and part line. Split it by their paces.
        const walk = Math.max(WALK_PACE, pace(start, n)), line = Math.min(now, pace(ahead, later(ahead)));
        const until = hist[n].t + (hist[ahead].t - hist[n].t) * Math.min(1, (now - line) / (walk - line || 1));
        let stop = n;
        while (stop < ahead && hist[stop + 1].t <= until) stop++;
        if (ahead === k && now >= WALK_PACE) stop = k;
        const began = dist(hist[start], route.base);
        if (began > AT_LOADER && began - dist(hist[stop], route.base) >= WALK_IN) from = stop;
        start = -1;
      }
      return from;
    }
    _stoodStill(a, b, route) {
      const hist = this._meta, last = this._back(b, 20);
      const away = (from, to) => {
        let x = 0, y = 0;
        for (let k = from; k < to; k++) { x += hist[k].x; y += hist[k].y; }
        return dist({ x: x / (to - from), y: y / (to - from) }, route.base);
      };
      let early = a + 1;
      while (early < last && hist[early].t - hist[a].t < 20000) early++;
      return away(a, early) - away(last, Math.max(last + 1, b)) < Math.max(4, .5 * hist[a].acc);
    }
    // Use the same start rule while the rider is still waiting and when the
    // exact chair is known. No provisional observation counts as a boarding.
    _lineWindow(k, route) {
      const hist = this._meta, end = hist[k].t;
      if (k <= this._first) return;
      let j = k, totalAcc = 0, count = 0, clipped = false, lastFast = null;
      while (j > this._first) {
        const h = hist[j], p = hist[j - 1];
        if (h.type === 'lift' || h.type === 'wait') break;
        if (h.dt > 16 || end - p.t > 90 * 60000 || dist(p, route.base) > 155) { clipped = true; break; }
        const instantaneous = dist(h, p) / h.dt;
        const shuffling = h.speed != null
          ? h.speed <= 2.25 && instantaneous < Math.max(12, 4 * (h.acc + p.acc) / h.dt)
          : (instantaneous <= 2.25 || h.fit < Math.max(2.3, h.acc * .29)
            || trend(hist, this._back(j, 22), j) < 1.85);
        if (!shuffling) {
          // Tolerate a brief passing surge within a line, not a sustained
          // approach to the queue or a nearby lodge stop.
          if (h.dt > 4 || instantaneous > 5 || (h.speed != null && h.speed > 4.5)) break;
          if (lastFast === null) lastFast = j;
          if (hist[lastFast].t - p.t > 4000) { j = lastFast; break; }
        } else lastFast = null;
        totalAcc += h.acc; count++; j--;
      }
      // A quick glide at the very start is the approach, not an in-line
      // surge. Only bridge short bursts with slower fixes on both sides.
      if (lastFast !== null) j = lastFast;
      const walked = this._walkEnd(j, k, route);
      if (walked > j) { j = walked; clipped = false; }
      const opening = this._lineStart(j, k, route);
      if (opening.from > j) { j = opening.from; clipped = false; }
      const seconds = Math.max(0, Math.round((end - hist[j].t) / 1000));
      const partial = clipped || j === this._first || (j > this._first && hist[j].type === 'lift');
      const meanAcc = count ? totalAcc / count : hist[k].acc;
      return { j, end, seconds, partial, meanAcc, stood: opening.stood };
    }
    _queueCandidate() {
      const hist = this._meta, i = hist.length - 1, h = hist[i];
      if (!h || this._cut || this._ride || i - this._first < 4 || h.acc > 20 ||
          h.dt > 16 || h.speed > 2.25 || h.type === 'lift' || h.type === 'wait') return null;
      const recent = this._back(i, 8);
      if (h.t - hist[this._first].t < 20000 || trend(hist, recent, i) > 2.25) return null;
      // Average over several fixes to avoid flipping between nearby loaders.
      const mean = (a,b) => {
        let x = 0, y = 0;
        for (let j = a; j <= b; j++) { x += hist[j].x; y += hist[j].y; }
        return { x: x / (b - a + 1), y: y / (b - a + 1) };
      };
      const here = mean(recent, i);
      let best = Infinity, second = Infinity, route;
      for (const r of this.index.stations) {
        const d = dist(here, r.base);
        if (d < best) { second = best; best = d; route = r; }
        else if (d < second) second = d;
      }
      if (!route || best > 85 || second - best < Math.max(10, 1.5 * h.acc)) return null;
      const { j, end, seconds, partial, meanAcc, stood } = this._lineWindow(i, route);
      if (seconds < 30 || meanAcc > 17 || i - j < 4) return null;
      let early = j;
      while (early < recent && hist[early + 1].t - hist[j].t <= 8000) early++;
      const before = mean(j, early), approach = dist(before, route.base) - best;
      if (dist(h, route.base) > best + Math.max(8, 2 * h.acc)) return null;
      // Walking up to the station, or standing at it for a minute, is a line.
      // Only the first is shared. Standing alone could be a nearby lodge.
      const approached = approach >= Math.max(4, meanAcc) &&
        !(h.z != null && hist[early].z != null && Math.abs(h.z - hist[early].z) > 14);
      if (!approached && (best > standReach(h.t) || seconds < 60 ||
          trend(hist, this._back(i, 30), i) > .6)) return null;
      const quality = Math.round((.97 - meanAcc / 110 - best / 600) * 100) / 100;
      // A stop requires actual progress before a full, well-sampled minute
      // of near-zero movement. A missing GPS interval is never a pause.
      let stalled = false;
      if (!partial && seconds >= 90) {
        const k = this._back(i, 60), span = (end - hist[k].t) / 1000;
        const startOfPause = mean(this._back(k, 8), k);
        const fixes = hist.slice(k + 1, i + 1);
        const moving = fixes.reduce((s, p) => s + (p.speed >= .1 ? p.dt : 0), 0);
        stalled = span >= 60 && fixes.length >= 6 &&
          dist(before, route.base) - dist(startOfPause, route.base) >= Math.max(4, meanAcc) &&
          fixes.every(p => p.dt <= 12 && p.acc <= 15) && moving <= .15 * span &&
          fixes.slice(-2).every(p => p.speed == null || p.speed < .1) &&
          trend(hist, k, i) * span < Math.min(4, Math.max(2, meanAcc * .6)) &&
          dist(startOfPause, here) < Math.max(4, meanAcc);
      }
      // Direction matters. GPS jitter, gaps and sideways movement do not
      // count as advancing toward the loader. The server pairs this with a stop.
      let advancing=false;
      if(!partial && !stalled && seconds>=90){
        const k=this._back(i,24), earlier=mean(this._back(k,8),k);
        const steps=hist.slice(k+1,i+1);
        advancing=steps.length>=4 && end-hist[k].t>=20000 &&
          steps.every(p=>p.dt<=12 && p.acc<=15) &&
          dist(earlier,route.base)-best>=Math.max(4,meanAcc) &&
          dist(h,route.base)<dist(earlier,route.base)-3;
      }
      return { liftId: route.id, name: route.name, start: hist[j].t, end, seconds, quality, partial, stalled, advancing,
        personal: stood || !approached };
    }
    _line(k, route, pathError) {
      const hist = this._meta, window = this._lineWindow(k, route);
      if (!window) return;
      const { j, end, seconds, partial, meanAcc, stood } = window;
      const quality = Math.round(clamp(.99 - meanAcc / 110 - pathError / 115
        - (partial ? .43 : 0) - (hist[k].dt > 16 ? .26 : 0), .06, .98) * 100) / 100;
      if (partial && seconds === 0) return;
      const observation = { liftId: route.id, name: route.name, start: hist[j].t, end,
        seconds, quality, partial, personal: stood, accepted: !partial && quality >= .65, verified: false, ...clock(end) };
      this.waits.push(observation);
      this._dirty = Math.min(this._dirty, j + 1);
      for (let z = j + 1; z <= k; z++) {
        hist[z].type = 'wait'; hist[z].liftId = route.id;
      }
      return observation;
    }
    _piece(startIndex, endIndex) {
      const hist = this._meta, first = hist[startIndex], end = hist[endIndex], type = this._kind(endIndex);
      const seg = { type, start: first.t, end: end.t, startIndex, endIndex,
        durationSec: (end.t - first.t) / 1000, distanceM: 0, verticalM: 0,
        avgMph: 0, maxMph: 0, liftId: this._liftAt(endIndex), trailIds: [], name: '' };
      let high = first.z, low = first.z, climb = first.z;
      const events = new Map();
      for (let i = startIndex + 1; i <= endIndex; i++) {
        const h = hist[i], prev = hist[i - 1];
        if (type === 'lift') seg.distanceM += dist(h, prev);
        if (type === 'ski') {
          seg.distanceM += h.horiz;
          seg.maxMph = Math.max(seg.maxMph, h.mph);
          if (h.z != null) {
            if (high == null) high = low = h.z;
            if (h.z > high || h.z > low + 11) {
              if (high - low > 5) seg.verticalM += high - low;
              high = low = h.z;
            }
            low = Math.min(h.z, low);
          }
        }
      }
      if (type === 'lift' && climb != null && end.z != null) seg.verticalM = Math.max(0, end.z - climb);
      if (type === 'ski') {
        if (high != null && low != null && high - low >= 3) seg.verticalM += high - low;
        if ((seg.distanceM >= 25 && seg.durationSec >= 4) || seg.distanceM >= 55) {
          for (let i = startIndex + 1; i <= endIndex; i++) {
            const a = hist[i - 1], b = hist[i];
            const sampleCount = Math.max(1, Math.ceil(dist(a,b) / 38));
            for (let n = i === startIndex + 1 ? 0 : 1; n <= sampleCount; n++) {
              const r = n / sampleCount, t = a.t + (b.t - a.t) * r;
              const key = cellXY(a.x + (b.x - a.x) * r, a.y + (b.y - a.y) * r);
              const at = Math.floor(t / 3600000), id = key + '/' + at;
              if (this.index.area.has(key) && !events.has(id))
                events.set(id, { cellId: key, ...clock(t) });
            }
          }
        } else if (endIndex < this.points.length - 1) {
          seg.type = 'rest';
          seg.distanceM = seg.verticalM = seg.maxMph = 0;
        }
      }
      seg.avgMph = seg.durationSec ? seg.distanceM / seg.durationSec * MPH : 0;
      seg.name = this.index.names.get(seg.liftId) ||
        (seg.type === 'ski' ? 'Unnamed run' : seg.type === 'wait' ? 'Lift line' :
          seg.type === 'lift' ? 'Lift ride' : 'Break');
      return { seg, events };
    }
    // On the level next to a loader, going by the mapped height of the nearest
    // run there. The phone's own altitude drifts too much to tell.
    _levelGround(m) {
      if (m.level === undefined) {
        let near = null;
        for (const q of m.trails.values()) if (q.z != null && (!near || q.cross < near.cross)) near = q;
        m.level = !!near && this.index.stations.some(r => r.base.z != null && near.z - r.base.z < BASE_RISE && dist(m, r.base) < BASE_AREA);
      }
      return m.level;
    }
    // Decide which mapped runs one descent followed. The run explaining most
    // of the distance is credited first. Any other run needs a real stretch of
    // its own, where the first one was not just as good an explanation, so a
    // shared section or a neighbour a few metres away never adds a pass.
    _creditTrails(parts) {
      const hist = this._meta, level = this.index.level, steps = [], stretch = new Map(), lengths = this.index.lengths;
      for (const part of parts) for (let i = part.seg.startIndex + 1; i <= part.seg.endIndex; i++) {
        const h = hist[i], before = hist[i - 1].trails, at = new Map();
        if (!h.trails || !before) continue;
        const flat = h.mph < SKATE * MPH && this._levelGround(h);
        for (const [id, q] of h.trails) {
          if (flat && !level.has(id)) continue;
          const p = before.get(id);
          // Only count progress along the run, not a crossing of it.
          const metres = p ? Math.min(h.horiz, Math.abs(q.s - p.s)) : 0;
          if (metres > 0) at.set(id, { metres, cross: q.cross, wide: q.wide, likely: q.likely, weight: metres * (1 - q.cross / 150) });
        }
        if (at.size) steps.push({ i, part, at });
      }
      const result = new Map(parts.map(part => [part, new Map()])), rejected = new Set();
      let open = steps;
      while (open.length) {
        const total = new Map();
        for (const { at } of open) for (const [id, v] of at) {
          if (!v.likely || rejected.has(id)) continue;
          const t = total.get(id) || { weight: 0, near: 0, metres: 0, n: 0 };
          t.weight += v.weight; t.metres += v.metres; t.n++;
          if (!v.wide) t.near += v.metres;
          total.set(id, t);
        }
        let id = null, best = null;
        for (const [key, t] of total) if (!best || t.weight > best.weight) { id = key; best = t; }
        if (id === null) break;
        const length = lengths.get(id), first = !stretch.size;
        const need = first ? Math.min(60, .4 * length) : Math.min(.5 * length, clamp(.2 * length, 60, 150));
        const wide = Math.max(100, Math.min(300, .3 * length));
        if (best.n < 2 || (best.near < Math.max(26, need) && best.metres < wide)) { rejected.add(id); continue; }
        stretch.set(id, true);
        open = open.filter(step => {
          const v = step.at.get(id);
          if (!v) return true;
          // Leave it for another run only if that one is clearly closer.
          let closest = v.cross;
          for (const q of step.at.values()) closest = Math.min(closest, q.cross);
          if (!v.likely && v.cross > closest + 25) return true;
          const mine = result.get(step.part), match = mine.get(id) || { meters: 0, spans: [] };
          const last = match.spans.at(-1);
          if (last && last[1] === step.i - 1) last[1] = step.i; else match.spans.push([step.i - 1, step.i]);
          match.meters += v.metres;
          mine.set(id, match);
          return false;
        });
        rejected.add(id);
      }
      // Keep the itinerary in the order it was skied.
      for (const [part, trails] of result)
        result.set(part, new Map([...trails].sort((a, b) => a[1].spans[0][0] - b[1].spans[0][0])));
      return result;
    }
    // Finished descents never change, so each is only decided once.
    _descents() {
      const laps = [];
      let lap = null, lastSki = null;
      for (const part of this._pieces) {
        const s = part.seg;
        if (s.type === 'lift') lap = null;
        if (s.type !== 'ski' || !part.events.size) continue;
        // A break can split a run in the log without a second trip
        // through the same terrain. A lift or an uphill reset starts a lap.
        const from = this._meta[s.startIndex];
        const reset = lastSki && s.start - lastSki.t >= 45000 &&
          (from.z != null && lastSki.z != null ? from.z - lastSki.z >= 30 : dist(from, lastSki) > 300);
        if (!lap || reset) laps.push(lap = { start: s.start, parts: [] });
        lap.parts.push(part);
        lastSki = this._meta[s.endIndex];
      }
      const cache = new Map();
      for (const l of laps) {
        const old = this._credited.get(l.start);
        const same = old && old.parts.length === l.parts.length && old.parts.every((p, k) => p === l.parts[k]);
        l.trails = same ? old.trails : this._creditTrails(l.parts);
        cache.set(l.start, l);
      }
      this._credited = cache;
      return laps;
    }
    // Only rebuild the live tail. A confirmed boarding retroactively changes
    // a short portion of that tail from idle fixes to a measured queue.
    _refresh() {
      const hist = this._meta, parts = this._pieces, n = this.points.length;
      let i = Math.max(1, this._dirty);
      if (i >= n) return;
      // Take back every piece touching the change, so that equals can rejoin.
      const change = i - 1;
      while (parts.length && parts[parts.length - 1].seg.endIndex >= change)
        i = Math.min(i, parts.pop().seg.startIndex + 1);
      for (; i < n;) {
        if (!hist[i].dt) { i++; continue; }
        let j = i;
        while (j + 1 < n && hist[j + 1].dt && this._kind(j + 1) === this._kind(i) &&
          this._liftAt(j + 1) === this._liftAt(i)) j++;
        parts.push(this._piece(i - 1, j));
        i = j + 1;
      }
      this._dirty = n;
    }
    // The signal was lost and came back well above, so a ride went unrecorded.
    // With a steady signal the ride itself would be here. A hike is not one.
    _missedRide(before, after) {
      const hist = this._meta, a = hist[before.endIndex], b = hist[after.startIndex];
      let lost = false;
      for (let k = before.endIndex + 1; k <= after.startIndex && !lost; k++) lost = !hist[k].dt || hist[k].dt > 45;
      return lost && (a.z != null && b.z != null ? b.z - a.z >= 60 : dist(a, b) > 300);
    }
    // A descent starts at the top of the lift just ridden. Anything else that
    // hardly loses height is a way across, such as Funitel to Wa She Shu.
    _traverse({ ride, parts }, ridden) {
      const hist = this._meta, a = hist[parts[0][0].startIndex], b = hist[parts[parts.length - 1][0].endIndex];
      if (ride) {
        const lift = this.index.stations.find(r => r.id === ride.liftId), end = hist[ride.endIndex];
        // Beside a short carpet, only coming back down past its start is a lap.
        const back = !lift?.carpet || parts.some(([s]) => {
          for (let k = s.startIndex; k <= s.endIndex; k++) if (dist(hist[k], lift.base) < 30) return true;
          return false;
        });
        if (!lift || (back && dist(end, lift.base) > dist(end, lift.top))) return false;
      }
      const total = key => parts.reduce((sum, [s]) => sum + s[key], 0), metres = total('distanceM');
      const loader = this.index.stations.some(r => dist(a, r.base) < BASE_AREA || dist(b, r.base) < BASE_AREA);
      if (a.z == null || b.z == null) return metres < 600 && (ridden > 0 || loader);
      // Before the first ride of the day, a short hill could still be a run.
      return total('verticalM') < LAP_DROP && (ridden > 0 || (loader && a.z - b.z < .04 * metres));
    }
    // Preserve the itinerary, but use the longest matched trail for the single
    // map label, including across stops.
    _joinRun(parts) {
      const first = parts[0][0], end = parts[parts.length - 1][0], meters = new Map();
      const run = { ...first, endIndex: end.endIndex, end: end.end, distanceM: 0, verticalM: 0, durationSec: 0, maxMph: 0, trailIds: [] };
      for (const [s, trails] of parts) {
        run.distanceM += s.distanceM;
        run.verticalM += s.verticalM;
        run.durationSec += s.durationSec;
        run.maxMph = Math.max(run.maxMph, s.maxMph);
        for (const id of s.trailIds) {
          const match = trails.get(id), total = meters.get(id) || { meters: 0, spans: [] };
          total.meters += match.meters;
          total.spans.push(...match.spans);
          meters.set(id, total);
          if (!run.primaryTrailId || total.meters > meters.get(run.primaryTrailId).meters) {
            run.primaryTrailId = id;
            run.primarySpans = total.spans;
          }
        }
      }
      run.trailIds = [...meters.keys()];
      run.avgMph = run.durationSec ? run.distanceM / run.durationSec * MPH : 0;
      run.name = run.trailIds.map(id => this.index.names.get(id)).join(' / ') || 'Unnamed run';
      return run;
    }
    summary() {
      if (this._snapshot) return this._snapshot;
      this._refresh();
      const pts = this.points;
      const out = { points: pts, segments: [], runs: [], waits: this.waits.slice(), hits: [],
        queue: this._queueCandidate(), ascents: this.ascents.slice(),
        state: 'rest', distanceM: 0, verticalM: 0, avgMph: 0, maxMph: 0, skiSec: 0,
        liftSec: 0, waitSec: 0, restSec: 0, elapsedSec: 0, rejected: this.rejected,
        start: pts.length ? pts[0].t : null, end: pts.length ? pts[pts.length - 1].t : null };
      const credit = new Map(), hist = this._meta, laps = this._descents();
      for (const lap of laps) for (const part of lap.parts) credit.set(part, lap.trails.get(part));
      // Skiing between two lifts, split wherever it was interrupted.
      const legs = [];
      let current = null, lastIndex = -1, ridden = 0, ride = null;
      for (const part of this._pieces) {
        const trails = credit.get(part), s = trails?.size ? { ...part.seg, trailIds: [...trails.keys()] } : part.seg;
        if (trails?.size) s.name = s.trailIds.map(id => this.index.names.get(id)).join(' / ');
        out.segments.push(s);
        out[s.type + 'Sec'] += s.durationSec;
        out.elapsedSec += s.durationSec;
        if (s.startIndex !== lastIndex) current = null;
        lastIndex = s.endIndex;
        if (s.type === 'ski') {
          out.distanceM += s.distanceM;
          out.verticalM += s.verticalM;
          out.maxMph = Math.max(out.maxMph, s.maxMph);
          if (!current || s.start - current.end >= 180000) legs.push(current = { ridden, ride, parts: [], distanceM: 0, durationSec: 0 });
          current.parts.push([s, trails]);
          current.end = s.end;
          current.distanceM += s.distanceM;
          current.durationSec += s.durationSec;
        } else if (s.type !== 'rest' || s.durationSec >= 180) {
          current = null;
          if (s.type === 'lift') { ridden++; ride = s; }
        }
      }
      // One run per lift ride: a stop, lunch or a lift line does not end it.
      // Shuffling around in a line is not skiing, so tiny legs are left out.
      const runs = [];
      for (const leg of legs) {
        if (!((leg.distanceM >= 25 && leg.durationSec >= 4) || leg.distanceM >= 55)) continue;
        const last = runs[runs.length - 1];
        if (last && last.ridden === leg.ridden && !this._missedRide(last.parts[last.parts.length - 1][0], leg.parts[0][0])) last.parts.push(...leg.parts);
        else runs.push({ ridden: leg.ridden, ride: last?.ridden === leg.ridden ? null : leg.ride, parts: leg.parts.slice() });
      }
      // Skating from one lift to the next, or from the car, is no run or pass.
      const skated = new Set(), skied = runs.filter(r => {
        if (!this._traverse(r, ridden)) return true;
        for (const [s] of r.parts) skated.add(s.startIndex);
        return false;
      });
      out.runs = skied.map(r => this._joinRun(r.parts));
      // One pass per named trail or grid cell per downhill lap. Match
      // the first hour of entry, even if a lap crosses a clock boundary.
      const unique = new Map();
      const hit = (lap, h) => {
        const key = lap + '/' + (h.trailId || h.cellId);
        if (!unique.has(key)) unique.set(key, { ...h, lap });
      };
      for (const lap of laps) for (const part of lap.parts) {
        if (skated.has(part.seg.startIndex)) continue;
        for (const event of part.events.values()) hit(lap.start, event);
        for (const [trailId, match] of credit.get(part)) hit(lap.start, { trailId, ...clock(hist[match.spans[0][0]].t) });
      }
      out.avgMph = out.skiSec > 0 ? out.distanceM / out.skiSec * MPH : 0;
      out.hits = [...unique.values()];
      if (lastIndex === pts.length - 1 && lastIndex >= 0) out.state = out.segments[out.segments.length - 1].type;
      this._snapshot = out;
      return out;
    }
    static fromGPX(text) {
      if (typeof text !== 'string' || !text.trim()) throw Error('Choose a GPX track file.');
      if (text.length > 36000000) throw Error('Choose a GPX file smaller than 36 MB.');
      if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw Error('GPX files with document declarations are unsupported.');
      if (!root.DOMParser) throw Error('A browser XML parser is required.');
      const doc = new root.DOMParser().parseFromString(text, 'application/xml');
      if (doc.documentElement.localName !== 'gpx' || doc.getElementsByTagName('parsererror').length)
        throw Error('This file is not a valid GPX track.');
      const points = [];
      const read = (node, key) => node.getElementsByTagNameNS('*', key)[0]?.textContent?.trim();
      const list = doc.getElementsByTagNameNS('*', 'trkpt');
      const nodes = list.length ? list : doc.getElementsByTagNameNS('*', 'rtept');
      if (nodes.length > 160000) throw Error('This track contains too many GPS fixes. Choose one ski day.');
      let group = null, split = false;
      for (const node of nodes) {
        if (node.parentNode !== group) { split = true; group = node.parentNode; }
        const p = normalize({ lng: node.getAttribute('lon'), lat: node.getAttribute('lat'),
          alt: read(node,'ele'), t: Date.parse(read(node,'time') || ''), speed: number(read(node,'speed')),
          accuracy: number(read(node,'accuracy')), break: points.length > 0 && split });
        if (!p || (points.length && p.t <= points[points.length - 1].t)) continue;
        split = false;
        points.push(p);
      }
      if (points.length < 2) throw Error('Use a GPX track with coordinates and timestamps for at least two points.');
      return points;
    }
    static toGPX(points) {
      const body = ['<?xml version="1.0" encoding="UTF-8"?>',
        '<gpx version="1.1" creator="KT Times" xmlns="http://www.topografix.com/GPX/1/1" xmlns:st="urn:squaw-times:v1">',
        '<trk><name>Ski day</name><trkseg>'];
      let prev = null;
      for (const raw of points || []) {
        const p = normalize(raw);
        if (!p) continue;
        if (prev && (p.break || p.t - prev.t > MAX_GAP * 1000)) body.push('</trkseg><trkseg>');
        const ext = (p.accuracy == null ? '' : '<st:accuracy>' + p.accuracy + '</st:accuracy>') +
          (p.speed == null ? '' : '<st:speed>' + p.speed + '</st:speed>');
        body.push('<trkpt lat="' + p.lat + '" lon="' + p.lng + '">' +
          (p.alt == null ? '' : '<ele>' + p.alt + '</ele>') + '<time>' + new Date(p.t).toISOString() + '</time>' +
          (ext ? '<extensions>' + ext + '</extensions>' : '') + '</trkpt>');
        prev = p;
      }
      body.push('</trkseg></trk></gpx>');
      return body.join('\n');
    }
  }
  // Cumulative passes per place and hour, counted once per descent. The page and
  // the iPhone's background upload both use this, so their counts always agree.
  SkiEngine.passes = (q, canonical, local = false) => {
    const seen = new Set(), totals = new Map();
    const named = new Set(q.hits.filter(h => h.trailId).map(h => h.lap));
    const add = (lap, spot, date, hour) => {
      const key = lap + '/' + spot;
      if (seen.has(key)) return;
      seen.add(key);
      const bucket = date + '/' + spot + '/' + hour;
      if (!totals.has(bucket)) totals.set(bucket, { date, hour, passes: 0,
        ...(spot === 'all' ? { whole: true } : spot === 'unnamed' ? { unnamed: true } :
          spot.startsWith('t-') ? { trailId: spot } : { cellId: spot }) });
      totals.get(bucket).passes++;
    };
    for (const hit of q.hits) {
      if (!Number.isFinite(hit.lap)) continue;
      const { date, hour } = clock(hit.lap);
      add(hit.lap, 'all', date, hour);
      if (local && !named.has(hit.lap)) add(hit.lap, 'unnamed', date, hour);
      add(hit.lap, canonical(hit.trailId || hit.cellId), hit.date, hit.hour);
    }
    return [...totals.values()];
  };
  SkiEngine.cell = cell;
  SkiEngine.center = center;
  SkiEngine.clock = clock;
  root.SkiEngine = SkiEngine;
})(typeof window === 'undefined' ? globalThis : window);
