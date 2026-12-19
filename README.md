# JW Rust Bot

Türkçe Discord yönetimi, klan başvuruları, çekilişler, Wipe React ve süreli davet yarışmaları. discord.js 14 ve TypeScript kullanır. Node.js 20.12+ (20.x) veya 22+ gerekir. Testler Node.js 26.8.1 ile çalıştırıldı. SQLite için better-sqlite3, Node.js 20 için uyumlu 12.9 sürümü kullanılır. Yeni Node.js sürümlerinde yerel modül yüklenemezse yerleşik SQLite kullanılabilir.

## Kurulum

1. [Discord Developer Portal](https://discord.com/developers/applications) üzerinden uygulamayı açın. Bot sayfasında **Server Members Intent** ve **Message Content Intent** seçeneklerini etkinleştirin. Bot `Guilds`, `GuildMembers`, `GuildInvites`, `GuildMessages` ve `MessageContent` intent'lerini kullanır. Ticket konuşmasını okuyabilmek için mesaj içeriği erişimi gerekir. [Gateway belgeleri](https://docs.discord.com/developers/events/gateway)
2. Uygulamayı `bot` ve `applications.commands` kapsamları ile sunucuya kurun. İlk denemeyi özel bir test sunucusunda yapın.
3. VDS üzerinde sistem genelinde Node.js 24 LTS ve npm kurun. `node -v` ve `npm -v` ile doğrulayın. Projeyi ZIP olarak çıkarın veya `git clone https://github.com/auenteusscriptt/jw-rust-bot.git` çalıştırın.

**Mevcut botu taşıyorsanız** eski botu durdurun. Eski sunucudaki `.env` dosyasını ve `data/` klasörünü varsa WAL dosyalarıyla birlikte yedekleyip yeni proje klasörüne özel olarak aktarın. Kendi DB_PATH değerinizi kullanıyorsanız o konumdaki dosyaları taşıyın ve yeni yolu ayarlayın. Aynı veritabanına yalnızca bir bot süreci bağlayın. Kaynak arşivinde ve GitHub deposunda gerçek ayarlar ve üye kayıtları bulunmaz.

| Değişken | Kullanımı |
| --- | --- |
| `DISCORD_BOT_TOKEN` | Bot tokeni. Önceki `DISCORD_TOKEN` değeri de desteklenir. Tokeni yalnız VDS üzerindeki `.env` dosyasında veya süreç ortamında tutun. |
| `BOT_OWNER_ID` | İsteğe bağlı tek Discord kullanıcı kimliği. Bot durumunu yönetme yetkisini bu kişiye verir. |
| `COMMAND_GUILD_ID` | Çoklu sunucu kullanımında boş bırakın. Doldurursanız ilk altı komut test sunucusuna kaydedilir. Ticket, çekiliş ve durum komutları her sunucuya ayrıca kaydedilir. |
| `DB_PATH` | Varsayılan `./data/rust.sqlite`. Kalıcı yerel disk kullanın. |

### Node.js 24 kullanan VDS panelleri

Arşivi panelin ana dizinine çıkarın. `index.js`, `package.json`, `.env` ve `src/` aynı dizinde olmalı. Ana dosyayı `index.js` olarak seçin. Panel paketleri otomatik kurmuyorsa `npm ci --omit=dev` çalıştırın. Botu panelden başlatın.

Depo ve VDS arşivi derlenmiş `src/built/` dosyalarını içerir. Panelde derleme gerekmez. Geliştirme sırasında TypeScript dosyalarını değiştirdiğinizde `npm ci --include=dev` ve `npm test` çalıştırıp güncellenen `src/built/` dosyalarını da Git'e ekleyin.

### Windows VDS

1. Proje dizinindeki **kurulum.cmd** dosyasını çalıştırın. Bağımlılıklar kurulur, TypeScript derlenir ve eksikse `.env` oluşturulur. Mevcut ayarlar korunur.
2. `.env` dosyasını düzenleyin. **baslat.cmd** ile botu açın. Pencere kapatılırsa bot durur.
3. Oturum kapandıktan ve VDS yeniden başlatıldıktan sonra da çalışması için Windows Görev Zamanlayıcı'da ayrı bir görev oluşturabilirsiniz. Tetikleyici olarak sistem başlangıcını, program olarak `node.exe` tam yolunu, bağımsız değişken olarak çift tırnak içinde `index.js` tam yolunu girin. Oturum açık olmasa da çalıştırın, süre sınırını kaldırın ve ikinci örneğin açılmasını engelleyin. Görev çalışırken elle başlatmayın.

### Linux VDS (systemd)

Aşağıdaki örnek Debian veya Ubuntu, sistem genelinde kurulu Node.js ve varsayılan veri dizinini kullanır. Yeni kurulumda servis hesabını ve dizini bir kez oluşturun.

```bash
sudo useradd --system --user-group --home-dir /opt/jw-rust-bot --shell /usr/sbin/nologin jwrust
sudo install -d -o jwrust -g jwrust /opt/jw-rust-bot
sudo -u jwrust git clone https://github.com/auenteusscriptt/jw-rust-bot.git /opt/jw-rust-bot
cd /opt/jw-rust-bot
sudo -u jwrust mkdir -p data
sudo -u jwrust npm ci --include=dev
sudo -u jwrust npm run build
sudo -u jwrust cp -n .env.example .env
sudo chmod 600 .env
sudo -u jwrust nano .env
```

Taşınan verileri ilk çalıştırmadan önce yerleştirin. `.env` ve `data/` dosyalarının sahibi jwrust olmalı. Özel veritabanı yolu kullanıyorsanız servis dosyasındaki ReadWritePaths değerini de güncelleyin.

```bash
sudo install -m 644 deploy/jw-rust-bot.service /etc/systemd/system/jw-rust-bot.service
sudo systemctl daemon-reload
sudo systemctl enable --now jw-rust-bot
sudo systemctl status jw-rust-bot
sudo journalctl -u jw-rust-bot -n 50 --no-pager
```

### Elle çalıştırma ve kontrol

Proje kökünde `npm ci --include=dev`, `npm run build` ve `npm start` çalıştırın. `npm test` TypeScript'i derler ve yerel testleri çalıştırır. Bot açılışta SQLite şemasını otomatik günceller ve eksik komutları kaydeder. Konsolda `6/6 komut doğrulandı`, sunucu başına `ticket-ayar, ticket-panel, cekilis, durum hazır` ve `Rust yönetimi hazır` satırlarını kontrol edin. `npm run register` yalnızca komutları kaydeder ve kapanır.

### Discord izinleri

| İşlev | İzin |
| --- | --- |
| Ticket | Kanalları Yönet, Kanalı Görüntüle, Mesaj Gönder, Bağlantı Yerleştir, Dosya Ekle, Mesaj Geçmişini Oku ve yetkililere kanal izni tanımlamak için Mesajları Yönet. Ticket için Rolleri Yönet gerekmez. Bot rolü yetkili rollerinin üstünde olmalıdır. |
| Çekiliş | Kanalı Görüntüle, Mesaj Gönder, Bağlantı Yerleştir ve Mesaj Geçmişini Oku |
| Duyuru, tablo, sonuç ve log kanalları | Kanalları Görüntüle, Mesaj Gönder, Mesaj Geçmişini Oku |
| Kişisel yarışma bağlantıları | Duyuru kanalında Davet Oluştur |
| Davet kullanım sayıları | Sunucuyu Yönet. [Discord sunucu API'si](https://docs.discord.com/developers/resources/guild#get-guild-invites) |
| Otomatik rol ödülü | Rolleri Yönet. Botun rolü ödül rolünün üstünde olmalı. |
| Rol etiketleri | Etiketlenebilir roller önerilir. Diğer roller için bot ve işlemi yapan yönetici ilgili kanalda tüm rolleri etiketleme iznine sahip olmalı. |
| Komut kullanan üyeler | Uygulama Komutlarını Kullan |

Bota Administrator vermek gerekmez. Metin ve duyuru kanalları desteklenir. Log kanalını yetkililere özel tutun. Discord istemcisi arka planı ve düğme renklerini belirler. Bot [Components V2](https://docs.discord.com/developers/components/reference) kapsayıcıları, metin, ayırıcı, görsel, düğme, seçim ve formları kullanır.

## Kullanım

**`/panel`** ile başlayın. Sunucu sahibi ve Administrator üyeler tam yetkilidir. Genel Ayarlar bölümünde önce yetki alanını, sonra rol listesini seçin. Liste tümüyle değiştirilir. Boş seçim o alandaki rol yetkilerini kaldırır. Tam yönetim atamaları diğer tüm yetkileri verebildiği için yalnızca güvenilir rollere açın.

Sekiz alan bulunur. Tam yönetim, Wipe yönetimi, davet yönetimi, ödül yönetimi, log görüntüleme, mazeret görüntüleme, şüpheli davet inceleme ve istatistik görüntüleme. Modül yöneticileri kendi modüllerini yönetir. Mazeret ve genel log erişimi ayrıca kontrol edilir. Yarışma yöneticileri kendi yarışmalarının ödülleri ve davetleri üzerinde işlem yapabilir. Otomatik rol ödülü tanımlama ve bu ödülle yayın yapma sunucu sahibine veya Administrator üyeye ayrılmıştır.

Tarihleri `20.12.2026 18.00` biçiminde, İstanbul saatine göre girin. Discord zaman damgaları görüntüleyenin yerel saatine uyarlanır. Taslaklar anında kaydedilir. Özel panelin süresi dolarsa `/panel` üzerinden kayıtlı etkinliği seçin.

### Klana katılım

Sunucuyu Yönet yetkisiyle önce `/ticket-ayar` çalıştırın. Panel metin kanalını, özel kanalların kategorisini, 1–5 yetkili rolünü ve isteğe bağlı özel log kanalını seçin. Kaydetme yanıtındaki rol menüsüyle listeyi 10 role kadar genişletebilirsiniz. `/ticket-panel` başvuru mesajını seçtiğiniz kanala gönderir. Ayarları değiştirdiğinizde mevcut kanalların Discord izinlerini de gözden geçirin.

Başvuran formu doldurduktan sonra ona ve yetkili rollere özel kanal açılır. Discord yöneticileri de bu kanalı görebilir. Bir üye aynı sunucuda tek açık başvuruya sahip olabilir. Açan, yetkili rolü olanlar ve Administrator üyeler kapatabilir. Son 1000 mesaj sınırına ilk karşılama mesajı da dahildir. Kapanışta JSON kayıt SQLite içine yazılır. Özel log kanalı varsa HTML raporu oraya gönderilir. Kanal beş saniye sonra silinir. Elle silinen kanallarda konuşma kaydı oluşturulmaz.

**Gizlilik** Başvurular yaş ve Steam profili gibi bilgiler içerir. Log kanalını yalnız başvuru yetkililerine açın, başvuranlara saklama politikanızı bildirin ve veritabanı erişimini sınırlayın. Ticket kayıtlarının otomatik silinme süresi yoktur. Ekler URL olarak saklanır ve bağlantılar sonradan geçersiz olabilir.

### Çekiliş

Sunucuyu Yönet yetkisiyle örneğin `/cekilis odul:VIP dakika:60 kazanan:2` çalıştırın. Kanal ve katılım rolü isteğe bağlıdır. Varsayılan kanal komutun çalıştırıldığı metin kanalıdır. Katılımcılar Katıl ve Ayrıl düğmelerini kullanır. Bitişte hâlâ sunucuda olan ve gerekiyorsa rolü taşıyan kişiler arasından tekrarsız 1–20 kazanan seçilir. Aday azsa uygun kişi sayısı kadar kazanan çıkar. Ödül teslimi yöneticidedir.

Duyurudaki Yönet düğmesi erken bitirme, iptal ve yeniden çekim işlemlerini onaya sunar. Yeniden çekim önceki turun kazananlarını hariç tutar. /panel içindeki Çekilişler düğmesi kayıtları listeler. Bot kapalıyken süresi biten çekilişler tekrar açıldığında sonuçlanır.

### Bot durumu

`/durum` veya /panel içindeki Bot durumu düğmesiyle çevrimiçi, boşta, rahatsız etmeyin veya görünmez durumunu seçin. Etkinlik türünü ve metni düzenleyin. Etkinliği kaldır düğmesi metni temizler. Bu ayar bütün sunucular için ortaktır ve yeniden başlatmada korunur. Varsayılan yetkili uygulama sahibi veya uygulama takımının sahibidir. BOT_OWNER_ID tanımlandığında bu kimlik önceliklidir.

### Yeni üye ayarları

Sunucu sahibi ve Administrator üyeler komutlarla veya genel ayarlar üzerinden yönetir. Her iki özellik de ilk kurulumda kapalıdır. Yalnızca yeni katılan insan üyelere uygulanır. Üyelik taraması varsa bot tamamlanmasını bekler. Kapatmak geçmiş işlemleri geri almaz.

- /otorol ile 1–10 üyelik rolü seçin. Botun Rolleri Yönet izni olmalı. Yönetim yetkili veya yönetilen roller seçilemez.
- /otoisim ile sabit bir isim veya JW | {isim} gibi bir şablon kaydedin. {isim} görünen adı, {kullanici} kullanıcı adını, {id} Discord kimliğini kullanır. Takma ad sunucuya özeldir. 32 karakteri geçen sonuç kısaltılır. Botun Takma Adları Yönet izni olmalı.
- Botun en yüksek rolünü ilgili üyeler ve verilecek rollerin üstüne taşıyın. Hatalar Sistem Logları ekranında listelenir.

### Wipe

Görünüm ekranından bağlantı verin veya Görsel yükle ile ayrı ayrı banner ve logo ekleyin. PNG, JPEG ve WebP desteklenir. Her biri en fazla 4 MB olabilir. Dosya Ekle izni gereklidir. Bağlantı alanına tek bir tire yazarak ilgili görseli kaldırabilirsiniz. Tarihlerde nokta, eğik çizgi ve kısa çizgi, saatlerde nokta ve iki nokta kullanılabilir.

- `/wipereact` ile temel bilgiler, tarih, tür ve kanalı ayarlayın. Katılım için hedef rolleri, bildirimlerde etiketlenecek rolleri ve hatırlatma grubunu ayrı seçebilirsiniz. Önizleme herkese açık mesaj göndermez.
- Temel Bilgiler ekranında bir veya daha fazla katılım rolü seçin. Yayında bu rollerin insan üyeleri bir kez sayılır. Grubu güncellemek için rolleri yeniden seçin. Yeni etkinliklerde varsayılan hatırlatma wipe başlangıcından bir saat önce henüz yanıt vermemiş ve hâlâ rolü olan üyelere gider. İlk duyuru etiketleri ayrı ve isteğe bağlıdır. Yanıtları erken kapat alanı boşsa wipe başlangıcında yanıtlar kapanır.
- Her oyuncunun tek güncel yanıtı vardır. Geç kalma ve gelememe için sebep, geç kalma için ayrıca saat zorunludur. Formu kapatmak yanıtı değiştirmez. İlerleme yalnızca “Geliyorum” sayısını hedefe böler. Geçmişteki oran, kesin beyan sayısını yanıt verenler ve hedef gruptaki yanıtsızların toplamına böler. Oyun içi katılım doğrulanmaz.
- Bildirim zamanları başlangıçtan 24, 12, 6, 3, 1 saat ve 30 dakika önce veya başlangıç anıdır. Zaman seçilmezse gönderim yapılmaz. Kanal hatırlatmaları kullanıcıları 40 kişilik gruplarla etiketler. Süresi dolan yanıtlar kilitlenir. Yeniden açmak için gerekirse önce tarihi ileri alın.
- `/wipegecmis` ile etkinlik, kullanıcı, mazeret sıklığı ve CSV raporlarına erişin. CSV, değişiklik geçmişini içerir. Özel mazeretler yalnızca ilgili yetkiyle gösterilir. Kanal loglarında sebep ve not daima gizlidir. DM alıcısının yetkisi gönderim sırasında yeniden kontrol edilir.
- Saklama süresi varsayılan 30 gün, seçenekler 1–365 gündür. Saatlik temizleme sebep, varış ve not alanlarını kaldırır. Daha önce teslim edilen DM, dışa aktarılan dosyalar veya yedekler bu temizliğin dışındadır. SQLite dosyası şifrelenmez. Disk erişimini kısıtlayın.

### Davet yarışması

- `/inviteevent` ile başlangıç, bitiş, genel ödül, duyuru ve log kanalını tanımlayın. Liderlik ve sonuç kanalları seçilmezse duyuru kanalı kullanılır. Gelecek başlangıç planlanır. Çakışan tarih aralıkları reddedilir. Duraklatılmış yarışma aralığı da rezerve eder.
- Katılımcı **Davet Oluştur** ile kendine atanmış bağlantıyı alır. En fazla yedi günlük bağlantı süresi dolduğunda veya bağlantı silindiğinde aynı düğme yenisini oluşturur. Bağlantı etkinlik sonrasında Discord'da süresi dolana kadar çalışabilir. Bitişten sonra yeni puan kazandırmaz.
- [Discord üye katılım olayı](https://docs.discord.com/developers/events/gateway-events#guild-member-add) kullanılan davet kodunu bildirmez. Kaynak, yalnızca tek giriş ve atanmış tek bağlantıda bir kullanım artışı eşleştiğinde çıkarılır. Bu bir sayaç çıkarımıdır. Eş zamanlı girişler, özel URL, silinmiş kod, bağlantı kesintisi veya tutarsız sayaçlar belirsiz sayılır. Kaynağı olmayan davet otomatik puan almaz. Çevrimdışı dönemde hiç alınmamış olaylar geriye dönük üretilemez.
- Hesap yaşı gün, üyelik süresi dakika cinsindendir. Örneğin 1 saat için 60, 3 gün için 4320, 7 gün için 10080 girin. Varsayılan 7 günlük hesap, 1440 dakika üyelik ve dakikada 5 giriş inceleme eşiğidir. Yoğunluk eşiğini 0 yapmak bu incelemeyi kapatır. Bot, tekrar giriş, kendini davet, kara liste ve önceki üyelik kontrolleri sürer. IP veya cihaz verisi toplanmaz.
- Şüpheli kayıtlar karar bekler. İnceleme onayı süre şartını kaldırmaz. Kararlar, puan değişiklikleri ve diskalifiye için gerekçe girin. Bitişte eksik süreli davetler varsayılan olarak elenir. Bekleme seçildiyse doğrulama tamamlanana kadar sonuçlar açıklanmaz. Puan hesabı geçerli davetler ile manuel düzeltmelerin toplamıdır ve sıfırın altına inmez. Eşitlikte son geçerli davet veya puan düzeltmesi daha erken olan öndedir. Alternatif kural yarışmaya ilk katılımı kullanır. Aynı milisaniyede kullanıcı kimliği belirleyicidir.
- Genel ödül, dereceye özel ödül tanımlanmamışsa uygulanır. Ödül Yönetimi alanından dereceye özel para, rol, VIP, oyun içi, Steam veya özel ödül ekleyin. Discord rolü için Geliştirici Modu ile rol kimliğini kopyalayın. Bot yalnızca uygun Discord rollerini otomatik verir. Diğer ödüllerin teslimini yönetici takip eder.
- Varsayılan olarak kazananlar yönetici onayı bekler. Ödül Yönetimi üzerinden önizleyin ve onaylayın. Sonuç mesajı ve kazanan DM'sindeki talep düğmesi aynı kaydı kullanır. Arşivlenmiş yarışmada talepler ve teslim durumları yönetilebilir. İletişim hataları sistem loglarına yazılır.

## İşletim ve güncelleme

Botu durdurun. `data` klasörünü ve varsa `-wal` ve `-shm` dosyalarını birlikte yedekleyin. Yeni kodla `npm ci --include=dev` ve `npm test` çalıştırın. Ardından botu ilk kurulumda seçtiğiniz yöntemle başlatın. Linux servisinde `sudo systemctl restart jw-rust-bot` kullanın. Yedekten dönmek için önce botu durdurup önceki kod ve veritabanı sürümünü birlikte geri yükleyin.

Zamanlayıcı yaklaşık üç saniyede bir kontrol eder. Davet tablosu değişiklikleri 10–3600 saniyelik ayarlanabilir aralıkta gruplanır. Discord REST hız sınırlarını discord.js yönetir. Zamanlayıcı hatası ardından ilgili etkinlik 30 saniye bekler. Silinen mesaj bir sonraki güncellemede yeniden oluşturulur. Silinen kanalın yerine düzenleme ekranında yeni kanal seçin.

Bildirimler gönderim öncesinde benzersiz anahtarla kaydedilir. Kesinti sırasında durumu bilinmeyen gönderimler yinelenmez. Başarısız veya belirsiz teslimleri Sistem Logları ekranında inceleyin. Tekrarı önleyen bu yöntem tüm iletilerin ulaşacağı garantisini vermez. Büyük sunucularda üye sayfalarını alma veya toplu DM gönderme aynı sunucudaki diğer işlemleri geciktirebilir.

### Dosyalar ve veritabanı

| Dosya | Sorumluluk |
| --- | --- |
| `src/features/*.ts`, `src/built/*.js` | Ticket, çekiliş ve bot durumu kaynakları ile derlenmiş çıktılar |
| `src/main.js` | Gateway, başlangıç ve komut kaydı |
| `src/db.js`, `migrations/001.sql – 004.sql` | SQLite WAL, transaction, şema sürümü ve indeksler |
| `src/domain.js`, `src/contest.js` | Yetki, beyan, saklama, doğrulama, puan, sonuçlar |
| `src/editor.js`, `src/ui.js`, `src/views.js` | Türkçe Discord görünümleri, formlar ve CSV |
| `src/interactions.js` | Komut, düğme, modal ve seçim yönlendirmesi |
| `src/discord.js`, `src/scheduler.js` | Discord I/O, bildirim, zamanlama ve kurtarma |
| `test/system.test.js` | Yerel senaryo testleri |
| `package.json`, `package-lock.json`, `.env.example`, `.gitignore` | Bağımlılıklar, betikler ve yerel yapılandırma |

Şema 24 tablo içerir. 004.sql ile ticket_settings, tickets, giveaways, giveaway_entries ve bot_presence eklendi. Otomatik üyelik ayarları onboarding, son girişler arrivals ve dosyalar artwork tablosundadır. `guilds` ve `permissions` sunucu ayarlarını, `events` iki etkinlik türünü ve JSON ayarlarını tutar. `audience`, `responses`, `history` ve `jobs` hedef grubu, yanıtları ve hatırlatmaları saklar. `contestants`, `links`, `snapshots`, `records` ve `adjustments` yarışmayı izler. Doğrulama kuyruğu `records.status` ve `due` ile çalışır. `rewards` ile `winners` ödülleri ve `claimed` talep tarihini tutar. `audit` ve `notifications` işlem ve teslim geçmişidir.

### Canlı kabul kontrolü

Yerel testler gerçek SQLite ile çalışır. Discord servisi çağrıları testlerde taklit edilir. Canlıya geçmeden test sunucusunda yönetici ve normal hesapla özel panel görünürlüğünü, rol izinlerini, butonları, gerçek davet sayaçlarını, kapalı DM davranışını ve zararsız bir test rolünün teslimini kontrol edin. Komut kaydını, yeniden başlatmadan sonra eski panelin çalışmasını ve kanal silinmesi sonrasında kurtarmayı doğrulayın.
