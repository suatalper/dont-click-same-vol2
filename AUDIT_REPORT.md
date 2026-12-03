# Don't Click Same — Hata inceleme raporu

Tarih: 3 Aralık 2026. İncelenen başlangıç commit'i: `b530d0b`.

Kapsam: backend oda/tur yaşam döngüsü, frontend ekran geçişleri, bağlantı yönetimi ve depo kurulumu. İlk incelemeden sonra hata 1 ve 2 düzeltildi. Canlı servis veya gerçek tarayıcıda çok oyunculu uçtan uca test yapılmadı.

## Bulgular

### 1. Düzeltildi — Arena başlangıç oda bilgisini alamıyor

3 Aralık 2026 güncellemesi: Backend `game_started` yüküne `sanitizeRoom(room)` ekler. GameContainer bu anlık görüntüyü saklayıp `initialRoom` prop'u ile Arena'ya aktarır. Arena oda, tur ve toplam tur durumunu ilk render'da bu veriden oluşturur. Erken gelen `player_locked` olayında null oda kontrolü de eklendi. Böylece başlangıç için ek `room_state_update` beklenmez. Backend olay yükü betikle doğrulandı; frontend build ve gerçek tarayıcı testi bağımlılıklar eksik olduğu için tamamlanmadı. Aşağıdaki açıklama düzeltmeden önceki davranıştır.

- Konum: `frontend/src/components/ArenaApp.jsx:30`, `:69`, `:159`, `:215`; `frontend/src/components/GameContainer.jsx:44`; `backend/gameLogic.js:166`.
- Tetikleyici: İki oyuncu normal şekilde oyunu başlatır. Lobby kaldırılır ve oda bilgisi prop olarak aktarılmadan Arena oluşturulur.
- Etki: Arena `room=null` ile başlar. Backend başlangıçta yalnızca `game_started`, `pre_round_started`, `round_started` yollar; bir oda anlık görüntüsü yollamaz. Pre-round işleyicisi null oda bilgisini değiştirmez; ekran “warmingUp” durumunda kalabilir. Klavyeden seçim yapıldığında `player_locked` işleyicisi null değerin `players` alanını okumaya çalışır. İlk tur sonunda gelen oyuncu listesi de oda kimliği/host bilgisini tamamlamaz.
- Kanıt: Yeniden üretme betiği, başlangıçta `room_state_update` olmadığını doğruladı. Frontend etkisi kaynak kod incelemesine dayanır.
- Öneri: Oda bilgisini GameContainer'da tutup Arena'ya aktar veya arena açıldığında tam oda/tur durumunu iste.

### 2. Düzeltildi — Aynı oyun birden fazla kez başlatılabiliyor

3 Aralık 2026 güncellemesi: `start_game` artık oyun devam ediyorsa veya oda lobi/bitiş durumunda değilse işlem yapmadan döner. Kontrol puan sıfırlamadan ve zamanlayıcı oluşturmadan önce yapılır. Başlangıç, hazırlık, aktif tur ve sonuç aşamalarının her birinde 10 tekrar gönderilerek yeni olay/zamanlayıcı oluşmadığı, puanların ve tur ayarlarının korunduğu ve sonraki turun normal ilerlediği doğrulandı. Bitmiş oyunların yeniden başlatılma davranışı korunur; hata 6 henüz açıktır. Aşağıdaki açıklama düzeltmeden önceki davranıştır.

- Konum: `backend/gameLogic.js:126–175`.
- Tetikleyici: Host `start_game` olayını iki kez gönderir; durum kontrolü yoktur, hazır oyuncuların hazır durumu da sıfırlanmaz.
- Etki: İki ayrı başlangıç zamanlayıcısı tur sayacını peş peşe artırır; hazırlık ve aktif tur zamanlayıcıları çakışır, puanlamalar bozulabilir.
- Kanıt: Betik iki başlangıç olayından iki `pre_round_started` ve ikinci tur numarasını elde etti.
- Öneri: Başlatmayı yalnızca uygun oda durumunda kabul et; zamanlayıcıları oyun kimliğiyle ilişkilendir.

### 3. Yüksek — Bağlantı kopunca eski zamanlayıcı oyunu yeniden başlatıyor

- Konum: `backend/gameLogic.js:362–366`, `:411–413`, `:430–432`.
- Tetikleyici: Hazırlık sırasında iki oyuncudan biri ayrılır.
- Etki: Oda lobiye döner; ancak hazırlık zamanlayıcısı yalnızca odanın varlığına bakar ve kalan tek oyuncu için aktif tur başlatır. Aktif tur bitiş zamanlayıcısı da benzer şekilde iptal edilmez. Frontend ekranı da lobiye döndürülmez.
- Kanıt: Betik lobiye dönüldükten sonra `round_started` geldiğini doğruladı.
- Öneri: Oda başına zamanlayıcıları sakla; sıfırlamada iptal et ve her callback'te oyun/tur kimliğini doğrula. İstemciyi lobiye geçir.

### 4. Orta — Aynı bağlantı başka odaya geçince eski odada hayalet oyuncu bırakıyor

- Konum: `backend/gameLogic.js:227–283`.
- Tetikleyici: Aynı socket ikinci `create_room` veya farklı oda için `join_room` gönderir.
- Etki: `socketToRoom` yeni odayı gösterir; önceki odanın oyuncu listesi ve socket üyeliği temizlenmez. Disconnect yalnızca son odayı temizler. Eski odada hayalet host/oyuncu kalabilir.
- Kanıt: Betik ikinci oda oluşturulup bağlantı kapandıktan sonra ilk odada host kaydının kaldığını doğruladı.
- Öneri: Geçişten önce eski odadan çıkar veya çoklu oda üyeliğini reddet.

