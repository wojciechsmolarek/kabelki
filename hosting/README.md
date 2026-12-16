# Hosting zdjęć PHP (opcjonalny backend)

Prywatny magazyn obiektów zdjęć na współdzielonym hostingu PHP — alternatywa
dla bucketa Supabase Storage. Obiekty są adresowane sumą kontrolną SHA-256,
a aplikacja wybiera backend per zdjęcie: `photos.object_path` z prefiksem
`php:<64 znaki hex>` trafia tutaj, każda inna wartość do Supabase (bez
zmian dla istniejących danych, bez fallbacku przy błędnym prefiksie).

## Wymagania

- PHP 8.2+ z rozszerzeniami `finfo` (standard) i `gd`/wbudowanym
  `getimagesize` — bez frameworku, bez WordPressa.
- Subdomena wskazująca docroot na katalog `hosting/public/` (np.
  `photos.instatel.example` → `…/hosting/public`).
- HTTPS — token i zdjęcia nie mogą iść po HTTP.
- Limit pojedynczego pliku: 25 MiB (JPEG, PNG, WEBP — sprawdzane przez
  `finfo` + `getimagesize`, nie po rozszerzeniu).

## Układ plików na serwerze

```
hosting/
├── config.php          # UTWORZYĆ z config.example.php — POZA docroot
├── data/               # katalog obiektów — MUSI być poza docroot
└── public/             # docroot subdomeny
    └── index.php
```

`public/index.php` ładuje `dirname(__DIR__) . '/config.php'`, czyli plik
poza docroot. `config.php` zwraca:

```php
return [
    'token' => '<min. 32 znaki — ten sam co PHOTO_API_TOKEN>',
    'directory' => '/absolutna/istniejąca/sciezka/data',
];
```

Endpoint odmawia działania (fail closed), gdy configu brakuje, token ma
<32 znaków lub `directory` nie wskazuje istniejącego katalogu poza
document root.

## Uwierzytelnianie

Każde żądanie wymaga nagłówka `Authorization: Bearer <token>`.
Na hostingach Apache przekazujących nagłówek do PHP dopisz w
`public/.htaccess` (jeśli potrzeba):

```
RewriteEngine On
RewriteCond %{HTTP:Authorization} .
RewriteRule .* - [E=HTTP_AUTHORIZATION:%{HTTP:Authorization}]
```

`index.php` obsługuje `HTTP_AUTHORIZATION`, `REDIRECT_HTTP_AUTHORIZATION`
i `apache_request_headers()`; porównanie przez `hash_equals`.

## Endpoint

- `GET  /index.php?sha256=<64 hex>` → obiekt lub 404
  (`Content-Type` obrazu, `Cache-Control: private, no-store`, `nosniff`)
- `POST /index.php` (ciało = binaria zdjęcia) → `{"sha256":"…"}`
- inne metody → 405; brak listowania i kasowania.

Upload jest idempotentny: ta sama treść daje tę samą nazwę; zapis idzie
przez plik tymczasowy i atomowy `rename`.

## Aplikacja Next.js (.env.local, tylko serwer)

```
PHOTO_API_URL=https://photos.instatel.example/index.php
PHOTO_API_TOKEN=<min. 32 znaki>
```

URL musi być absolutny, `https`, kończyć się `/index.php`, bez
użytkownika/hasła/query/hasha — inaczej backend jest wyłączony.

## Wgrywanie zdjęć (operator)

Skrypt wysyła jeden plik JPEG/PNG/WEBP przez helper serwerowy i wypisuje
tylko `object_path` do wpisania w `photos.object_path`:

```bash
node --env-file=.env.local --import tsx scripts/upload-photo.ts zdjecie.jpg
# php:<sha256>
```

Wiersz w tabeli `photos` (z `object_path` = wypisana wartość) trzeba na
razie utworzyć ręcznie — synchronizacja rekordów nie jest zautomatyzowana.
Skrypt nie uruchamia nic na serwerze produkcyjnym; działa wyłącznie jako
lokalny klient API.

## Ograniczenia

- Brak publicznych linków, listowania, kasowania i wersjonowania.
- Zdjęcia trzymane poza web root; dostęp tylko przez endpoint z tokenem.
- Aplikacja sprawdza sumę kontrolną odpowiedzi — uszkodzony obiekt daje 404.
