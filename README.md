# Don't Click Same

Astro/React arayüzü ve Socket.IO oyun sunucusu. Frontend için Node.js 22.12 veya üzeri gerekir.

## Kurulum ve çalıştırma

Komutları depo kökünde çalıştırın. Bağımlılıklar Git'te tutulmaz; kurulum lockfile'lardan yapılır.

```sh
npm ci --prefix backend
npm ci --prefix frontend
```

Backend'i bir terminalde, frontend'i başka bir terminalde başlatın:

```sh
node backend/server.js
```

```sh
npm run dev --prefix frontend
```

Oyun `http://localhost:4321` adresindedir; backend `http://localhost:3001` üzerinde çalışır.

## Yayın ayarları

Frontend dağıtımında `PUBLIC_SOCKET_URL` değişkenini erişilebilir Socket.IO sunucusunun HTTPS adresine ayarlayın. Backend dağıtımında `CLIENT_ORIGINS` değişkenini izin verilen frontend adreslerine ayarlayın; birden fazla adresi virgülle ayırın. Örnek: `https://oyun.vercel.app,http://localhost:4321`. Yeni adresler ayarlanmazsa eski Vercel ve Render adresleri kullanılır.

## Doğrulama

```sh
npm test --prefix backend
npm run test:room-entry --prefix frontend
npm exec --prefix frontend -- playwright install chromium
npm run test:reconnect --prefix frontend
npm run build --prefix frontend
```

Backend testi `scripts/audit-repro.cjs` içindeki 120 oyun davranışı kontrolünü sahte socket/zamanlayıcılarla çalıştırır. Başarısız bir assertion komutu sıfırdan farklı çıkış koduyla bitirir. Frontend oda girişi testleri sahte zamanlayıcılar kullanır; Playwright bağlantı testleri gerçek Chromium ve yerel sunucularla çalışır. Playwright sunucuları kendisi başlatıp kapatır; test sırasında 3001 ve 4321 portları boş olmalıdır.

Bağlantı davranışı için [frontend açıklamaları](frontend/README.md), hata ve doğrulama sonuçları için [inceleme raporu](AUDIT_REPORT.md) bulunur.
