# Don't Click Same — Hata inceleme raporu

Tarih: 3 Aralık 2026. İncelenen başlangıç commit'i: `b530d0b`.

Kapsam: backend oda/tur yaşam döngüsü, frontend ekran geçişleri, bağlantı yönetimi ve depo kurulumu. İlk incelemedeki hata 1–9 düzeltildi. Hata 7–8 için yerel frontend/backend üzerinde 11 Chromium senaryosu ve oda girişi yaşam döngüsü için sahte zamanlayıcılarla 14 kontrol geçti; canlı servis test edilmedi. Önceki hata 3–7 düzeltmeleri `0047604` (`Fix room lifecycle and reconnect recovery`) ile yerel commit'e alındı; hata 8–9 değişiklikleri çalışma alanında hazırdır. Hata 9 kapsamında bağımlılık dosyalarının Git indeksinden kaldırılması stage edilmiştir.

## Bulgular

### 1. Düzeltildi — Arena başlangıç oda bilgisini alamıyor

3 Aralık 2026 güncellemesi: Backend `game_started` yüküne `sanitizeRoom(room)` ekler. GameContainer bu anlık görüntüyü saklayıp `initialRoom` prop'u ile Arena'ya aktarır. Arena oda, tur ve toplam tur durumunu ilk render'da bu veriden oluşturur. Erken gelen `player_locked` olayında null oda kontrolü de eklendi. Böylece başlangıç için ek `room_state_update` beklenmez. Backend olay yükü betikle doğrulandı. Frontend build ve gerçek tarayıcıda lobi–arena geçişi de daha sonra hata 7 çalışmasında geçti. Aşağıdaki açıklama düzeltmeden önceki davranıştır.

- Konum: `frontend/src/components/ArenaApp.jsx:30`, `:69`, `:159`, `:215`; `frontend/src/components/GameContainer.jsx:44`; `backend/gameLogic.js:166`.
- Tetikleyici: İki oyuncu normal şekilde oyunu başlatır. Lobby kaldırılır ve oda bilgisi prop olarak aktarılmadan Arena oluşturulur.
- Etki: Arena `room=null` ile başlar. Backend başlangıçta yalnızca `game_started`, `pre_round_started`, `round_started` yollar; bir oda anlık görüntüsü yollamaz. Pre-round işleyicisi null oda bilgisini değiştirmez; ekran “warmingUp” durumunda kalabilir. Klavyeden seçim yapıldığında `player_locked` işleyicisi null değerin `players` alanını okumaya çalışır. İlk tur sonunda gelen oyuncu listesi de oda kimliği/host bilgisini tamamlamaz.
- Kanıt: Yeniden üretme betiği, başlangıçta `room_state_update` olmadığını doğruladı. Frontend etkisi kaynak kod incelemesine dayanır.
- Öneri: Oda bilgisini GameContainer'da tutup Arena'ya aktar veya arena açıldığında tam oda/tur durumunu iste.

### 2. Düzeltildi — Aynı oyun birden fazla kez başlatılabiliyor

3 Aralık 2026 güncellemesi: `start_game` artık oyun devam ediyorsa veya oda lobi/bitiş durumunda değilse işlem yapmadan döner. Kontrol puan sıfırlamadan ve zamanlayıcı oluşturmadan önce yapılır. Başlangıç, hazırlık, aktif tur ve sonuç aşamalarının her birinde 10 tekrar gönderilerek yeni olay/zamanlayıcı oluşmadığı, puanların ve tur ayarlarının korunduğu ve sonraki turun normal ilerlediği doğrulandı. Bitmiş oyunların yeniden başlatılma davranışı korunur; eski temizlik zamanlayıcısına karşı koruma hata 6 kapsamında eklendi. Aşağıdaki açıklama düzeltmeden önceki davranıştır.

