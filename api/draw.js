// 猜猜畫畫嘅後備連線：玩家上唔到 MQTT、或者條線啱啱死咗未駁返嗰陣用。唔使任何設定。
// Vercel 可能同時開幾部伺服器，各有各嘅記憶體，所以每部有自己嘅編號（ID）：
// 玩家分開記住「喺邊部睇到第幾條」，自己嘅訊息就送到每部都有為止；重覆嘅兩邊都會跳過。
const ID = Math.random().toString(36).slice(2, 10), rooms = new Map();
const LIFE = 14000, KEEP = 1800000, MAX = 400, BIG = 60000, ALL = 3e6;      // 訊息留 14 秒；房間資料留半個鐘；一間房最多用 3 MB

function getRoom(code, now) {
  let r = rooms.get(code);
  if (!r) rooms.set(code, r = { n: 0, b: 0, list: [], ids: new Set(), last: null });
  r.at = now;
  if (rooms.size > 300) for (const [k, v] of rooms) if (now - v.at > 60000 && (rooms.size > 600 || now - v.at > KEEP)) rooms.delete(k);
  return r;
}

module.exports = function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  let b = req.body; if (typeof b === 'string') { try { b = JSON.parse(b); } catch (_) { b = null; } }
  const code = String((req.query && req.query.c) || ''), now = Date.now();
  if (req.method !== 'POST' || !/^[a-z]?\d{4}$/.test(code) || !b || typeof b !== 'object') return res.status(400).json({ ok: false });

  const me = String(b.f || ''), room = getRoom(code, now), { list, ids } = room;
  for (const m of Array.isArray(b.m) ? b.m.slice(0, 300) : []) {
    if (!m || typeof m !== 'object' || typeof m.i !== 'string' || m.f !== me || ids.has(m.i)) continue;
    const b = JSON.stringify(m).length; if (b > BIG) continue;
    ids.add(m.i); room.b += b; list.push({ n: ++room.n, t: now, b, m });
    const o = room.last && room.last.m.r;
    if (m.k === 'R' && m.r) { if (!o || m.r.ep > o.ep || (m.r.ep === o.ep && m.r.v >= o.v) || now - room.last.t > 60000) room.last = { t: now, m }; }
    else if (m.k === 'bye' && !m.soft && o && o.host === me) room.last = null;      // 房主收咗檔
  }
  while (list.length && (list.length > MAX || room.b > ALL || now - list[0].t > LIFE)) { const x = list.shift(); room.b -= x.b; ids.delete(x.m.i); }

  const c = b.c && Number(b.c[ID]), seen = c >= 0 && c <= room.n;                   // 第一次嚟呢部：俾晒最近嘅訊息，同埋房間最新資料。每個訊息前面係「幾耐之前收到」
  return res.status(200).json({ ok: true, me: ID, n: room.n, m: list.filter(x => x.m.f !== me && !(seen && x.n <= c)).map(x => [now - x.t, x.m]), r: !seen && room.last ? [now - room.last.t, room.last.m] : undefined });
};
