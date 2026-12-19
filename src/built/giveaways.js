import { randomInt } from 'node:crypto';
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, escapeMarkdown, } from 'discord.js';
const mentionless = { parse: [] };
const button = (action, id, label, style = ButtonStyle.Secondary) => new ButtonBuilder()
    .setCustomId('draw:' + action + ':' + id)
    .setLabel(label)
    .setStyle(style);
const row = (...items) => new ActionRowBuilder().addComponents(items);
const count = (db, id) => db.get('SELECT count(*) n FROM giveaway_entries WHERE giveaway=?', id).n;
const find = (db, guild, id) => db.get('SELECT * FROM giveaways WHERE guild=? AND id=?', guild, id);
const winners = (list) => list.map((u) => '<@' + u + '>').join(' · ') || 'Uygun katılımcı yok.';
export function sample(pool, amount) {
    const users = [...new Set(pool)];
    const result = [];
    while (users.length && result.length < amount)
        result.push(users.splice(randomInt(users.length), 1)[0]);
    return result;
}
function card(db, d) {
    const open = d.state === 'active';
    const info = open
        ? 'Katılmak için aşağıdaki düğmeyi kullan.'
        : d.state === 'cancelled'
            ? 'İptal edildi.'
            : '**Kazananlar**\n' + winners(JSON.parse(d.winners));
    return {
        allowedMentions: mentionless,
        embeds: [
            {
                color: open ? 0x9fdcff : 0x536b89,
                title: 'Çekiliş · ' + escapeMarkdown(d.prize).slice(0, 220),
                description: `**${count(db, d.id)}** katılımcı  ·  **${d.amount}** kazanan\nBitiş  ·  <t:${Math.floor(d.ends / 1000)}:F>${d.role ? '\nGerekli rol  ·  <@&' + d.role + '>' : ''}\n\n${info}`,
                footer: { text: 'JW Rust  /  #' + d.id },
            },
        ],
        components: [
            row(...(open
                ? [button('join', d.id, 'Katıl', ButtonStyle.Primary), button('leave', d.id, 'Ayrıl')]
                : []), button('admin', d.id, 'Yönet')),
        ],
    };
}
async function channel(g, id) {
    const ch = await g.channels.fetch(id);
    if (ch?.type !== ChannelType.GuildText)
        throw Error('Kanal bulunamadı');
    return ch;
}
async function finish(db, g, d, actor, reroll = false) {
    const previous = JSON.parse(d.winners);
    const pool = [];
    let after = '0';
    const entries = new Set(db.all('SELECT user FROM giveaway_entries WHERE giveaway=?', d.id).map((r) => r.user));
    while (entries.size) {
        const members = await g.members.list({ after, limit: 1000 });
        for (const m of members.values()) {
            if (!entries.delete(m.id) || m.user.bot || previous.includes(m.id))
                continue;
            if (!d.role || m.roles.cache.has(d.role))
                pool.push(m.id);
        }
        if (members.size < 1000)
            break;
        after = members.last().id;
    }
    if (reroll && !pool.length)
        return false;
    const selected = sample(pool, d.amount);
    const changed = db.run("UPDATE giveaways SET state='done',ends=min(ends,?),winners=?,dirty=dirty+1,round=round+1,announced=0 WHERE id=? AND state=? AND round=?", Date.now(), JSON.stringify(selected), d.id, d.state, d.round);
    if (changed.changes)
        db.audit(g.id, null, actor, reroll ? 'Tekrar çekildi' : 'Çekiliş tamamlandı', '#' + d.id + ' ' + selected.join(' '));
    return !!changed.changes;
}
async function update(db, g, d) {
    const ch = await channel(g, d.channel);
    if (d.dirty) {
        try {
            if (!d.message)
                throw { code: 10008 };
            await ch.messages.edit(d.message, card(db, d));
        }
        catch (err) {
            if (err.code !== 10008)
                throw err;
            const msg = await ch.send({ ...card(db, d), nonce: 'giveaway-' + d.id, enforceNonce: true });
            db.run('UPDATE giveaways SET message=? WHERE id=?', msg.id, d.id);
        }
        db.run('UPDATE giveaways SET dirty=0 WHERE id=? AND dirty=?', d.id, d.dirty);
    }
    if (d.state === 'done' && !d.announced) {
        const ids = JSON.parse(d.winners);
        await ch.send({
            content: `Çekiliş #${d.id} · ${escapeMarkdown(d.prize)}\n${winners(ids)}`,
            allowedMentions: { parse: [], users: ids },
            nonce: 'result-' + d.id + '-' + d.round,
            enforceNonce: true,
        });
        db.run('UPDATE giveaways SET announced=1 WHERE id=? AND round=?', d.id, d.round);
    }
}
const busy = new Set();
const backoff = new Map();
export function tickDraws(db, client) {
    for (const r of db.all("SELECT id,guild FROM giveaways WHERE dirty>0 OR (state='active' AND ends<=?) OR (state='done' AND announced=0)", Date.now())) {
        const g = client.guilds.cache.get(r.guild);
        if (!g?.available || busy.has(r.id) || (backoff.get(r.id) || 0) > Date.now())
            continue;
        busy.add(r.id);
        db.serial('draw:' + r.id, async () => {
            const d = find(db, g.id, r.id);
            if (d.state === 'active' && d.ends <= Date.now())
                await finish(db, g, d, 'bot');
            await update(db, g, find(db, g.id, r.id));
            backoff.delete(r.id);
        })
            .catch(() => {
            backoff.set(r.id, Date.now() + 60000);
            db.audit(g.id, null, 'bot', 'Çekiliş güncellenemedi', '#' + r.id);
        })
            .finally(() => busy.delete(r.id));
    }
}
export async function giveaway(db, i, action) {
    const g = i.guild, u = i.user.id;
    const [, op, raw, version] = action.split(':');
    const admin = i.memberPermissions.has('ManageGuild');
    if (!admin && !['join', 'leave'].includes(op))
        return i.reply({ flags: 64, content: 'Sunucuyu Yönet yetkisi gerekiyor.' });
    await i.deferReply({ flags: 64 });
    if (i.isChatInputCommand() && i.commandName === 'cekilis') {
        const prize = i.options.getString('odul', true).trim(), minutes = i.options.getInteger('dakika', true), amount = i.options.getInteger('kazanan') || 1, role = i.options.getRole('rol')?.id || null;
        const dest = i.options.getChannel('kanal')?.id || i.channelId;
        if (!prize || minutes < 1 || minutes > 525600 || amount < 1 || amount > 20)
            return i.editReply('Ödül, süre veya kazanan sayısı geçersiz.');
        const ch = await channel(g, dest);
        if (!ch.permissionsFor(i.member)?.has(['ViewChannel', 'SendMessages']) ||
            !ch
                .permissionsFor(g.members.me)
                ?.has(['ViewChannel', 'SendMessages', 'EmbedLinks', 'ReadMessageHistory']))
            return i.editReply('Kanal izinlerini kontrol edin. Bot mesaj gönderebilmeli, bağlantı yerleştirebilmeli ve geçmişi okuyabilmeli.');
        const id = Number(db.run('INSERT INTO giveaways(guild,channel,owner,prize,ends,amount,role) VALUES(?,?,?,?,?,?,?)', g.id, dest, u, prize, Date.now() + minutes * 60000, amount, role).lastInsertRowid);
        await db.serial('draw:' + id, async () => {
            try {
                await update(db, g, find(db, g.id, id));
            }
            catch (err) {
                db.run("UPDATE giveaways SET state='cancelled',dirty=0 WHERE id=? AND message IS NULL", id);
                throw err;
            }
        });
        db.audit(g.id, null, u, 'Çekiliş oluşturuldu', '#' + id);
        return i.editReply(`Çekiliş #${id} yayımlandı. <#${dest}>`);
    }
    if (op === 'list') {
        const page = Math.max(0, Number(raw) || 0);
        const rows = db.all('SELECT * FROM giveaways WHERE guild=? ORDER BY id DESC LIMIT 6 OFFSET ?', g.id, page * 5);
        const nav = [];
        if (page)
            nav.push(button('list', page - 1, 'Önceki'));
        if (rows.length > 5)
            nav.push(button('list', page + 1, 'Sonraki'));
        const items = rows
            .slice(0, 5)
            .map((d) => `[#${d.id}](https://discord.com/channels/${g.id}/${d.channel}/${d.message}) · ${escapeMarkdown(d.prize).slice(0, 110)} · ${d.state === 'active' ? 'Aktif' : d.state === 'done' ? 'Bitti' : 'İptal'}`);
        return i.editReply({
            content: '**Çekilişler**\n' +
                (items.join('\n') || 'Henüz çekiliş yok.') +
                '\nYeni çekiliş için /cekilis komutunu kullan.',
            components: nav.length ? [row(...nav)] : [],
            allowedMentions: mentionless,
        });
    }
    return db.serial('draw:' + raw, async () => {
        const d = find(db, g.id, Number(raw));
        if (!d)
            return i.editReply('Çekiliş bulunamadı.');
        const active = d.state === 'active' && d.ends > Date.now();
        if (op === 'join' || op === 'leave') {
            if (!active)
                return i.editReply('Çekiliş sona erdi.');
            if (op === 'join' && (i.user.bot || (d.role && !i.member.roles.cache.has(d.role))))
                return i.editReply('Katılım rolü gerekiyor.');
            const changed = db.run(op === 'join'
                ? 'INSERT OR IGNORE INTO giveaway_entries VALUES(?,?)'
                : 'DELETE FROM giveaway_entries WHERE giveaway=? AND user=?', d.id, u);
            if (!changed.changes)
                return i.editReply(op === 'join' ? 'Zaten katıldın.' : 'Katılımın bulunmuyor.');
            db.run('UPDATE giveaways SET dirty=dirty+1 WHERE id=?', d.id);
            return i.editReply(op === 'join' ? 'Çekilişe katıldın.' : 'Çekilişten ayrıldın.');
        }
        if (op === 'admin') {
            const controls = active
                ? [button('finish', d.id, 'Şimdi bitir'), button('cancel', d.id, 'İptal et', ButtonStyle.Danger)]
                : d.state === 'done' && d.announced
                    ? [button('reroll', d.id, 'Yeniden çek')]
                    : [];
            return i.editReply({
                content: `**Çekiliş #${d.id}** · ${count(db, d.id)} katılımcı\n${active ? 'Yönetim işlemleri' : d.state === 'cancelled' ? 'İptal edildi.' : d.announced ? 'Önceki turun kazananları yeniden çekime alınmaz.' : 'Sonuçlar hazırlanıyor.'}`,
                components: controls.length ? [row(...controls)] : [],
            });
        }
        const [verb, confirm] = op.split('-');
        if (!(active
            ? ['finish', 'cancel'].includes(verb)
            : d.state === 'done' && d.announced && verb === 'reroll'))
            return i.editReply('Bu işlem artık geçerli değil.');
        if (!confirm)
            return i.editReply({
                content: `Çekiliş #${d.id} için ${verb === 'finish' ? 'erken bitirmeyi' : verb === 'cancel' ? 'iptali' : 'yeniden çekimi'} onaylıyor musun?`,
                components: [
                    row(new ButtonBuilder()
                        .setCustomId(`draw:${verb}-yes:${d.id}:${d.round}`)
                        .setLabel('Onayla')
                        .setStyle(ButtonStyle.Danger)),
                ],
            });
        if (Number(version) !== d.round)
            return i.editReply('Bu onay eskidi.');
        if (verb === 'cancel') {
            db.run("UPDATE giveaways SET state='cancelled',dirty=dirty+1 WHERE id=?", d.id);
            db.audit(g.id, null, u, 'Çekiliş iptali', '#' + d.id);
        }
        else if (!(await finish(db, g, d, u, verb === 'reroll')))
            return i.editReply('Yeni kazanan seçilemedi.');
        return i.editReply('İşlem kaydedildi.');
    });
}