- Konum: `backend/gameLogic.js:126–175`.
- Tetikleyici: Host `start_game` olayını iki kez gönderir; durum kontrolü yoktur, hazır oyuncuların hazır durumu da sıfırlanmaz.
- Etki: İki ayrı başlangıç zamanlayıcısı tur sayacını peş peşe artırır; hazırlık ve aktif tur zamanlayıcıları çakışır, puanlamalar bozulabilir.
- Kanıt: Betik iki başlangıç olayından iki `pre_round_started` ve ikinci tur numarasını elde etti.
- Öneri: Başlatmayı yalnızca uygun oda durumunda kabul et; zamanlayıcıları oyun kimliğiyle ilişkilendir.

### 3. Düzeltildi — Bağlantı kopunca eski zamanlayıcı oyunu yeniden başlatıyor

3 Aralık 2026 güncellemesi: Başlangıç, hazırlık, aktif tur ve otomatik sonraki tur zamanlayıcıları oda içinde takip edilir. Tek kişi kaldığında veya oda boşaldığında iptal edilir; kuyrukta kalmış callback'ler oda nesnesi, zamanlayıcı sürümü, tur, durum ve oyuncu sayısıyla doğrulanır. Tur bilgisi ve oyuncunun hazır/kilit/elendi durumu sıfırlanır. GameContainer lobi güncellemesini algılayıp mevcut oda bilgisiyle LobbyApp'i açar; oyuncu yeniden odaya katılmadan bekleyebilir. Dört aşamada host ve misafir ayrılması (8 senaryo), eski callback'in yeni oyuna etki edememesi, iki oyuncuyla devam etme ve boş odanın temizlenmesi betikle doğrulandı. Hata 7 çalışmasında build ve gerçek tarayıcıda aktif iki oyunculu oyun kesilince kalan oyuncunun lobiye dönmesi de doğrulandı. Oyun sonundaki 30 saniyelik temizlik de hata 6 kapsamında aynı iptal mekanizmasına dahil edildi. Aşağıdaki açıklama düzeltmeden önceki davranıştır.

- Konum: `backend/gameLogic.js:362–366`, `:411–413`, `:430–432`.
- Tetikleyici: Hazırlık sırasında iki oyuncudan biri ayrılır.
- Etki: Oda lobiye döner; ancak hazırlık zamanlayıcısı yalnızca odanın varlığına bakar ve kalan tek oyuncu için aktif tur başlatır. Aktif tur bitiş zamanlayıcısı da benzer şekilde iptal edilmez. Frontend ekranı da lobiye döndürülmez.
- Kanıt: Betik lobiye dönüldükten sonra `round_started` geldiğini doğruladı.
- Öneri: Oda başına zamanlayıcıları sakla; sıfırlamada iptal et ve her callback'te oyun/tur kimliğini doğrula. İstemciyi lobiye geçir.

### 4. Düzeltildi — Aynı bağlantı başka odaya geçince eski odada hayalet oyuncu bırakıyor

3 Aralık 2026 güncellemesi: Başarılı `create_room` ve farklı odaya `join_room` geçişleri, disconnect ile ortak `leaveRoom` işlemini kullanır. Eski Socket.IO oda üyeliği, oyuncu kaydı ve socket eşlemesi temizlenir; host devredilir, boş oda silinir ve tek kişi kalınca önceki tur zamanlayıcıları iptal edilerek lobiye dönülür. Hedef oda bulunamazsa, doluysa veya oyun başlamışsa mevcut oda korunur. Aynı odaya tekrarlı katılım, oda dolu veya oyun sürüyor olsa da aynı oyuncuyu korur. Sahte socket ve zamanlayıcılarla 20 host/misafir, oluşturma/katılma ve oyun aşaması birleşimi; boş oda, host devri, olay yalıtımı, sonraki disconnect, reddedilen hedef ve tekrarlı katılım dahil toplam 29 regresyon senaryosu geçti. Önceki hata 1–3 kontrolleri de geçti. Gerçek Socket.IO istemcisi veya tarayıcıyla uçtan uca test yapılmadı. Aşağıdaki açıklama düzeltmeden önceki davranıştır.

