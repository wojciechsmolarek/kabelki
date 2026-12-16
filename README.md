# Kabelki · Instatel

Narzędzie do kontroli zdjęć z dokumentacji odcinków sieci światłowodowej:
przeglądanie rejonów i zdjęć, porównanie z planem (kolor mikrorurki,
ostrzeżenia o głębokości wykopu), decyzje inspekcyjne i raport do druku.

## Wymagania

- Node.js 24 (testy i komendy używają `node:sqlite`) i npm
- Opcjonalnie: projekt Supabase (tryb rzeczywisty) — patrz `supabase/README.md`

## Komendy

```bash
npm install
npm run dev        # serwer deweloperski
npm run build      # budowa produkcyjna
npm run start      # serwer produkcyjny
npm run lint       # ESLint
npm run typecheck  # tsc --noEmit
npm test           # testy jednostkowe (tsx --test tests/*.test.ts)
npm run match      # porównanie danych projektu offline — patrz docs/matching.md
```

## Tryb demonstracyjny a rzeczywisty

- **Demo**: gdy `NEXT_PUBLIC_SUPABASE_URL` i `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
  nie są ustawione, a `NODE_ENV=development`, aplikacja pokazuje wyłącznie
  dane syntetyczne (`lib/demo.ts`, schematy SVG w `public/demo/`). Decyzje demo
  są zapisywane tylko w `localStorage` przeglądarki (`kabelki.demo.v1`).
  Można też otworzyć własne zdjęcia — są przetwarzane wyłącznie lokalnie,
  nigdzie nie są wysyłane.
- **Rzeczywisty**: ustaw obie zmienne w `.env.local` (plik w `.gitignore`).
  Logowanie e-mail/hasło przez Supabase Auth; rejestracja musi być wyłączona
  w dashboardzie Supabase. Dostęp do danych regulują polityki RLS
  (`supabase/migrations/0001_foundation.sql`) — wdrożenie ręczne,
  patrz `supabase/README.md`.

## Analiza AI (OpenRouter)

- Administrator organizacji Instatel wybiera **jeden model wizyjny dla całej
  organizacji** w panelu „Analiza AI" na pasku narzędzi (pole „Model AI" w
  trybie demo to wyłącznie podgląd katalogu — nic nie jest zapisywane ani
  wysyłane).
- Analiza uruchamiana jest wyłącznie ręcznie przyciskiem „Sprawdź zdjęcie"
  dla pojedynczego zdjęcia — bez wywołań automatycznych i bez przetwarzania
  wsadowego. Zdjęcie trafia jako pomniejszona kopia do OpenRouter i wybranego
  modelu zewnętrznego (serwery mogą być poza UE); modele płatne obciążają
  konto organizacji — wymaga to uprzedniej akceptacji administratora.
- Sugestia AI jest zapisywana w `photo_suggestions` i wyświetlana obok —
  nigdy nie zastępuje — ręcznej decyzji inspektora.
- Wymaga sekretu serwerowego `OPENROUTER_API_KEY` (zob. `.env.example`,
  nigdy `NEXT_PUBLIC_`) oraz migracji `0002_vision.sql`. Bez klucza analiza
  jest niedostępna; zdjęcia plików lokalnych i konta grup nie mają dostępu
  do analizy.
- Konto OpenRouter i wybór modelu wymagają akceptacji polityki prywatności
  dostawcy przez właściciela organizacji.

## Hosting zdjęć PHP (opcjonalny, starszy wariant)

Alternatywny adapter magazynu zdjęć na współdzielonym hostingu PHP —
wybór per zdjęcie przez `photos.object_path` z prefiksem `php:<sha256>`
(`hosting/README.md`). Wariant **opcjonalny i nieużywany** w docelowej
konfiguracji (GitHub + Supabase Free) — nie wdrażać. Po stronie
aplikacji, gdyby kiedyś potrzebny, wystarczą sekrety serwerowe:

```
PHOTO_API_URL=https://<subdomena>/index.php
PHOTO_API_TOKEN=<min. 32 znaki>
```

## Wdrożenie

Docelowy układ: repozytorium na GitHub + Supabase Free (projekt staging,
region Frankfurt). Kroki pierwszej instalacji — `supabase/README.md`.
Hosting Vercel/`vercel.json` (region `fra1`) pozostaje opcją na później.
Integracja z żywymi danymi DeepUp jest w toku — na razie brak
automatycznego źródła zdjęć. Zdjęcia **nie są archiwizowane** — aplikacja
wyświetla tylko obiekty zapisane w Storage (lub przez adapter `php:`).

## Ograniczenia

- Dane demonstracyjne i wyniki kontroli NIE są dowodem wykonania ani
  protokołem odbioru — raport jest dokumentem roboczym.
- Kontrole „porównanie z planem" używają prostych reguł
  (`lib/inspection.ts`) i dają wyłącznie ostrzeżenia o głębokości wykopu —
  nie potwierdzają przykrycia; brak reguły = brak oceny, nigdy ciche
  zaakceptowanie.
- Bez skonfigurowanego Supabase logowanie i zapis decyzji są niedostępne
  (poza trybem demo).
