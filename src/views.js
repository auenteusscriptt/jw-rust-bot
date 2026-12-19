import { answers, states, stats, local, delivery, statuses, rewards } from './domain.js'
import { ranking } from './contest.js'
import { panel, colors, btn, row, menu, pick, safe, stamp, nav, page, podium, csv } from './ui.js'
export const labels = {
  lock: 'Kilitle',
  open: 'Yeniden aç',
  finish: 'Tamamla',
  archive: 'Arşivle',
  delete: 'Sil',
  ping: 'Yanıtsızları etiketle',
  pause: 'Duraklat',
  resume: 'Devam et',
  start: 'Şimdi başlat',
  cancel: 'İptal et',
  approve: 'Kazananları onayla',
  remove: 'Yanıtı kaldır',
}
export function available(e) {
  if (e.state === 'draft') return ['cancel']
  if (e.kind === 'wipe')
    return (
      {
        active: ['lock', 'ping', 'finish', 'archive', 'delete'],
        locked: ['open', 'finish', 'archive', 'delete'],
        completed: ['archive', 'delete'],
        archived: ['delete'],
        cancelled: ['delete'],
      }[e.state] || []
    )
  return (
    {
      active: ['pause', 'finish', 'cancel'],
      paused: ['resume', 'finish', 'cancel'],
      scheduled: ['start', 'cancel'],
      approval: ['approve'],
      cancelled: ['archive'],
    }[e.state] || []
  )
}
export function home(db, g, has) {
  const active = db.all("SELECT id,kind FROM events WHERE guild=? AND state='active'", g)
  const wipes = active.filter((x) => x.kind === 'wipe').map((x) => stats(db, x.id))
  const inv = active.find((x) => x.kind === 'invite')
  const rows = inv ? ranking(db, db.event(g, inv.id)) : []
  const count = inv
    ? db.get("SELECT count(*) n FROM records WHERE event=? AND status='review'", inv.id).n
    : 0
  return panel(
    'JW Rust  /  Yönetim merkezi',
    [
      'Sistem aktif   ·   ' + local(Date.now()),
      '### Wipe React',
      `**${wipes.length}** aktif etkinlik   ·   **${wipes.reduce((t, x) => t + x.total, 0)}** yanıt   ·   **${wipes.reduce((t, x) => t + x.none, 0)}** bekliyor`,
      '### Davet yarışmaları',
      `**${+!!inv}** aktif   ·   **${rows.length}** yarışmacı   ·   **${rows.reduce((t, x) => t + x.valid, 0)}** geçerli   ·   **${count}** incelemede`,
    ].join('\n'),
    [
      row(
        btn('events:wipe', 'Wipe Yönetimi', 1, !has('wipe', 'excuse', 'stats')),
        btn('events:invite', 'Davet Etkinlikleri', 1, !has('invite', 'review', 'reward', 'stats')),
      ),
      row(
        btn('summary', 'İstatistikler', 2, !has('stats', 'invite', 'wipe')),
        btn('audit', 'Sistem Logları', 2, !has('logs')),
        btn('permissions', 'Genel Ayarlar', 2, !has('full')),
      ),
      row(btn('draw:list:0', 'Çekilişler'), btn('presence:show', 'Bot durumu')),
      row(btn('home', 'Yenile'), btn('dismiss', 'Kapat', 4)),
    ],
  )
}
export function history(db, g, kind, index, has) {
  const events = db.all(
    "SELECT id,start,state,config FROM events WHERE guild=? AND kind=? AND state!='deleted' ORDER BY id DESC",
    g,
    kind,
  )
  const { bar, part } = page(events, index, 'events:' + kind + ':')
  const w = kind === 'wipe'
  const opts = Object.fromEntries(
    part.map((x) => [
      x.id,
      `#${x.id} • ${JSON.parse(x.config).title || 'Başlıksız'} • ${states[x.state]}`,
    ]),
  )
  return panel(
    (w ? 'Wipe' : 'Davet') + '  /  Etkinlik geçmişi',
    `**${events.length}** etkinlik ve taslak\n\n` +
      part
        .map((x) => {
          const s = w && stats(db, x.id)
          return `${safe(opts[x.id], 110)}\n-# ${stamp(x.start, 'f')} ${w ? ' • ' + s.total + ' yanıt • %' + s.rate + ' geliyorum' : ''}`
        })
        .join('\n'),
    [
      part.length && menu('choose:' + kind, 'Etkinliği aç', opts),
      has(kind) && row(btn('new:' + kind, 'Yeni etkinlik', 3)),
      w && pick('wipeuser', 'Kullanıcı beyanlarını incele'),
      w && has('excuse') && row(btn('reasons', 'Sık bildirilen mazeretler')),
      bar,
      nav('home', 'events:' + kind + ':' + (index || 0)),
    ],
  )
}
export function wipeSummary(db, g, user, excuse) {
  const filter = ` FROM events e LEFT JOIN responses r ON r.event=e.id AND r.user=? LEFT JOIN audience a ON a.event=e.id AND a.user=? WHERE e.guild=? AND kind='wipe' AND state NOT IN ('draft','deleted','cancelled')`
  const s = db.get(
    `SELECT count(*) total,count(r.user) n,sum(status='yes') yes,sum(status='late') late,sum(status='no') no,sum(r.user IS NULL AND a.user IS NOT NULL) missing` +
      filter,
    user,
    user,
    g,
  )
  const reasons = excuse
    ? db.all(
        'SELECT reason,count(*) n' +
          filter +
          ' AND reason IS NOT NULL GROUP BY reason ORDER BY n DESC LIMIT 5',
        user,
        user,
        g,
      )
    : []
  return panel(
    'Wipe beyanları',
    `<@${user}>  ·  ${s.total} etkinlik  ·  ${s.n} yanıt\nGelecek **${s.yes || 0}**   ·  Geç **${s.late || 0}**   ·  Gelemeyecek **${s.no || 0}**   ·  Yanıtsız **${s.missing || 0}**\n-# Oyun içi katılım doğrulanmamıştır.` +
      (excuse
        ? '\n### Sık bildirilen mazeretler\n' +
          reasons.map((r) => safe(r.reason, 140) + ' × ' + r.n).join('\n')
        : ''),
    [pick('wipeuser', 'Başka bir kullanıcı'), nav('events:wipe')],
  )
}
export function manage(db, e, has) {
  const { id, c, state } = e,
    w = e.kind === 'wipe',
    editable = ['active', 'paused', 'scheduled', 'draft', 'locked'].includes(state),
    s = w ? stats(db, id) : ranking(db, e),
    canEdit = has(e.kind)
  const b = (key, title) => btn(key + ':' + id, title)
  const ops = available(e).filter((a) => (a === 'approve' ? has('reward', 'invite') : canEdit))
  return panel(
    safe(c.title || 'Başlıksız') + '  /  #' + id,
    [
      `**${states[state]}**   ·   ${stamp(e.start, 'f')}${w ? (e.end ? '\nYanıt kapanışı  ·  ' + stamp(e.end, 'f') : '') : ' → ' + stamp(e.end, 'f')}`,
      w
        ? `Gelecek **${s.yes}**    ·  Geç **${s.late}**    ·  Gelemeyecek **${s.no}**    ·  Yanıtsız **${s.none}**   ·   %${s.rate} kesin beyan\n-# Gerçek oyun katılımı doğrulanmaz.`
        : `**${s.length}** yarışmacı   ·   **${s.reduce((t, x) => t + x.valid, 0)}** geçerli davet\n${podium(s.slice(0, 3))}`,
      e.message && `[Duyuruyu aç](https://discord.com/channels/${e.guild}/${c.channel}/${e.message})`,
    ]
      .filter(Boolean)
      .join('\n'),
    [
      canEdit &&
        row(
          editable && b('edit', 'Düzenle'),
          b('copy', 'Kopyala'),
          editable && (w ? b('tab', 'Ayarlar') : b('form', 'Bildirimler')),
          e.message && b('refresh', 'Paneli güncelle'),
        ),
      w
        ? row(b('list', 'Katılım Listesi'), b('trail', 'Yanıt geçmişi'))
        : row(
            b('rank', 'Sıralama'),
            b('people', 'Katılımcılar'),
            has('invite') && b('records', 'Davetler'),
            has('invite', 'review') && b('review', 'Şüpheli'),
            has('invite', 'reward') && b('rewards', 'Ödüller'),
          ),
      w &&
        canEdit &&
        ['active', 'locked'].includes(state) &&
        pick('person:' + id, 'Katılımcıyı düzenle veya kaldır'),
      has(e.kind, 'stats', 'logs') &&
        row(has(e.kind, 'stats') && b('export', 'CSV raporu'), has('logs') && b('eventlog', 'Loglar')),
      ops.length &&
        row(
          ...ops.map((k) => btn(`ask:${id}:${k}`, labels[k], ['delete', 'cancel'].includes(k) ? 4 : 2)),
        ),
      nav('events:' + e.kind, 'manage:' + id),
    ],
  )
}
export function list(db, e, status, index, excuse) {
  const rows =
    status === 'none'
      ? db.all(
          'SELECT a.user FROM audience a LEFT JOIN responses r USING(event,user) WHERE a.event=? AND r.user IS NULL',
          e.id,
        )
      : db.all('SELECT * FROM responses WHERE event=? AND status=? ORDER BY at', e.id, status)
  const { part, bar } = page(rows, index, `list:${e.id}:${status}:`, 5)
  return panel(
    answers[status] + '  ·  ' + rows.length,
    part
      .map(
        (x) =>
          `<@${x.user}>${excuse && x.reason ? '\n' + safe(x.reason, 250) + ' ' + safe(x.note, 180) + ' ' + (x.eta || '') : ''}`,
      )
      .join('\n'),
    [menu('category:' + e.id, 'Kategori', answers, false, [status]), bar, row(btn('dismiss', 'Kapat'))],
    colors.info,
  )
}
export function personal(db, e, user, admin = false) {
  const rows = ranking(db, e),
    n = rows.findIndex((r) => r.user === user),
    r = rows[n] || ranking(db, e, true).find((r) => r.user === user)
  const gap =
    n > 0
      ? rows[n - 1].score -
        (r.valid + r.bonus) +
        (!e.c.early &&
        (r.joined < rows[n - 1].joined ||
          (r.joined === rows[n - 1].joined && r.user.localeCompare(rows[n - 1].user) < 0))
          ? 0
          : 1)
      : 0
  const id = e.id
  return panel(
    'Kişisel istatistikler',
    [
      `<@${user}>  ·  ${n < 0 ? 'Sıralama dışı' : '#' + (n + 1)}  ·  **${r?.score || 0}** puan`,
      `${r?.total || 0} toplam  ·  ${r?.valid || 0} geçerli  ·  ${r?.pending || 0} bekliyor\n${r?.invalid || 0} geçersiz  ·  ${r?.gone || 0} ayrılan  ·  ${r?.review || 0} incelemede\nManuel puan **${r?.bonus || 0}**`,
      gap && `Bir üst sıra için **${gap}** geçerli davet gerekiyor.`,
      r?.blocked ? 'Kara listede' : r?.disqualified ? 'Diskalifiye edildi' : '',
    ]
      .filter(Boolean)
      .join('\n'),
    admin
      ? [
          row(
            ...['points', 'dq', 'restore', 'block', 'unblock'].map((a, i) =>
              btn(
                `action:${id}:${a}:${user}`,
                ['± Puan', 'Diskalifiye', 'Geri al', 'Engelle', 'Engeli kaldır'][i],
              ),
            ),
          ),
          nav('people:' + id),
        ]
      : [
          row(
            btn('link:' + id, 'Davet Bağlantım'),
            btn('mineList:' + id, 'Davet Ettiklerim'),
            btn('mine:' + id, 'Yenile'),
          ),
        ],
  )
}
export function rewardsPage(db, e, index) {
  const id = e.id,
    closed = ['completed', 'archived', 'cancelled'].includes(e.state)
  const winners = db.all(
    "SELECT w.*,n.state dm FROM winners w LEFT JOIN notifications n ON n.event=w.event AND n.target=w.user AND n.key='winner' WHERE w.event=? ORDER BY rank",
    id,
  )
  const prizes = db.all('SELECT * FROM rewards WHERE event=? ORDER BY rank', id)
  const { part, bar } = page(closed ? winners : prizes, index, 'rewards:' + id + ':', 6)
  return panel(
    'Ödül yönetimi',
    `**${e.c.limit} derece** • ${safe(e.c.prize, 250)}\n\n` +
      part
        .map((r) =>
          closed
            ? `**${r.rank}.** <@${r.user}> · ${delivery[r.status]} ${r.dm === 'sent' ? '' : ' • DM kontrolü gerekli'} ${r.claimed ? ' • Talep ' + stamp(r.claimed, 'f') : ''}`
            : `**${r.rank}.** ${rewards[r.kind]} · ${safe(r.description, 180)}`,
        )
        .join('\n'),
    [
      !closed &&
        menu('prizetype:' + id, 'Derece ödülü ekle veya değiştir', {
          ...rewards,
          drop: 'Derece ödülünü sil',
        }),
      closed &&
        part.length &&
        menu(
          'winner:' + id,
          'Teslim durumunu düzenle',
          Object.fromEntries(part.map((r) => [r.user, r.rank + '. sıra • ' + r.user])),
        ),
      row(
        btn('finalists:' + id, 'Kazananları önizle'),
        e.state === 'approval' && btn('ask:' + id + ':approve', 'Onayla', 3),
      ),
      bar,
      nav('manage:' + id, 'rewards:' + id),
    ],
    colors.gold,
  )
}
export function report(db, e, excuse) {
  if (e.kind === 'wipe') {
    const rows = db.all('SELECT * FROM history WHERE event=? ORDER BY id', e.id)
    return csv('wipe-' + e.id, [
      [
        'Kullanıcı',
        'İşlemi yapan',
        'Önceki',
        'Yeni',
        'Tarih',
        ...(excuse ? ['Sebep', 'Varış', 'Not'] : []),
      ],
      ...rows.map((r) => [
        r.user,
        r.actor,
        answers[r.old],
        answers[r.status] || 'Kaldırıldı',
        local(r.at),
        ...(excuse ? [r.reason, r.eta, r.note] : []),
      ]),
    ])
  }
  return csv('davet-' + e.id, [
    [
      'Kullanıcı',
      'Puan',
      'Geçerli',
      'Bekliyor',
      'Geçersiz',
      'Ayrılan',
      'İnceleme',
      'Manuel',
      'Diskalifiye',
      'Kara liste',
    ],
    ...ranking(db, e, true).map((r) => [
      r.user,
      r.score,
      r.valid,
      r.pending,
      r.invalid,
      r.gone,
      r.review,
      r.bonus,
      r.disqualified,
      r.blocked,
    ]),
    [],
    ['Kayıt', 'Üye', 'Davetçi', 'Durum', 'Tarih'],
    ...db
      .all('SELECT * FROM records WHERE event=?', e.id)
      .map((r) => [r.id, r.user, r.owner, statuses[r.status], local(r.joined)]),
  ])
}