- Konum: `backend/gameLogic.js:252`, `:344`, `:392`.
- Tetikleyici: Aynı socket ikinci `create_room` veya farklı oda için `join_room` gönderir.
- Etki: `socketToRoom` yeni odayı gösterir; önceki odanın oyuncu listesi ve socket üyeliği temizlenmez. Disconnect yalnızca son odayı temizler. Eski odada hayalet host/oyuncu kalabilir.
- Kanıt: Betik ikinci oda oluşturulup bağlantı kapandıktan sonra ilk odada host kaydının kaldığını doğruladı.
- Öneri: Geçişten önce eski odadan çıkar veya çoklu oda üyeliğini reddet.

### 5. Düzeltildi — Tur sayısı sunucuda doğrulanmıyor

3 Aralık 2026 güncellemesi: `start_game`, host ve oyun durumu kontrolünden sonra yalnızca sayısal `7`, `9` veya `11` turu kabul eder. Eksik ayar, `null`, metin (`"7"` dahil), kesir, negatif, izin verilmeyen veya çok büyük sayı gibi geçersiz girişler, isteği gönderen host'a `room_error` olayı ve `INVALID_TOTAL_ROUNDS` koduyla hata döndürür. Önceki sessiz `7` tur varsayımı kaldırıldı; normal arayüz tur sayısını zaten açıkça gönderir. Doğrulama, puan sıfırlama ve zamanlayıcı değişikliklerinden önce yapılır. Lobi ve bitmiş oyun durumlarında 30'ar geçersiz istek senaryosu; mevcut oda, puan ve zamanlayıcıların korunması, hatanın yalnızca host'a gitmesi ve ardından geçerli başlangıcın çalışması açısından geçti. Ayrıca 7, 9 ve 11 turluk oyunların tam seçilen turda bitmesi doğrulandı. Devam eden oyuna gelen geçersiz tekrarlar da önceki başlatma korumasıyla yok sayılır. Hata 6 için kullanılan senaryolar da geçerli tur sayılarıyla çalışır. Testler sahte socket ve zamanlayıcılarla yapılmıştır. Aşağıdaki açıklama düzeltmeden önceki davranıştır.

- Konum: `backend/gameLogic.js:174`, `:198`.
- Tetikleyici: İstemci `totalRounds: -1` gibi UI dışı bir değer gönderir.
- Etki: Negatif değer oyunu ilk turda bitirir; çok büyük değerler aşırı uzun oyunlara, sayısal olmayan değerler bitiş koşulunun sağlanmamasına yol açabilir. UI'daki 7/9/11 seçenekleri sunucuyu korumaz.
- Kanıt: Betik `-1` gönderip ilk tur sonunda `game_over` aldığını doğruladı.
- Öneri: Yalnızca izin verilen tam sayıları kabul et, geçersiz girişe hata döndür.

### 6. Düzeltildi — Önceki oyunun temizliği yeni oyunun odasını siliyor

3 Aralık 2026 güncellemesi: Oyun sonundaki 30 saniyelik temizlik `roomTimers` kümesinde diğer oda zamanlayıcılarıyla birlikte takip edilir. `cancelRoomTimers`, geçerli yeniden başlatmada, tek oyuncu kalıp lobiye dönüşte ve boş oda silinirken bu temizliği de iptal eder. Kuyruğa girmiş callback, aynı oda nesnesi ve zamanlayıcı sürümüne ait olduğunu, odanın hâlâ `ended` durumunda ve oyunun başlamamış olduğunu doğrular. Böylece yeni oyun tekrar bitmiş olsa veya aynı oda koduyla farklı bir oda oluşturulsa bile eski callback odayı silemez. Yeniden başlatmanın beş aşaması, art arda biten oyunlar, normal/geçersiz/hazır olmayan/yetkisiz yeniden başlatma girişimleri sonrası olağan 30 saniyelik temizlik, host/misafir ayrılması ve oda değişimi sonrası lobi sıfırlaması ile oda kodunun tekrar kullanılması dahil 17 yeni senaryo geçti. Önceki 103 kontrol de geçti. Testler sahte socket ve zamanlayıcılarla yapılmıştır; gerçek tarayıcı testi yapılmadı. Aşağıdaki açıklama düzeltmeden önceki davranıştır.

