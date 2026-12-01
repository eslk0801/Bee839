// Bee839 房間同步 API（Vercel Serverless Function）
// 預設：記憶體暫存（免設定，但 Vercel 開多個實例／冷啟動就會唔同步）
// 建議：喺 Vercel 加 Upstash Redis（環境變數 UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN，
//       或者 Vercel KV 嘅 KV_REST_API_URL + KV_REST_API_TOKEN），所有實例就會共用同一份訊息。
const channels = globalThis.__BEE839_CHANNELS__ || (globalThis.__BEE839_CHANNELS__ = new Map());
const R_URL = (process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || '').replace(/\/$/, '');
const R_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || '';
const useRedis = !!(R_URL && R_TOKEN);
const MAX_MSGS = 150, TTL = 7200;
// 原子操作：遞增序號 + 寫入訊息 + 只留最新 150 條 + 兩小時過期（避免同時出牌／落注時序號亂序）
const PUSH_LUA = "local s=redis.call('INCR',KEYS[1]) redis.call('RPUSH',KEYS[2],s..'|'..ARGV[1]..'|'..ARGV[2]) redis.call('LTRIM',KEYS[2],-" + MAX_MSGS + ",-1) redis.call('EXPIRE',KEYS[1]," + TTL + ") redis.call('EXPIRE',KEYS[2]," + TTL + ") return s";

const cleanKey = name => String(name || 'default').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || 'default';

async function redis(cmds) {
  const r = await fetch(R_URL + '/pipeline', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + R_TOKEN, 'Content-Type': 'application/json' },
    body: JSON.stringify(cmds)
  });
  if (!r.ok) throw new Error('redis http ' + r.status);
  const out = await r.json();
  out.forEach(o => { if (o && o.error) throw new Error(o.error); });
  return out.map(o => o.result);
}

function getChannel(key) {
  let ch = channels.get(key);
  if (!ch) { ch = { seq: 0, msgs: [], updatedAt: Date.now() }; channels.set(key, ch); }
  ch.updatedAt = Date.now();
  if (channels.size > 200) {
    const cutoff = Date.now() - TTL * 1000;
    for (const [k, v] of channels.entries()) if (v.updatedAt < cutoff) channels.delete(k);
  }
  return ch;
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();

  const key = cleanKey(req.query && req.query.channel);
  const seqKey = 'b839:' + key + ':seq', msgKey = 'b839:' + key + ':msgs';

  if (req.method === 'POST') {
    let body = req.body;
    if (typeof body === 'string') { try { body = JSON.parse(body); } catch (_) {} }
    if (!body || typeof body !== 'object') return res.status(400).json({ ok: false, error: 'Invalid JSON payload' });
    if (useRedis) {
      try {
        const [seq] = await redis([['EVAL', PUSH_LUA, 2, seqKey, msgKey, Date.now(), JSON.stringify(body)]]);
        return res.status(200).json({ ok: true, seq: Number(seq) });
      } catch (_) { /* Redis 出事就退回記憶體，遊戲照玩 */ }
    }
    const ch = getChannel(key);
    ch.seq += 1;
    ch.msgs.push({ seq: ch.seq, ts: Date.now(), data: body });
    if (ch.msgs.length > MAX_MSGS) ch.msgs.splice(0, ch.msgs.length - MAX_MSGS);
    return res.status(200).json({ ok: true, seq: ch.seq });
  }

  // GET：攞 ?since=<seq> 之後嘅訊息。since 大過伺服器序號 = 伺服器重啟過，回傳目前序號等客戶端重新對齊
  const since = Number((req.query && req.query.since) || 0) || 0;
  if (useRedis) {
    try {
      const [list, cur] = await redis([['LRANGE', msgKey, -MAX_MSGS, -1], ['GET', seqKey]]);
      const seq = Number(cur) || 0;
      if (since > seq) return res.status(200).json({ ok: true, seq, messages: [] });
      let msgs = (list || []).map(s => {
        const i = s.indexOf('|'), j = s.indexOf('|', i + 1);
        try { return { seq: Number(s.slice(0, i)), ts: Number(s.slice(i + 1, j)), data: JSON.parse(s.slice(j + 1)) }; } catch (_) { return null; }
      }).filter(Boolean);
      msgs = since > 0 ? msgs.filter(m => m.seq > since) : msgs.slice(-40);
      return res.status(200).json({ ok: true, seq, messages: msgs });
    } catch (_) { /* 退回記憶體 */ }
  }
  const ch = getChannel(key);
  if (since > ch.seq) return res.status(200).json({ ok: true, seq: ch.seq, messages: [] });
  const fresh = since > 0 ? ch.msgs.filter(m => m.seq > since) : ch.msgs.slice(-40);
  return res.status(200).json({ ok: true, seq: ch.seq, messages: fresh });
};