### 5. Orta — Tur sayısı sunucuda doğrulanmıyor

- Konum: `backend/gameLogic.js:160`.
- Tetikleyici: İstemci `totalRounds: -1` gibi UI dışı bir değer gönderir.
- Etki: Negatif değer oyunu ilk turda bitirir; çok büyük değerler aşırı uzun oyunlara, sayısal olmayan değerler bitiş koşulunun sağlanmamasına yol açabilir. UI'daki 7/9/11 seçenekleri sunucuyu korumaz.
- Kanıt: Betik `-1` gönderip ilk tur sonunda `game_over` aldığını doğruladı.
- Öneri: Yalnızca izin verilen tam sayıları kabul et, geçersiz girişe hata döndür.

### 6. Orta — Önceki oyunun temizliği yeni oyunun odasını siliyor

- Konum: `backend/gameLogic.js:477–491`.
- Tetikleyici: Oyun biter; 30 saniye geçmeden aynı odada yeniden `start_game` gönderilir.
- Etki: Önceki oyunun temizleme callback'i yalnızca oda koduna bakıp yeniden başlamış odayı siler. Normal arayüzden tekrar başlatma sunulmasa da sunucu olayı bunu kabul eder.
- Kanıt: Betik yeniden başlatılan odanın eski temizlik sonrasında bulunamadığını doğruladı.
- Öneri: Yeniden başlatmada temizliği iptal et veya temizliği bitmiş oyun kimliği/durumuyla sınırla.

### 7. Orta — Yeniden bağlantı oda üyeliğini geri yüklemiyor

- Konum: `frontend/src/lib/socket.js:35`; `frontend/src/components/LobbyApp.jsx:63`; `backend/gameLogic.js:349`.
- Tetikleyici: Lobi veya arena açıkken bağlantı kopup geri gelir.
- Etki: Socket.IO yeniden bağlanır ancak oyuncu oda üyeliği sunucuda silinmiştir; istemci connect olayında odaya yeniden katılmayı istemez. Arena zaten yeniden katılım yapmaz. Ekran eski oda bilgisiyle takılabilir.
- Kanıt: Kaynak kod incelemesi; gerçek ağ kesintisi testi yapılmadı.
- Öneri: Yeniden katılım/oturum geri yükleme protokolü ekle; devam edilemiyorsa kullanıcıyı açık hata mesajıyla lobiye yönlendir.

### 8. Orta — Bağlantı başarısızlığında lobi sonsuza dek yüklenebilir

- Konum: `frontend/src/components/LobbyApp.jsx:63–69`, `:112`; `frontend/src/lib/socket.js:10`.
- Tetikleyici: Backend erişilemez veya yeniden bağlanma denemeleri tükenir.
- Etki: `emitWhenReady` her 100 ms'de yeni timer kurar; üst sınır, kullanıcı hatası ve unmount sırasında iptal yoktur. Kullanıcı yalnızca bağlantı ekranını görür.
- Kanıt: Kaynak kod incelemesi.
- Öneri: connect/connect_error olaylarıyla yönet; zaman aşımı ve yeniden dene kontrolü ekle; cleanup sırasında timer iptal et.

### 9. Düşük — Backend bağımlılıkları Git'te, otomatik test komutu işlevsiz

- Konum: `backend/node_modules/` (953 takip edilen dosya); `backend/package.json:7`; kökte `.gitignore` yok.
- Etki: Depo gereksiz büyür, bağımlılık kurulumları platforma bağlı hale gelebilir. `npm test` gerçek test çalıştırmadan kasıtlı olarak hata döndürür.
- Kanıt: `git ls-files backend/node_modules` sayımı ve `npm test --prefix backend` çıktısı.
- Öneri: Kökte ignore kuralları ekle; bağımlılıkları diskten silmeden Git takibinden çıkar; lockfile ile kur ve gerçek oyun davranış testleri ekle.

## Doğrulama

| Kontrol | Sonuç |
| --- | --- |
| `node --check backend/server.js` | Geçti |
| `node --check backend/gameLogic.js` | Geçti |
| `node scripts/audit-repro.cjs` | Hata 1 ve 2 kontrolleri geçti; kalan dört backend hata senaryosu yeniden üretildi |
| `npm test --prefix backend` | Başarısız; placeholder komut |
| `npm run build --prefix frontend` | Çalıştırılamadı; Astro bağımlılıkları kurulu değildi |
| `npm ci --offline --ignore-scripts --prefix frontend` | Başarısız; npm önbelleğinde zwitch paketi yok (ENOTCACHED) |

`scripts/audit-repro.cjs` VM içinde sahte socket ve zamanlayıcılarla çalışır. `PASS` hata 1 ve 2 düzeltmelerinin kontrollerini; `REPRODUCED` kalan hataların yeniden üretildiğini gösterir. Oyunun bütünüyle sağlıklı olduğu anlamına gelmez. Frontend build, tip kontrolü, görsel kontroller ve canlı çok oyunculu test tamamlanmış sayılmaz.

## GitHub public işlemi

`gh repo edit suatalper/dont-click-same-vol2 --visibility public --accept-visibility-change-consequences` bağlantı hatasıyla başarısız oldu. Bağlı GitHub aracı da depoya erişimde 404 döndürdü. Depo görünürlüğü değiştirilemedi ve mevcut görünürlük doğrulanamadı. Yerel commit, GitHub'a push veya oyunu yayına alma anlamına gelmez.