- Konum: `backend/gameLogic.js:6`, `:191`, `:519`.
- Tetikleyici: Oyun biter; 30 saniye geçmeden aynı odada yeniden `start_game` gönderilir.
- Etki: Önceki oyunun temizleme callback'i yalnızca oda koduna bakıp yeniden başlamış odayı siler. Normal arayüzden tekrar başlatma sunulmasa da sunucu olayı bunu kabul eder.
- Kanıt: Betik yeniden başlatılan odanın eski temizlik sonrasında bulunamadığını doğruladı.
- Öneri: Yeniden başlatmada temizliği iptal et veya temizliği bitmiş oyun kimliği/durumuyla sınırla.

### 7. Düzeltildi — Yeniden bağlantı oda üyeliğini geri yüklemiyor

3 Aralık 2026 güncellemesi: Backend ayrılan socket'in oyuncu kaydını sildiği için eski puan/oyunu sürdürmek yerine açık yeniden katılım akışı eklendi. GameContainer `disconnect` olayında oda kodunu saklar, eski oda verisini temizler ve lobi/arena bileşenini kaldırarak İngilizce/Türkçe bağlantı kesintisi ekranına geçer. `connect` yalnızca bağlantı durumunu günceller; eski oda olayları ekranı yeniden açamaz. Bağlantı gelince kullanıcı aynı odaya açıkça yeniden katılabilir veya ana menüye dönebilir; otomatik yeniden bağlantı çalışmazsa elle deneme düğmesi vardır. Yeniden katılım normal sunucu doğrulamasından geçer; devam eden oyun veya silinen oda için mevcut hata ekranı gösterilir. Yeni üyelik yeni oyuncu kaydıdır; eski puanlar geri yüklenmez. Bağlı değilken hazır/başlat/klavye/tıklama olayları gönderilmez. LobbyApp bekleme zamanlayıcısını unmount sırasında iptal eder ve eski bağlantıya ait geç yanıtları yok sayar. `/arena` rotası da aynı GameContainer üzerinden açılır. Playwright gerçek Chromium, yerel Astro ve backend ile 7 senaryoyu doğruladı: lobiden yeniden katılıp oynama, aktif arenadan lobiye dönüp yeni oyun, host devri sonrası misafir olarak dönüş, devam eden oyunda katılım reddi, silinen oda hatası, Türkçe mobil elle yeniden bağlantı ve doğrudan arena rotası. Kesinti, tarayıcıyı çevrimdışı yapıp gerçek Socket.IO taşımasını kapatarak oluşturuldu; harici servis veya fiziksel ağ kesintisi test edilmedi. Sayfa hatası oluşmadı; masaüstü ve mobil ekran görüntüleri incelendi. Aşağıdaki açıklama düzeltmeden önceki davranıştır.

- Konum: `frontend/src/components/GameContainer.jsx:53`, `:80`; `frontend/src/components/LobbyApp.jsx:63`, `:87`; `frontend/src/components/ArenaApp.jsx:171`, `:468`.
- Tetikleyici: Lobi veya arena açıkken bağlantı kopup geri gelir.
- Etki: Socket.IO yeniden bağlanır ancak oyuncu oda üyeliği sunucuda silinmiştir; istemci connect olayında odaya yeniden katılmayı istemez. Arena zaten yeniden katılım yapmaz. Ekran eski oda bilgisiyle takılabilir.
- Kanıt: Kaynak kod incelemesi; gerçek ağ kesintisi testi yapılmadı.
- Öneri: Yeniden katılım/oturum geri yükleme protokolü ekle; devam edilemiyorsa kullanıcıyı açık hata mesajıyla lobiye yönlendir.

### 8. Düzeltildi — Bağlantı başarısızlığında lobi sonsuza dek yüklenebilir

