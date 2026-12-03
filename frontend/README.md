# Don't Click Same — Frontend

```sh
npm create astro@latest -- --template minimal
```

> 🧑‍🚀 **Seasoned astronaut?** Delete this file. Have fun!

## 🚀 Project Structure

Inside of your Astro project, you'll see the following folders and files:

```text
/
├── public/
├── src/
│   └── pages/
│       └── index.astro
└── package.json
```

Astro looks for `.astro` or `.md` files in the `src/pages/` directory. Each page is exposed as a route based on its file name.

There's nothing special about `src/components/`, but that's where we like to put any Astro/React/Vue/Svelte/Preact components.

Any static assets, like images, can be placed in the `public/` directory.

## 🧞 Commands

All commands are run from the root of the project, from a terminal:

| Command                   | Action                                           |
| :------------------------ | :----------------------------------------------- |
| `npm install`             | Installs dependencies                            |
| `npm run dev`             | Starts local dev server at `localhost:4321`      |
| `npm run build`           | Build your production site to `./dist/`          |
| `npm run preview`         | Preview your build locally, before deploying     |
| `npm run astro ...`       | Run CLI commands like `astro add`, `astro check` |
| `npm run astro -- --help` | Get help using the Astro CLI                     |

## Bağlantı testleri

Frontend dizininde bağımlılıkları ve test tarayıcısını kurup senaryoları çalıştırın:

```sh
npm ci
npx playwright install chromium
npm run test:room-entry
npm run test:reconnect
```

`test:room-entry`, sahte zamanlayıcılarla oda girişinin süre sınırını ve iptal davranışını sınar. `test:reconnect` gerçek Chromium ile backend'i `localhost:3001`, Astro'yu `localhost:4321` üzerinde başlatır ve sonunda kapatır. Bu portlar boş olmalıdır. Backend bağımlılıkları da `npm ci --prefix ../backend` ile kurulmuş olmalıdır.

İlk oda girişinin bağlantı ve sunucu yanıtı dahil toplam sınırı 15 saniyedir. Bağlantı hatası veya zaman aşımında yükleme ekranı yerine yeniden deneme ve ana menü seçenekleri gösterilir. Yeniden deneme aynı oda kodunu ve kayıtlı takma adı kullanır; başarısız giriş, bağlantı kendiliğinden dönünce otomatik tekrarlanmaz.

Bağlantı kesilince eski oda ekranı kapatılır. Bağlantı döndüğünde kullanıcı aynı odaya yeniden katılmayı deneyebilir; bu işlem yeni oyuncu kaydı oluşturur, eski puanı veya devam eden oyunu geri yüklemez. Devam eden oyun ve silinmiş oda için sunucunun hata mesajı gösterilir.

## 👀 Want to learn more?

Feel free to check [our documentation](https://docs.astro.build) or jump into our [Discord server](https://astro.build/chat).
