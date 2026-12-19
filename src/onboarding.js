import { check } from './db.js'
import { friendly } from './discord.js'
import { panel, btn, row, pick, safe, modal, nav } from './ui.js'

function settings(db, guild) {
  const r = db.get('SELECT * FROM onboarding WHERE guild=?', guild)
  return r ? { ...r, roles: JSON.parse(r.roles) } : { roles: [], template: null }
}

function validateRole(db, g, id) {
  const role = g.roles.cache.get(id)
  check(g.members.me.permissions.has('ManageRoles'), 'Botun Rolleri Yönet izni eksik.')
  check(
    role?.editable && id !== g.id && !role.managed,
    'Rol silinmiş, entegrasyona ait veya botun rolünden yukarıda.',
  )
  check(
    !role.permissions.any([
      'Administrator',
      'ManageRoles',
      'ManageGuild',
      'ManageChannels',
      'ManageWebhooks',
      'KickMembers',
      'BanMembers',
      'ModerateMembers',
      'ManageMessages',
      'ManageNicknames',
      'MentionEveryone',
      'ViewAuditLog',
    ]) && !db.get('SELECT 1 FROM permissions WHERE guild=? AND role=?', g.id, id),
    'Yönetim yetkisi bulunan roller yeni üyelere otomatik verilemez.',
  )
}

export function nickname(template, user) {
  const values = { isim: user.globalName || user.username, kullanici: user.username, id: user.id }
  const expanded = template.replace(/\{(isim|kullanici|id)\}/g, (_, k) => values[k]).trim()
  let result = ''
  for (const char of expanded) {
    if (result.length + char.length > 32) break
    result += char
  }
  return result.trim()
}

export function nameDialog(db, g) {
  const current = settings(db, g.id)
  return modal('auto:save', 'Sunucu takma adı', [
    ['template', 'Şablon veya sabit isim', current.template || 'JW | {isim}', 64, false, 'JW | {isim}'],
  ])
}

export function onboardingPanel(db, i, action) {
  const g = i.guild,
    current = settings(db, g.id)
  const rolesPage = ['roles', 'select', 'clearRoles'].includes(action)
  check(rolesPage || ['name', 'save', 'clearName'].includes(action))
  if (action === 'select') {
    check(i.values.length >= 1 && i.values.length <= 10, '1–10 rol seçin.')
    for (const id of i.values) validateRole(db, g, id)
    current.roles = i.values
  } else if (action === 'clearRoles') current.roles = []
  else if (action === 'save') {
    check(g.members.me.permissions.has('ManageNicknames'), 'Botun Takma Adları Yönet izni eksik.')
    const template = i.fields.getTextInputValue('template').trim()
    check(
      template.length <= 64 &&
        template.replace(/[\s\u200B-\u200D\uFEFF]/gu, '') &&
        !/[{}\r\n]/.test(template.replace(/\{(isim|kullanici|id)\}/g, '')),
      'Geçerli bir sabit isim veya {isim}, {kullanici}, {id} içeren şablon girin.',
    )
    current.template = template
  } else if (action === 'clearName') current.template = null
  if (!['roles', 'name'].includes(action)) {
    db.tx(() => {
      db.run(
        'INSERT INTO onboarding(guild,roles,template,since) VALUES(?,?,?,?) ON CONFLICT(guild) DO UPDATE SET roles=excluded.roles,template=excluded.template,since=excluded.since',
        g.id,
        JSON.stringify(current.roles),
        current.template,
        Date.now(),
      )
      db.audit(
        g.id,
        null,
        i.user.id,
        rolesPage ? 'Otomatik rol ayarı' : 'Otomatik isim ayarı',
        rolesPage ? current.roles.join(' ') || 'Kapalı' : current.template || 'Kapalı',
      )
    })
  }
  const back = nav('permissions', rolesPage ? 'auto:roles' : 'auto:name')
  if (rolesPage) {
    const ids = current.roles.filter((id) => g.roles.cache.has(id))
    return panel(
      'JW Rust  /  Otomatik rol',
      [
        current.roles.length
          ? '**Etkin**  ·  ' +
            current.roles.map((id) => (ids.includes(id) ? '<@&' + id + '>' : 'Silinmiş rol')).join('  ')
          : '**Kapalı**',
        'Yeni üyelere verilecek rolleri seçin. Seçiminiz önceki listenin yerine geçer.',
        '-# Botlar ve mevcut üyeler etkilenmez. Botun rolü seçilen rollerin üzerinde olmalı.',
      ].join('\n'),
      [
        pick('auto:select', 'Üyelik rollerini seç', 6, 10, 1, ids),
        row(
          btn('auto:clearRoles', 'Otomatik rolü kapat', 2, !current.roles.length),
          btn('auto:name', 'İsim ayarları'),
        ),
        back,
      ],
    )
  }
  const template = current.template
  return panel(
    'JW Rust  /  Otomatik isim',
    [
      template ? '**Etkin**  ·  ' + safe(template) : '**Kapalı**',
      template ? 'Önizleme  ·  **' + safe(nickname(template, i.user)) + '**' : 'Örnek  ·  JW | {isim}',
      '{isim}  ·  Görünen ad\n{kullanici}  ·  Kullanıcı adı\n{id}  ·  Discord kimliği',
      '-# Sabit isim de yazabilirsiniz. Yalnızca yeni üyelerin sunucudaki takma adı değişir. Uzun isimler 32 karaktere kısaltılır.',
    ].join('\n\n'),
    [
      row(
        btn('auto:form', 'Şablonu düzenle', 1),
        btn('auto:clearName', 'Otomatik ismi kapat', 2, !template),
        btn('auto:roles', 'Rol ayarları'),
      ),
      back,
    ],
  )
}

export async function welcome(db, m) {
  if (m.user.bot || m.pending || !m.joinedTimestamp) return
  const g = m.guild,
    s = settings(db, g.id)
  if ((!s.roles.length && !s.template) || m.joinedTimestamp < s.since) return
  // A replayed gateway event must not overwrite later manual changes.
  if (
    !db.run(
      'INSERT INTO arrivals VALUES(?,?,?) ON CONFLICT(guild,user) DO UPDATE SET joined=excluded.joined WHERE arrivals.joined<excluded.joined',
      g.id,
      m.id,
      m.joinedTimestamp,
    ).changes
  )
    return
  const log = (label, err) =>
    db.audit(g.id, null, 'bot', label, m.id + (err ? ' · ' + friendly(err) : ''))
  if (s.template) {
    try {
      check(
        m.manageable && g.members.me.permissions.has('ManageNicknames'),
        'Takma Adları Yönet iznini ve bot rol sırasını kontrol edin.',
      )
      const name = nickname(s.template, m.user)
      if (m.nickname !== name) await m.setNickname(name, 'Yeni üye isim şablonu')
      log('Takma ad uygulandı')
    } catch (err) {
      log('Takma ad uygulanamadı', err)
    }
  }
  for (const id of s.roles) {
    try {
      validateRole(db, g, id)
      if (!m.roles.cache.has(id)) await m.roles.add(id, 'Yeni üye rolü')
      log('Üyelik rolü uygulandı · ' + id)
    } catch (err) {
      log('Rol verilemedi · ' + id, err)
    }
  }
}