3 Aralık 2026 güncellemesi: `emitWhenReady` ile her 100 ms'de bekleme kaldırıldı. `requestRoomEntry`, `connect`, `connect_error` ve `reconnect_failed` olaylarıyla tek bir oda girişini yönetir; bağlantı ve oda yanıtı dahil girişin toplam sınırı 15 saniyedir. Socket.IO bağlantı girişimi için ayrıca 10 saniyelik timeout ayarlandı. Hata veya zaman aşımında İngilizce/Türkçe açıklama, yeniden deneme düğmesi ve ana menü bağlantısı gösterilir. Başarı, hata, kesinti ve unmount durumunda zamanlayıcı ve girişe ait dinleyiciler temizlenir. Yeniden deneme yeni bir giriş başlatır; iptal edilen girişin geç yanıtı veya yalnızca taşıma bağlantısının geri gelmesi odayı açamaz. GameContainer oda verisini önce başarılı giriş yanıtıyla kabul eder ve tanımadığı odalardan gelen güncellemeleri yok sayar. Böylece geç yayınlar başarısız giriş ekranını atlayamaz. Tekrarlı `connect` olayları aynı girişte birden fazla oda isteği oluşturmaz. 14 sahte zamanlayıcılı kontrol; 15 saniyelik sınırı, cevapsız oda isteğini, geç/eski bağlantı yanıtlarını, hata/temizlik durumlarını ve yeni denemeyi doğruladı. Dört yeni Chromium senaryosu; erişilemeyen bağlantıdan sonra tek oda oluşturan yeniden denemeyi, taşıma geri geldiğinde otomatik oda girişi yapılmamasını, yanıtsız bağlantıda yüklemeden çıkışı ve Türkçe mobil ekranda oda/takma ad korunarak yeniden katılmayı doğruladı. Bu senaryolarda ağ isteği engelleme/yanıtsız bırakma ve tarayıcı saatini ilerletme kullanıldı. Önceki 7 yeniden bağlantı tarayıcı testi de geçti. Aşağıdaki açıklama düzeltmeden önceki davranıştır.

- Konum: `frontend/src/lib/roomEntry.js:1`, `:5`; `frontend/src/components/LobbyApp.jsx:63`, `:99`, `:148`; `frontend/src/components/GameContainer.jsx:22`; `frontend/src/lib/socket.js:9`.
- Tetikleyici: Backend erişilemez veya yeniden bağlanma denemeleri tükenir.
- Etki: `emitWhenReady` her 100 ms'de yeni timer kurar; ilk bağlantı için üst sınır ve kullanıcıya hata yoktur. Kullanıcı yalnızca bağlantı ekranını görür. Bileşen kaldırılırsa timer artık iptal edilir.
- Kanıt: Kaynak kod incelemesi.
- Öneri: connect/connect_error olaylarıyla yönet; ilk bağlantı için zaman aşımı ve yeniden dene kontrolü ekle.

### 9. Düzeltildi — Backend bağımlılıkları Git'te, otomatik test komutu işlevsiz

3 Aralık 2026 güncellemesi: Köke `.gitignore` eklendi; bağımlılıklar, üretilen çıktılar, yerel ortam dosyaları ve paket yöneticisi logları dışlanır. Ortam dosyası örnekleri hariç tutulmaz; kaynaklar ve lockfile'lar takipte kalır. `git rm -r --cached` ile `backend/node_modules` altındaki 953 dosya yalnızca Git indeksinden çıkarıldı. Aynı 953 dosyanın işlem öncesi/sonrası SHA-256 değerleri karşılaştırıldı; tamamı diskte aynı içerikle kaldı. Güncel indeksin takip ettiği bağımlılık dosyası sayısı sıfırdır; bu kaldırmalar henüz commit edilmemiştir. `npm test --prefix backend`, artık `node ../scripts/audit-repro.cjs` ile 120 oyun davranışı kontrolünü çalıştırır ve assertion hatasında sıfırdan farklı çıkış kodu verir. Köke lockfile kurulumunu, çalıştırmayı ve test komutlarını açıklayan README eklendi. Mevcut checkout'ta 120 kontrol geçti. Bağımlılık içermeyen geçici kaynak kopyasında `npm ci` ile 87 paket kuruldu, 120 kontrol geçti ve gerçek backend `/health` isteğine `200 OK` döndürdü. Test komutunun hataları yakaladığını doğrulamak için yalnızca geçici kopyaya negatif tur sayısını kabul eden bilinen hata eklendi; `npm test` assertion hatasıyla çıkış kodu 1 verdi. Geçici kaynak geri yüklendi; asıl oyun kodu değiştirilmedi. Aşağıdaki açıklama düzeltmeden önceki davranıştır.

