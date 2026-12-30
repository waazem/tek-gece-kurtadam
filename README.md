# Tek Gece Kurtadam (Online Çok Oyunculu PWA)

**One Night Ultimate Werewolf** oyununun Türkçe, oda koduyla oynanan online çok oyunculu mobil web uygulaması (PWA).

## Özellikler
- **12 Resmi Rol:** Kopyacı (Doppelgänger), Kurtadam (Yalnız Kurt dahil), Hizmetkâr, Mason, Kâhin, Hırsız, Belalı, Sarhoş, Uykusuz, Köylü, Avcı, Tabakçı.
- **Türkçe Sesli Anlatıcı:** Gece sırasını sesli okur (`🎙️` butonu). Aynı odada yankı olmaması için varsayılan olarak yalnızca **oda kurucusunun** telefonunda açıktır.
- **Hile Korumalı Sunucu:** Herkes yalnızca kendi rolünü ve kendi gizli bilgisini görür.
- **Otomatik Geri Bağlanma:** Sayfa yenilenirse veya ekran kapanırsa oyuna kaldığın yerden dönersin.

## Yerel Çalıştırma (Aynı Wi-Fi ile Arkadaşlarla)
```bash
npm install
npm start
```
Aynı Wi-Fi ağındaki arkadaşların, bilgisayarının yerel IP adresine girerek katılabilir (örnek: `http://192.168.1.20:3000`).

## İnternette Yayınlama (Farklı Yerlerdeki Arkadaşlarla)
1. Bu klasörü bir GitHub deposuna yükle.
2. **Render** (ücretsiz): `New → Web Service` seçip depoyu bağla. `render.yaml` otomatik algılanır.
3. **Railway**: `New Project → Deploy from GitHub repo` seç (`Dockerfile` otomatik kullanılır).
4. **Fly.io**: `fly launch && fly deploy`.
5. Yayınlanan `https://...` linkini arkadaşlarına gönder; oda kurup `Daveti Kopyala` ile paylaş!

## Testler
```bash
npm test
```
