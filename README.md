# Keys

Web girişlerini, sunucuları, anahtarları ve notları tarayıcıdan tutabileceğin, yalnızca kendi bilgisayarında çalışan bir kasa.

> [!WARNING]
> **Keys yalnızca yerel kullanım içindir, yayında kullanmaya uygun değildir.**
> Giriş ekranı ve yetkilendirme yoktur. Parolalar ve SSH anahtarları dahil tüm kayıtlar şifrelenmeden, düz metin olarak saklanır. Adrese ulaşabilen herkes bütün kayıtları okuyabilir, değiştirebilir ve silebilir. İnternete, yerel ağa veya paylaşılan bir sunucuya açma.

## Kurulum

[Docker](https://docs.docker.com/get-docker/) ve Docker Compose gerekir.

```sh
git clone https://github.com/mratsag/keys.git
cd keys
docker compose up -d --build
```

Ardından tarayıcıda <http://localhost:8790> adresini aç.

`compose.yaml`, uygulamayı yalnızca bu bilgisayardan erişilebilen `127.0.0.1:8790` adresine bağlar. Buradaki `127.0.0.1` kısmını kaldırırsan kasa ağdaki diğer cihazlara da açılır.

## Veriler

Kayıtlar, Docker'ın `keys_data` birimindeki SQLite dosyasında tutulur.

| Komut | Sonuç |
| --- | --- |
| `docker compose down` | Uygulamayı kapatır, kayıtlar kalır. |
| `docker compose up -d --build` | Uygulamayı günceller, kayıtlar kalır. |
| `docker compose down -v` | Uygulamayı kapatır ve **tüm kayıtları kalıcı olarak siler.** |

## Docker olmadan

Node.js 24 yeterlidir, paket kurulumu gerekmez.

```sh
node server.mjs
```

Uygulama <http://localhost:3000> adresinde açılır, kayıtlar `data/` klasörüne yazılır. Bu klasör Git'e eklenmez.