- Konum: `.gitignore:1`; `backend/package.json:7`; `README.md:1`.
- Etki: Depo gereksiz büyür, bağımlılık kurulumları platforma bağlı hale gelebilir. `npm test` gerçek test çalıştırmadan kasıtlı olarak hata döndürür.
- Kanıt: `git ls-files backend/node_modules` sayımı ve `npm test --prefix backend` çıktısı.
- Öneri: Kökte ignore kuralları ekle; bağımlılıkları diskten silmeden Git takibinden çıkar; lockfile ile kur ve gerçek oyun davranış testleri ekle.

## Doğrulama

| Kontrol | Sonuç |
| --- | --- |
| `node --check backend/server.js` | Geçti |
| `node --check backend/gameLogic.js` | Geçti |
| `node --check scripts/audit-repro.cjs` | Geçti |
| `node scripts/audit-repro.cjs` | Hata 1–6 için toplam 120 kontrol geçti (hata 6 için 17 yeni senaryo) |
| `npm run test:reconnect --prefix frontend -- --reporter=line` | Hata 7–8 için 11 Chromium senaryosu geçti (4 yeni ilk bağlantı senaryosu) |
| `npm run test:room-entry --prefix frontend` | Sahte zamanlayıcılarla 14 oda girişi kontrolü geçti |
| `git diff --check` | Geçti |
| `npm test --prefix backend` | Geçti; mevcut checkout'ta 120 oyun kontrolü çalıştı |
| Temiz geçici kaynak kopyasında `npm ci --prefix backend --no-audit --no-fund` ve `npm test --prefix backend` | 87 paket kuruldu; 120 kontrol geçti |
| Temiz kurulumdan backend `/health` isteği | `200 OK`; test sunucusu kapatıldı |
| Geçici kopyada bilinen hatayla negatif test | `npm test` assertion hatasını yakaladı; çıkış kodu 1 |
| Git bağımlılık takibi ve disk bütünlüğü | 0 takip edilen dosya; 953 dosyanın tamamı diskte aynı SHA-256 değerinde |
| `npm run build --prefix frontend` | Geçti; 3 statik sayfa üretildi |
| `npm ci --prefix frontend --no-audit --no-fund` | Geçti; başlangıçtaki eksik frontend bağımlılıkları kuruldu |

`scripts/audit-repro.cjs` VM içinde sahte socket ve zamanlayıcılarla çalışır. Sahte socket'ler oda üyeliğini, kendilerine iletilen yayınları ve doğrudan hata olaylarını da takip eder. `PASS` hata 1–6 düzeltmelerinin kontrollerini gösterir; betikte kalan bir `REPRODUCED` senaryosu yoktur. Hata 7–8, `frontend/tests/reconnect.spec.js` ve `initial-connection.spec.js` ile gerçek tarayıcıda; oda girişi zamanlama ve iptal davranışı `room-entry.test.js` ile ayrıca doğrulanır. Hata 9 temiz kurulum, gerçek test komutu, negatif kontrol ve Git/disk bütünlüğüyle doğrulandı. İlk rapordaki dokuz bulgu için açık kalan madde yoktur. Frontend build ve hata 7–8 için yerel tarayıcı/görsel kontroller tamamlandı; bağımsız tip kontrolü veya canlı servis testi yapılmadı.

Geçici doğrulama kopyasını silme komutu otomatik onay denetiminde ilke nedeniyle reddedildi. Test kaynakları geri yüklenmiş kopya `C:\Users\Suat Alper\AppData\Local\Temp\dcs-clean-install-d40cd043f8d7488bbb812dce537f9897` altında kaldı.

## GitHub public işlemi

`gh repo edit suatalper/dont-click-same-vol2 --visibility public --accept-visibility-change-consequences` bağlantı hatasıyla başarısız oldu. Bağlı GitHub aracı da depoya erişimde 404 döndürdü. Depo görünürlüğü değiştirilemedi ve mevcut görünürlük doğrulanamadı. Yerel commit, GitHub'a push veya oyunu yayına alma anlamına gelmez.
