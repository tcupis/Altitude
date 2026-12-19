// Taxi routes over an airfield's network, found backwards from the runway.
const DEG = Math.PI / 180;

// net: { nodes: [[x, y]], edges: [[a, b, runway]] }. Finds the cheapest way from every
// node to `goal`, preferring taxiways to runways and turns that an aircraft can make.
export function routesTo(net, goal) {
  const { nodes } = net,
    near = nodes.map(() => []);
  for (const [a, b, runway] of net.edges) {
    const cost = Math.hypot(nodes[a][0] - nodes[b][0], nodes[a][1] - nodes[b][1]) * (runway ? 3 : 1);
    near[a].push([b, cost]);
    near[b].push([a, cost]);
  }
  const heap = [],
    states = new Map(), // one per direction along each edge
    best = new Map();
  const swap = (i, j) => ([heap[i], heap[j]] = [heap[j], heap[i]]);
  const push = (s) => {
    let i = heap.push(s) - 1;
    for (let p; i && heap[(p = (i - 1) >> 1)].cost > heap[i].cost; i = p) swap(i, p);
  };
  const pop = () => {
    const top = heap[0],
      last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      for (let i = 0, c; (c = 2 * i + 1) < heap.length; i = c) {
        if (heap[c + 1]?.cost < heap[c].cost) c++;
        if (heap[i].cost <= heap[c].cost) break;
        swap(i, c);
      }
    }
    return top;
  };
  const heading = (a, b) => Math.atan2(nodes[b][0] - nodes[a][0], nodes[b][1] - nodes[a][1]) / DEG;
  const reach = (cost, from, to, next) => {
    const key = from * nodes.length + to;
    if (cost >= (states.get(key)?.cost ?? Infinity)) return;
    const s = { key, cost, from, to, next };
    states.set(key, s);
    push(s);
  };
  for (const [b, cost] of near[goal]) reach(cost, b, goal, null);
  while (heap.length) {
    const s = pop();
    if (states.get(s.key) !== s) continue;
    if (!best.has(s.from)) best.set(s.from, s);
    const h = heading(s.from, s.to);
    for (const [b, cost] of near[s.from]) {
      if (b === s.to) continue;
      const turn = Math.abs(((h - heading(b, s.from) + 540) % 360) - 180);
      reach(s.cost + cost + (turn > 115 ? 4000 : turn > 95 ? 700 : turn > 70 ? 40 : turn * 0.2), b, s.from, s);
    }
  }
  return {
    cost: (n) => best.get(n)?.cost ?? Infinity,
    path(n) {
      const p = [nodes[n]];
      for (let s = best.get(n); s; s = s.next) p.push(nodes[s.to]);
      return p;
    },
  };
}

// Round the corners of a polyline to about the given radius.
export function roundCorners(points, radius) {
  const p = [];
  for (const q of points) if (!p.length || Math.hypot(q[0] - p.at(-1)[0], q[1] - p.at(-1)[1]) > 0.5) p.push(q);
  if (p.length < 3) return p;
  const out = [p[0]];
  for (let i = 1; i < p.length - 1; i++) {
    const [a, b, c] = [p[i - 1], p[i], p[i + 1]],
      l1 = Math.hypot(b[0] - a[0], b[1] - a[1]),
      l2 = Math.hypot(c[0] - b[0], c[1] - b[1]),
      dot = ((b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1])) / (l1 * l2),
      turn = Math.acos(Math.max(-1, Math.min(1, dot))),
      cut = Math.min(radius * Math.tan(Math.min(turn, 2.4) / 2), l1 / 2, l2 / 2);
    if (turn < 0.05 || cut < 0.5) {
      out.push(b);
      continue;
    }
    const s = [0, 1].map((k) => b[k] + ((a[k] - b[k]) / l1) * cut),
      e = [0, 1].map((k) => b[k] + ((c[k] - b[k]) / l2) * cut),
      n = Math.max(2, Math.ceil(turn / 0.25));
    for (let j = 0; j <= n; j++) {
      const t = j / n;
      out.push([0, 1].map((k) => (1 - t) ** 2 * s[k] + 2 * t * (1 - t) * b[k] + t * t * e[k]));
    }
  }
  out.push(p.at(-1));
  return out;
}
