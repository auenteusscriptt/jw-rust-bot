import { readUploads, uploadDialog } from './artwork.js'
import { onboardingPanel, nameDialog } from './onboarding.js'
import { check } from './db.js'
import { featureAction, handleFeature } from './built/features.js'
import {
  can,
  scopes,
  create,
  answers,
  respond,
  required,
  delivery,
  rewards,
  num,
  statuses,
} from './domain.js'
import { actions, decide, claim, ranking, finalists, finalize } from './contest.js'
import { friendly, link, wipeLog, channel, remind, logChannel, rewardRole, member } from './discord.js'
import { activate, publish, resolveBatch } from './scheduler.js'
import { editor, fields, applyForm, read, configure, persist } from './editor.js'
import {
  panel,
  colors,
  btn,
  row,
  menu,
  pick,
  safe,
  stamp,
  nav,
  page,
  podium,
  publicPanel,
  modal,
} from './ui.js'
import {
  home,
  history,
  wipeSummary,
  manage,
  list,
  personal,
  rewardsPage,
  report,
  labels,
  available,
} from './views.js'

const commands = {
  otorol: 'auto:roles',
  otoisim: 'auto:name',
  panel: 'home',
  wipegecmis: 'events:wipe',
  wipereact: 'new:wipe',
  inviteevent: 'new:invite',
}
const adminKinds = { wipe: ['wipe', 'stats', 'excuse'], invite: ['invite', 'stats', 'reward', 'review'] }
const adminOnly = (m) => m.id === m.guild.ownerId || m.permissions.has('Administrator')
const answerFields = (s) => [
  ['reason', s === 'late' ? 'Geç kalma sebebi' : 'Katılamama sebebi', null, 250],
  ...(s === 'late' ? [['eta', 'Tahmini varış (SS:DD)', null, 5]] : []),
  ['note', 'Ek açıklama', null, 180, true],
]
const message = (s) => panel('İşlem tamamlandı', s, [], colors.ok)
const value = (i, name) => required(i.fields.getTextInputValue(name))
const roleFields = (k) => [
  ['rank', 'Derece', null, 5],
  ...(k === 'drop' ? [] : [['description', 'Ödül açıklaması', null, 180]]),
  ...(k === 'role' ? [['role', 'Discord rol kimliği', null, 22]] : []),
]
function parts(i) {
  const raw = i.commandName ? commands[i.commandName] : i.customId
  if (!raw) return []
  const [a, b, k, t, p] = raw.split(':')
  if (a === 'choose') return ['manage', i.values[0]]
  if (a === 'category') return ['list', b, i.values[0]]
  if (a === 'prizetype') return ['prize', b, i.values[0]]
  return [a, b, k, t, p]
}
function context(db, i) {
  const [a, b, k, t, p] = parts(i),
    u = i.user.id
  let g = i.guild
  if (!g && ['results', 'claim'].includes(a)) {
    const r = db.get(
      'SELECT e.guild FROM events e JOIN winners w ON e.id=w.event WHERE e.id=? AND w.user=?',
      b,
      u,
    )
    if (r) g = i.client.guilds.cache.get(r.guild)
  }
  check(g, 'Bu işlem yalnızca ilgili sunucuda kullanılabilir.')
  const m = i.member
  const has = (...keys) => keys.some((s) => can(db, g.id, m, s))
  const need = (...keys) => check(has(...keys))
  const e = /^\d+$/.test(b) ? db.event(g.id, b) : null
  if (e) check(e.state !== 'deleted', 'Etkinlik silindi.')
  return { a, b, k, t, p, g, u, m, e, has, need, id: e?.id }
}
export function dialog(db, i) {
  const { a, b, k, t, g, u, m, e, need, id } = context(db, i)
  if (a === 'auto' && b === 'form') {
    check(adminOnly(m))
    return nameDialog(db, g)
  }
  if (a === 'retention') {
    need('full')
    return modal('keep', 'Mazeret saklama süresi', [
      [
        'days',
        'Gün sayısı (1–365)',
        db.get('SELECT retention FROM guilds WHERE guild=?', g.id)?.retention || 30,
        3,
      ],
    ])
  }
  if (!e) return
  if (a === 'form') {
    need(e.kind)
    check(
      ['active', 'draft', 'scheduled', 'paused', 'locked'].includes(e.state),
      'Etkinlik düzenlemeye kapalı.',
    )
    if (e.kind === 'wipe' && k === 'upload') return uploadDialog(e)
    const form = modal(`save:${id}:${k || 'notify'}:${e.version}`, ...fields(e, k || 'notify'))
    if (e.kind === 'wipe' && k === 'basic') {
      const defaults = e.c.roles.filter((r) => g.roles.cache.has(r))
      form.components.splice(3, 0, {
        type: 18,
        label: 'Katılım rolü',
        description: 'Hedef bu rollerdeki oyuncu sayısıdır. Hatırlatmalar yanıt vermeyenlere gider.',
        component: {
          type: 6,
          custom_id: 'roles',
          required: true,
          min_values: 1,
          max_values: 10,
          ...(defaults.length ? { default_values: defaults.map((id) => ({ id, type: 'role' })) } : {}),
        },
      })
    }
    return form
  }
  if (a === 'reply' && ['late', 'no'].includes(k)) {
    check(
      e.kind === 'wipe' &&
        ((t && e.state === 'locked') ||
          (e.state === 'active' && (t || Date.now() < (e.end || e.start)))),
      'Katılım kapalı.',
    )
    if (t) need('wipe')
    return modal(`answer:${id}:${k}:${t || ''}`, answers[k], answerFields(k))
  }
  if (a === 'action') {
    check(e.kind === 'invite' && Object.hasOwn(actions, k))
    if (k === 'accept' || k === 'reject') need('review', 'invite')
    else need('invite')
    return modal(`decision:${id}:${k}:${t}:${e.version}`, actions[k], [
      ...(k === 'points' ? [['delta', 'Puan (+ veya −)', null, 7]] : []),
      ['reason', 'İşlem gerekçesi', null, 200],
    ])
  }
  if (a === 'prize') {
    need('reward', 'invite')
    check(e.kind === 'invite' && (Object.hasOwn(rewards, k) || k === 'drop'))
    if (k === 'role') check(adminOnly(m), 'Otomatik rol ödülünü sunucu yöneticisi tanımlar.')
    return modal(`award:${id}:${k}:${e.version}`, rewards[k] || 'Ödülü kaldır', roleFields(k))
  }
}
export async function route(db, i) {
  const { a, b, k, t, p, g, u, m, e, has, need, id } = context(db, i)
  const v = i.values?.[0],
    guild = g.id
  const audit = (action, detail = '') => db.audit(guild, id || null, u, action, detail)
  const view = (title, body, controls = [], back = 'manage:' + id) =>
    panel(title, body, [...controls, nav(back, i.values?.length ? null : i.customId)])
  db.run('INSERT OR IGNORE INTO guilds(guild) VALUES(?)', guild)
  if (a === 'auto') {
    check(
      adminOnly(m),
      'Otomatik rol ve isim ayarlarını yalnızca sunucu sahibi veya yöneticisi değiştirebilir.',
    )
    return onboardingPanel(db, i, b)
  }
  if (a === 'home') {
    need(...Object.keys(scopes))
    return home(db, guild, has)
  }
  if (a === 'summary') {
    need('stats', 'invite', 'wipe')
    const rows = db.all(
      `SELECT kind,count(*) n FROM events WHERE guild=? AND state NOT IN ('draft','deleted','cancelled') GROUP BY kind`,
      guild,
    )
    const count = (table) =>
      db.get(
        `SELECT count(*) n FROM ${table} x JOIN events e ON e.id=x.event WHERE e.guild=? AND e.state NOT IN ('deleted','cancelled')`,
        guild,
      ).n
    return view(
      'Sunucu istatistikleri',
      rows.map((r) => (r.kind === 'wipe' ? 'Wipe' : 'Yarışma') + ' • ' + r.n).join('\n') +
        `\n${count('responses')} katılım beyanı  ·  ${count('records')} davet kaydı`,
      [row(btn('events:wipe', 'Wipe geçmişi'), btn('events:invite', 'Davet geçmişi'))],
      'home',
    )
  }
  if (a === 'new' || a === 'events') {
    check(Object.hasOwn(adminKinds, b))
    if (a === 'new') {
      need(b)
      return editor(create(db, guild, u, b))
    }
    need(...adminKinds[b])
    return history(db, guild, b, k, has)
  }
  if (a === 'reasons') {
    need('excuse')
    const rows = db.all(
      'SELECT reason,count(*) n FROM responses JOIN events ON events.id=responses.event WHERE guild=? AND reason IS NOT NULL GROUP BY reason ORDER BY n DESC LIMIT 10',
      guild,
    )
    return view(
      'Sık bildirilen mazeretler',
      rows.map((r) => safe(r.reason, 200) + ' × ' + r.n).join('\n'),
      [],
      'events:wipe',
    )
  }
  if (a === 'wipeuser') {
    need(...adminKinds.wipe)
    return wipeSummary(db, guild, v, has('excuse'))
  }
  if (['permissions', 'scope', 'grant', 'keep'].includes(a)) {
    need('full')
    const scope = a === 'scope' ? v : a === 'grant' ? b : 'wipe'
    check(Object.hasOwn(scopes, scope))
    if (a === 'grant') {
      check(i.values.every((r) => r !== guild && g.roles.cache.has(r) && !g.roles.cache.get(r).managed))
      const automatic = JSON.parse(
        db.get('SELECT roles FROM onboarding WHERE guild=?', guild)?.roles || '[]',
      )
      check(
        !i.values.some((r) => automatic.includes(r)),
        'Yeni üyelere otomatik verilen bir role yönetim yetkisi atanamaz.',
      )
      db.tx(() => {
        db.run('DELETE FROM permissions WHERE guild=? AND scope=?', guild, scope)
        for (const role of i.values) db.run('INSERT INTO permissions VALUES(?,?,?)', guild, scope, role)
        audit('Yetkiler güncellendi', scopes[scope] + ' ' + i.values.join(' '))
      })
    }
    if (a === 'keep') {
      const n = num(value(i, 'days'), 365)
      db.tx(() => {
        db.run('UPDATE guilds SET retention=? WHERE guild=?', n, guild)
        audit('Saklama süresi', String(n))
      })
    }
    const roles = db
      .all('SELECT role FROM permissions WHERE guild=? AND scope=?', guild, scope)
      .map((x) => x.role)
      .filter((r) => g.roles.cache.has(r))
    return panel(
      'Genel ayarlar',
      `**${scopes[scope]}**  ·  Seçim mevcut rol listesinin yerine geçer.\nMazeret saklama süresi **${db.get('SELECT retention FROM guilds WHERE guild=?', guild).retention} gün**. Silinen kayıtlar geri getirilemez.`,
      [
        menu('scope', 'Yetki alanı', scopes, false, [scope]),
        pick('grant:' + scope, 'Yetkili roller', 6, 10, 0, roles),
        row(
          btn('retention', 'Saklama süresi'),
          adminOnly(m) && btn('auto:roles', 'Otomatik rol'),
          adminOnly(m) && btn('auto:name', 'Otomatik isim'),
        ),
        nav('home', 'permissions'),
      ],
    )
  }
  if (a === 'audit' || a === 'eventlog') {
    need('logs')
    if (a === 'eventlog') check(e)
    const items = db.all(
      'SELECT * FROM audit WHERE guild=? AND (? IS NULL OR event=?) ORDER BY id DESC',
      guild,
      id || null,
      id || null,
    )
    const { part, bar } = page(items, k, a === 'audit' ? 'audit:all:' : 'eventlog:' + id + ':')
    return view(
      'Sistem logları',
      part
        .map(
          (x) =>
            `${stamp(x.at, 'f')}  ·  #${x.event || '—'}  ·  ${x.actor === 'bot' ? 'Sistem' : '<@' + x.actor + '>'}\n**${safe(x.action)}**  ${safe(x.detail, 220)}`,
        )
        .join('\n'),
      [bar],
      id ? 'manage:' + id : 'home',
    )
  }
  check(e, 'Etkinlik bulunamadı. Ana menüyü yenileyin.')
  const w = e.kind === 'wipe',
    c = e.c
  const admin = () => {
    need(...adminKinds[e.kind])
    return manage(db, e, has)
  }
  if (a === 'manage') return admin()
  if (['edit', 'tab', 'save', 'cfg', 'preview', 'publish', 'copy'].includes(a)) {
    need(e.kind)
    if (a === 'copy') return editor(create(db, guild, u, e.kind, e))
    if (a === 'preview') {
      const msg = publicPanel(db, e, true)
      msg.components.push(row(btn('dismiss', 'Önizlemeyi kapat')))
      return msg
    }
    if (a === 'publish') {
      for (const r of db.all('SELECT role FROM rewards WHERE event=? AND role IS NOT NULL', id)) {
        check(adminOnly(m), 'Rol ödüllü yarışmayı sunucu yöneticisi yayımlar.')
        rewardRole(db, g, r.role)
      }
      await publish(db, g, e, m)
      return admin()
    }
    if (a === 'save') {
      check(e.version === +t, 'Form eskidi. Düzenleme ekranını yeniden açın.')
      if (w && k === 'upload') await readUploads(e, i.fields)
      else {
        if (w && k === 'basic')
          await configure(g, e, m, 'roles', [...i.fields.getSelectedRoles('roles', true).keys()])
        applyForm(e, k, read(i, fields(e, k)[1]))
      }
      await persist(db, g, e, m, k)
    } else if (a === 'cfg') {
      await configure(g, e, m, t, i.values)
      await persist(db, g, e, m, t)
    }
    return editor(e, a === 'tab' || a === 'cfg' ? k || 'access' : 'main')
  }
  if (a === 'ask' || a === 'confirm') {
    if (k === 'approve') need('invite', 'reward')
    else need(e.kind)
    check(available(e).includes(k) || (k === 'remove' && w && t), 'Bu işlem artık uygulanamaz.')
    if (a === 'ask')
      return panel(
        'İşlemi doğrulayın',
        `**${safe(c.title) || '#' + id}**  ·  ${labels[k]} ${t ? '<@' + t + '>' : ''}\nDevam etmek istediğinizden emin misiniz?`,
        [
          row(
            btn(`confirm:${id}:${k}:${t || ''}:${e.version}`, 'Onayla', 4),
            btn('manage:' + id, 'Vazgeç'),
          ),
        ],
        colors.warn,
      )
    check(+p === e.version, 'Panel değişti. Yeniden onaylayın.')
    if (k === 'approve') finalize(db, e, u)
    else if (['start', 'resume'].includes(k)) await activate(db, g, e, u, Date.now())
    else if (k === 'ping') {
      const key = audit('Yanıtsızlara bildirim')
      await remind(db, g, e, 'manual' + key, true)
    } else if (k === 'remove') {
      const r = respond(db, e, t, u, null, {}, true)
      await wipeLog(db, g, e, 'edit', 'answer' + r.id, u, r)
    } else {
      if (k === 'open') check(Date.now() < (e.end || e.start), 'Önce son yanıt tarihini ileri alın.')
      if (k === 'pause') await resolveBatch(db, g, e, true)
      if (k === 'finish' && !w) e.end = Math.min(e.end, Date.now())
      if (k === 'cancel' && e.state === 'draft') e.c.unpublished = true
      e.state = {
        lock: 'locked',
        open: 'active',
        finish: w ? 'completed' : 'settling',
        archive: 'archived',
        delete: 'deleted',
        cancel: 'cancelled',
        pause: 'paused',
      }[k]
      db.tx(() => {
        db.save(e, u, labels[k])
        if (k === 'delete') {
          for (const table of ['responses', 'history', 'audience', 'jobs', 'artwork'])
            db.run('DELETE FROM ' + table + ' WHERE event=?', id)
        }
      })
      if (w)
        await wipeLog(
          db,
          g,
          e,
          k === 'delete' ? 'delete' : k === 'open' ? 'edit' : 'close',
          'state' + e.version,
          u,
        )
      if (k === 'delete') {
        if (e.message)
          try {
            await (await channel(g, c.channel)).messages.delete(e.message)
          } catch (err) {
            audit('Mesaj kaldırılamadı', friendly(err))
          }
        return message('Etkinlik kapatıldı ve yanıt kayıtları silindi.')
      }
    }
    return admin()
  }
  if (a === 'export') {
    need(e.kind, 'stats')
    audit('CSV dışa aktarıldı')
    return report(db, e, has('excuse'))
  }
  if (a === 'refresh') {
    check(e.message, 'Önce etkinliği yayımlayın.')
    if (!['active', 'paused', 'scheduled'].includes(e.state) && !has(e.kind))
      return publicPanel(db, e, true)
    db.touch(id)
    if (has(e.kind)) {
      audit('Yenileme istendi')
      return admin()
    }
    return publicPanel(db, e, true)
  }
  if (w) {
    if (a === 'reply' || a === 'answer') {
      if (t) {
        need('wipe')
        const target = await member(g, t)
        check(target && !target.user.bot, 'Üye bulunamadı.')
      }
      check(a === 'reply' ? k === 'yes' : ['late', 'no'].includes(k))
      const r = respond(db, e, t || u, u, k, a === 'answer' ? read(i, answerFields(k)) : {}, !!t)
      await wipeLog(db, g, e, t ? 'edit' : k, 'answer' + r.id, u, r)
      return t ? admin() : message('Yanıtınız kaydedildi. **' + answers[k] + '**')
    }
    if (a === 'list') return list(db, e, k || 'yes', t, has('excuse'))
    if (a === 'person') {
      need('wipe')
      const target = await member(g, v)
      check(target && !target.user.bot, 'Üye bulunamadı.')
      return view('Katılım düzenle', '<@' + v + '>', [
        row(
          ...['yes', 'late', 'no'].map((s) => btn(`reply:${id}:${s}:${v}`, answers[s])),
          btn(`ask:${id}:remove:${v}`, 'Kaldır', 4),
        ),
      ])
    }
    if (a === 'trail') {
      need(...adminKinds.wipe)
      const { bar, part } = page(
        db.all('SELECT * FROM history WHERE event=? ORDER BY id DESC', id),
        k,
        'trail:' + id + ':',
        5,
      )
      return view(
        'Yanıt geçmişi',
        part
          .map(
            (r) =>
              `<@${r.user}> · ${stamp(r.at, 'f')} · ${answers[r.old] || '—'} → ${answers[r.status] || 'Kaldırıldı'}${has('excuse') && r.reason ? '\n' + safe(r.reason, 220) + ' ' + (r.eta || '') + ' ' + safe(r.note, 160) : ''}`,
          )
          .join('\n'),
        [bar],
      )
    }
    check(false, 'Geçersiz wipe işlemi.')
  }
  if (a === 'link')
    return panel('Kişisel davetiniz', 'https://discord.gg/' + (await link(db, g, e, m)), [
      row(btn('mine:' + id, 'İstatistiklerim')),
    ])
  if (a === 'mine') return personal(db, e, u)
  if (a === 'rules') {
    const { part, bar } = page(
      db.all('SELECT * FROM rewards WHERE event=? ORDER BY rank', id),
      k,
      'rules:' + id + ':',
    )
    return panel(
      'Yarışma kuralları',
      [
        `Yalnızca bu paneldeki kişisel bağlantınız sayılır. En az **${c.min}** puan, **${c.limit}** kazanan.`,
        `Hesap yaşı ${c.age} gün • Sunucuda kalma ${c.stay} dakika. Bot, tekrar giriş, eski üye ve belirsiz kaynaklar puan kazanmaz.`,
        `Gerekli roller  ${c.roles.map((x) => '<@&' + x + '>').join(' ') || 'Herkes'}\nYasaklı roller  ${c.banned.map((x) => '<@&' + x + '>').join(' ') || 'Yok'}`,
        `Süre sonrası ayrılma puanı ${c.remove ? 'siler' : 'silmez'}. Bitişte eksik süre ${c.wait ? 'beklenir' : 'elenir'}. Eşitlikte ${c.early ? 'puana önce ulaşan' : 'yarışmaya önce giren'} önde.`,
        safe(c.prize),
        ...part.map((r) => r.rank + '. ' + safe(r.description, 180)),
      ].join('\n'),
      [bar],
    )
  }
  if (['rank', 'results', 'finalists'].includes(a)) {
    if (a === 'finalists') need('invite', 'reward')
    const rows =
      a === 'results'
        ? db.all('SELECT * FROM winners WHERE event=? ORDER BY rank', id)
        : a === 'rank'
          ? ranking(db, e)
          : finalists(db, e)
    const { part, bar, offset } = page(rows, k, a + ':' + id + ':', 12)
    return panel(
      a === 'rank' ? 'Sıralama' : 'Kazananlar',
      podium(part, offset),
      [bar, a === 'finalists' && nav('rewards:' + id)],
      colors.gold,
    )
  }
  if (a === 'claim') {
    claim(db, e, u)
    await logChannel(db, g, e, 'claim' + u, 'Ödül talebi', `<@${u}>  ·  Yarışma #${id}`)
    return message('Ödül talebiniz yönetim paneline kaydedildi.')
  }
  if (a === 'people') {
    need(...adminKinds.invite)
    const { part, bar } = page(ranking(db, e, true), k, 'people:' + id + ':')
    return view(
      'Katılımcılar',
      part
        .map(
          (r) =>
            `<@${r.user}> · ${r.score} puan ${r.disqualified ? ' · Diskalifiye' : ''}${r.blocked ? ' · Engelli' : ''}`,
        )
        .join('\n'),
      [has('invite') && pick('inspect:' + id, 'Kullanıcı ara veya puan düzenle'), bar],
    )
  }
  if (a === 'inspect') {
    need('invite')
    return personal(db, e, v, true)
  }
  if (a === 'mineList' || a === 'records' || a === 'review') {
    const mine = a === 'mineList'
    if (!mine) need('invite', 'review')
    if (a === 'records') need('invite')
    const rows = mine
      ? db.all('SELECT * FROM records WHERE event=? AND owner=? ORDER BY id DESC', id, u)
      : db.all(
          "SELECT * FROM records WHERE event=? AND (?=0 OR status='review') ORDER BY id DESC",
          id,
          Number(a === 'review'),
        )
    const { part, bar } = page(rows, k, a + ':' + id + ':')
    return panel(
      'Davet kayıtları  ·  ' + rows.length,
      part
        .map(
          (r) =>
            `**#${r.id}** <@${r.user}> ${!mine && r.owner ? '← <@' + r.owner + '>' : ''} · ${statuses[r.status]} · ${stamp(r.joined, 'f')}${!mine && r.reason ? ' · ' + safe(r.reason, 80) : ''}`,
        )
        .join('\n'),
      [
        !mine &&
          part.length &&
          menu(
            'record:' + id,
            'Kaydı incele',
            Object.fromEntries(part.map((r) => [r.id, '#' + r.id + ' • ' + r.user])),
          ),
        bar,
        mine ? row(btn('mine:' + id, 'Geri')) : nav('manage:' + id),
      ],
    )
  }
  if (a === 'record') {
    need('review', 'invite')
    const r = db.get('SELECT * FROM records WHERE event=? AND id=?', id, v)
    check(r)
    return view(
      'İnceleme #' + r.id,
      `<@${r.user}> · ${statuses[r.status]} · ${r.reason || '—'}\nDoğrulama ${stamp(r.due)}\nŞüphe tek başına hile kanıtı değildir. Onay sonrasında üyelik süresi doğrulanır.`,
      [
        row(
          btn(`action:${id}:accept:${r.id}`, 'Onayla', 3),
          btn(`action:${id}:reject:${r.id}`, 'Reddet', 4),
        ),
      ],
      'records:' + id,
    )
  }
  if (a === 'decision') {
    if (k === 'accept' || k === 'reject') {
      need('review', 'invite')
      if (!has('invite'))
        check(
          db.get("SELECT 1 FROM records WHERE event=? AND id=? AND status='review'", id, t),
          'Yalnızca inceleme bekleyen kayıtlar için yetkiniz var.',
        )
    } else need('invite')
    if (k === 'points') {
      const target = await member(g, t, true)
      check(target && !target.user.bot, 'Puan verilecek kullanıcı sunucuda olmalı.')
    }
    check(+p === e.version, 'Form eskidi. Yeniden açın.')
    decide(db, e, u, k, t, value(i, 'reason'), k === 'points' ? Number(value(i, 'delta')) : 0)
    return admin()
  }
  need('invite', 'reward')
  if (a === 'rewards') return rewardsPage(db, e, k)
  if (a === 'award') {
    check(
      +t === e.version && !['archived', 'completed', 'cancelled'].includes(e.state),
      'Ödül düzenlenemiyor.',
    )
    check(Object.hasOwn(rewards, k) || k === 'drop')
    const f = read(i, roleFields(k)),
      rank = num(f.rank, 99999)
    if (k !== 'drop' && e.state !== 'draft') check(rank <= e.c.limit, 'Önce kazanan sayısını artırın.')
    if (k === 'role') {
      check(adminOnly(m))
      rewardRole(db, g, f.role)
    }
    db.tx(() => {
      if (k === 'drop') db.run('DELETE FROM rewards WHERE event=? AND rank=?', id, rank)
      else
        db.run(
          'INSERT OR REPLACE INTO rewards VALUES(?,?,?,?,?)',
          id,
          rank,
          k,
          f.description,
          f.role || null,
        )
      db.save(e, u, 'Ödül düzenlendi', rank + ' · ' + (rewards[k] || 'Kaldırıldı'))
    })
    return rewardsPage(db, e)
  }
  if (a === 'winner')
    return view(
      'Teslimat',
      '<@' + v + '>',
      [menu('delivery:' + id + ':' + v, 'Teslim durumunu güncelle', delivery)],
      'rewards:' + id,
    )
  if (a === 'delivery') {
    check(Object.hasOwn(delivery, v))
    db.tx(() => {
      check(
        db.run(
          "UPDATE winners SET status=? WHERE event=? AND user=? AND status NOT IN ('sent','cancel')",
          v,
          id,
          k,
        ).changes,
        'Bu ödül kapatılmış veya bulunamadı.',
      )
      audit('Ödül teslimi', k + ' · ' + delivery[v])
    })
    return rewardsPage(db, e)
  }
  check(false, 'Geçersiz işlem. Ana menüyü açın.')
}
export async function handle(db, i, run) {
  if (!i.isChatInputCommand() && !i.isButton() && !i.isAnySelectMenu() && !i.isModalSubmit()) return
  const action = i.commandName || i.customId
  if (featureAction(action)) return handleFeature({ ...db, serial: run }, i, action)
  if (i.commandName && !Object.hasOwn(commands, i.commandName)) return
  try {
    const [a] = parts(i)
    if (a === 'dismiss' && i.message?.flags.has(64)) {
      await i.deferUpdate()
      await i.deleteReply()
      return
    }
    const form = dialog(db, i)
    if (form) {
      await i.showModal(form)
      return
    }
    const update = i.message?.flags.has(64) && !['export', 'preview', 'claim'].includes(a)
    if (update) await i.deferUpdate()
    else await i.deferReply({ flags: 64 })
    const payload = await run(i.guildId || 'dm', () => route(db, i))
    await i.editReply(payload)
  } catch (err) {
    const payload = {
      ...panel('İşlem tamamlanamadı', friendly(err), [], colors.error),
      flags: 32768 | 64,
    }
    try {
      if (i.deferred || i.replied) {
        if (i.message?.flags.has(64)) await i.followUp(payload)
        else await i.editReply({ ...payload, flags: 32768 })
      } else await i.reply(payload)
    } catch {}
  }
}
