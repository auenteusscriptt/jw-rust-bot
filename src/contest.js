import { check } from './db.js'
import { day, min, required } from './domain.js'
export const eligible = (e, m) =>
  !!m &&
  !m.user.bot &&
  !e.c.banned.some((r) => m.roles.cache.has(r)) &&
  (!e.c.roles.length || e.c.roles.some((r) => m.roles.cache.has(r)))
export function participant(db, e, user, now = Date.now()) {
  db.run('INSERT OR IGNORE INTO contestants(event,user,joined) VALUES(?,?,?)', e.id, user, now)
  return db.get('SELECT * FROM contestants WHERE event=? AND user=?', e.id, user)
}
export function snapshot(db, e, counts) {
  db.run('DELETE FROM snapshots WHERE event=?', e.id)
  for (const [code, n] of counts) db.run('INSERT INTO snapshots VALUES(?,?,?)', e.id, code, n)
}
export function identify(before, after, size) {
  if (!after || size !== 1 || !before.size) return null
  let used = null
  for (const [code, n] of before) {
    if (!after.has(code)) return null
    const diff = after.get(code) - n
    if (diff === 0) continue
    if (diff !== 1 || used || code === ':vanity') return null
    used = code
  }
  for (const [code, n] of after) if (!before.has(code) && n) return null
  return used
}
export function join(db, e, m, now = Date.now()) {
  const t = m.joinedTimestamp || now,
    id = m.id
  if (e.state !== 'active' || t < e.start || t >= e.end || now >= e.end) {
    if (now < e.end) db.run('INSERT OR IGNORE INTO audience VALUES(?,?)', e.id, id)
    return
  }
  const repeated = db.get('SELECT 1 FROM records WHERE event=? AND user=?', e.id, id)
  const old = db.get('SELECT 1 FROM audience WHERE event=? AND user=?', e.id, id)
  const reason = m.user.bot
    ? 'Bot hesap'
    : repeated
      ? 'Tekrar giriş'
      : old
        ? 'Önceden üye'
        : t - m.user.createdTimestamp < e.c.age * day
          ? 'Hesap yaşı'
          : null
  db.run(
    `INSERT OR IGNORE INTO records(event,user,joined,due,status,reason) VALUES(?,?,?,?,'queued',?)`,
    e.id,
    id,
    t,
    t + e.c.stay * min,
    reason,
  )
  db.touch(e.id)
}
export function attribute(db, e, batch, after, code, owner, allowed) {
  db.tx(() => {
    snapshot(db, e, after || [])
    for (const r of batch) {
      const blocked = db.get(
        'SELECT 1 FROM contestants WHERE event=? AND user IN (?,?) AND (blocked OR disqualified)',
        e.id,
        r.user,
        owner || '',
      )
      const burst =
        e.c.burst &&
        db.get(
          'SELECT count(*) n FROM records WHERE event=? AND joined BETWEEN ? AND ?',
          e.id,
          r.joined - min,
          r.joined + min,
        ).n >= e.c.burst
      const reason =
        r.reason ||
        (blocked
          ? 'Kara liste veya diskalifiye'
          : owner === r.user
            ? 'Kendi daveti'
            : owner && !allowed
              ? 'Katılım izni yok'
              : null)
      const status = reason
        ? 'invalid'
        : !owner
          ? 'unknown'
          : r.departed && r.departed < r.due
            ? 'left'
            : burst
              ? 'review'
              : 'pending'
      db.run(
        `UPDATE records SET status=?,owner=?,code=?,reason=? WHERE id=? AND event=? AND status='queued'`,
        status,
        owner || null,
        code || null,
        reason || (!owner ? 'Kaynak belirsiz' : burst ? 'Yoğun katılım' : null),
        r.id,
        e.id,
      )
      if (burst)
        db.run(
          `UPDATE records SET status='review',credited=NULL,reason='Yoğun katılım' WHERE event=? AND joined BETWEEN ? AND ? AND status IN ('pending','valid')`,
          e.id,
          r.joined - min,
          r.joined + min,
        )
    }
    db.touch(e.id)
  })
}
export function leave(db, e, user, now = Date.now()) {
  db.tx(() => {
    if (!db.get('SELECT 1 FROM records WHERE event=? AND user=?', e.id, user))
      db.run('INSERT OR IGNORE INTO audience VALUES(?,?)', e.id, user)
    for (const r of db.all(
      'SELECT * FROM records WHERE event=? AND user=? AND departed IS NULL',
      e.id,
      user,
    )) {
      let s = r.status
      if (['pending', 'valid', 'review'].includes(s))
        s = now >= r.due && !e.c.remove ? (s === 'review' ? s : 'valid') : 'left'
      db.run(
        'UPDATE records SET status=?,departed=?,credited=? WHERE id=?',
        s,
        now,
        s === 'valid' ? r.credited || r.due : null,
        r.id,
      )
    }
    db.touch(e.id)
  })
}
export function verify(db, e, r, present, now = Date.now()) {
  const expired = r.due > e.end && !e.c.wait && now >= e.end
  if (!expired && now < r.due) return
  const lost = r.departed ? r.departed < r.due || e.c.remove : !present
  const s = expired ? 'invalid' : lost ? 'left' : 'valid'
  db.run(
    `UPDATE records SET status=?,credited=?,reason=? WHERE event=? AND id=? AND status='pending'`,
    s,
    s === 'valid' ? r.due : null,
    expired ? 'Süre dolmadı' : lost ? 'Üyelik doğrulanamadı' : null,
    e.id,
    r.id,
  )
  db.touch(e.id)
}
export function ranking(db, e, all = false) {
  const rows = db.all(
    `WITH invites AS (
 SELECT owner,count(*) total,sum(status='valid') valid,sum(status='pending') pending,sum(status='invalid') invalid,
 sum(status='review') review,sum(departed IS NOT NULL OR status='left') gone,max(credited) last
 FROM records WHERE event=? GROUP BY owner),
 points AS (SELECT user,sum(delta) bonus,max(at) adjusted FROM adjustments WHERE event=? GROUP BY user)
 SELECT c.*,coalesce(total,0) total,coalesce(valid,0) valid,coalesce(pending,0) pending,coalesce(invalid,0) invalid,
 coalesce(review,0) review,coalesce(gone,0) gone,coalesce(bonus,0) bonus,
 max(coalesce(last,0),coalesce(adjusted,0),c.joined) reached
 FROM contestants c LEFT JOIN invites ON owner=c.user LEFT JOIN points p ON p.user=c.user
 WHERE c.event=? AND (? OR (NOT c.disqualified AND NOT c.blocked))`,
    e.id,
    e.id,
    e.id,
    +all,
  )
  for (const r of rows) r.score = Math.max(0, r.valid + r.bonus)
  return rows.sort(
    (a, b) =>
      b.score - a.score ||
      (e.c.early ? a.reached - b.reached : a.joined - b.joined) ||
      a.user.localeCompare(b.user),
  )
}
export const actions = {
  accept: 'Davet onayı',
  reject: 'Davet reddi',
  points: 'Puan değiştir',
  block: 'Kara liste',
  unblock: 'Listeden çıkar',
  dq: 'Diskalifiye et',
  restore: 'Diskalifiyeyi kaldır',
}
export function decide(db, e, actor, action, target, reason, delta = 0, now = Date.now()) {
  required(reason)
  check(
    Object.hasOwn(actions, action) && ['active', 'paused', 'settling', 'approval'].includes(e.state),
    'Bu aşamada puan değiştirilemez.',
  )
  db.tx(() => {
    if (['accept', 'reject'].includes(action)) {
      const r = db.get('SELECT * FROM records WHERE event=? AND id=?', e.id, target)
      check(r && r.status !== 'queued', 'Kayıt bulunamadı.')
      if (action === 'accept') {
        check(
          r.owner &&
            (!r.departed || (!e.c.remove && r.departed >= r.due)) &&
            (!r.reason || r.reason === 'Yoğun katılım'),
          'Temel koşullar sağlanmadı veya kaynak belirsiz.',
        )
        check(
          !db.get(
            `SELECT 1 FROM records WHERE event=? AND user=? AND id<>? AND status IN ('pending','review','valid')`,
            e.id,
            r.user,
            r.id,
          ),
          'Bu üye zaten sayıldı.',
        )
      }
      db.run(
        'UPDATE records SET status=?,credited=? WHERE id=?',
        action === 'accept' ? 'pending' : 'invalid',
        null,
        r.id,
      )
    } else {
      participant(db, e, target, now)
      if (action === 'points') {
        check(
          Number.isInteger(delta) && delta !== 0 && Math.abs(delta) <= 100000,
          'Geçerli bir artı veya eksi puan girin.',
        )
        db.run(
          'INSERT INTO adjustments(event,user,delta,actor,reason,at) VALUES(?,?,?,?,?,?)',
          e.id,
          target,
          delta,
          actor,
          reason,
          now,
        )
      } else if (action === 'block' || action === 'unblock') {
        db.run(
          'UPDATE contestants SET blocked=? WHERE event=? AND user=?',
          Number(action === 'block'),
          e.id,
          target,
        )
        if (action === 'block')
          db.run(
            `UPDATE records SET status='invalid',credited=NULL,reason='Kara liste veya diskalifiye' WHERE event=? AND user=? AND status IN ('valid','pending','review')`,
            e.id,
            target,
          )
      } else
        db.run(
          'UPDATE contestants SET disqualified=? WHERE event=? AND user=?',
          Number(action === 'dq'),
          e.id,
          target,
        )
    }
    if (e.state === 'approval') e.state = 'settling'
    db.save(e, actor, actions[action], `${target} ${delta || ''} · ${reason}`)
  })
}
export const finalists = (db, e) =>
  ranking(db, e)
    .filter((r) => r.score >= e.c.min)
    .slice(0, e.c.limit)
export function finalize(db, e, actor) {
  db.tx(() => {
    check(
      ['approval', 'settling'].includes(e.state) &&
        !db.get(`SELECT 1 FROM records WHERE event=? AND status IN ('queued','pending','review')`, e.id),
      'İnceleme veya doğrulama bekleniyor.',
    )
    for (const [i, r] of finalists(db, e).entries())
      db.run('INSERT INTO winners(event,rank,user,score) VALUES(?,?,?,?)', e.id, i + 1, r.user, r.score)
    e.state = 'completed'
    db.save(e, actor, 'Sonuçlar kesinleşti')
  })
}
export function claim(db, e, user) {
  db.tx(() => {
    check(
      db.run(
        `UPDATE winners SET claimed=? WHERE event=? AND user=? AND claimed IS NULL AND status IN ('waiting','contact','failed')`,
        Date.now(),
        e.id,
        user,
      ).changes,
      'Bekleyen ödülünüz yok veya talebiniz zaten alındı.',
    )
    db.audit(e.guild, e.id, user, 'Ödül talebi')
  })
}
