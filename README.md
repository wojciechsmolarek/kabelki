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
  organizacji** w panelu „Projekty" → „Model AI" organizacji (pole „Model AI"
  w trybie demo to wyłącznie podgląd katalogu — nic nie jest zapisywane ani
  wysyłane).
- Analiza jest wyłącznie ręczna: „Sprawdź zdjęcie" dla pojedynczego zdjęcia
  albo „Analizuj rejon" dla partii po 4 zdjęcia — żadne wywołanie (w tym
  płatne) nie dzieje się przy samym wczytaniu strony. Zdjęcie trafia jako
  pomniejszona kopia do OpenRouter i wybranego modelu zewnętrznego (serwery
  mogą być poza UE); modele płatne obciążają konto organizacji — wymaga to
  uprzedniej akceptacji administratora.
- Wyniki są **wersjonowane i strukturalne** (migracja `0009_analysis.sql`):
  każda sugestia zapisuje wersję analizy, obserwacje JSON, skrót SHA-256
  przeanalizowanych bajtów oraz znacznik modyfikacji źródła. Zwykła analiza
  rejonu **pomija zdjęcia już przeanalizowane** — ponowne uruchomienie bez
  zmian bajtów nic nie kosztuje; dopiero zmieniona zawartość pliku jest
  analizowana ponownie. „Przeanalizuj wszystkie ponownie" to jawna,
  wymuszona reanaliza.
- Wyniki sprzed wersjonowania (starsze wersje lub brak skrótu) pozostają
  widoczne jako tekst, ale są oznaczone jako nieaktualne — nigdy zielone —
  i **nie są automatycznie odnawiane** (brak samoczynnych opłat); odświeża
  je wyłącznie jawna reanaliza.
- Znacznik modyfikacji zdjęcia jest pomocniczy: gdy jest nieznany lub
  zmieniony, system porównuje skrót bajtów zamiast ufać samej dacie — unika
  to zarówno zbędnych opłat, jak i pominięcia podmienionego pliku. Odwrotnie:
  **niezmieniony, znany znacznik czasu oznacza pominięcie bez porównywania
  bajtów** — jeśli źródło podmieniłoby plik z zachowaniem daty, analiza
  partii tego nie wykryje (wykrywa ją dopiero jawna reanaliza).
- Przycisk „Sprawdź zdjęcie" / „Przeanalizuj zdjęcie ponownie" **zawsze**
  wywołuje model dla bieżącego zdjęcia — bez pamięci podręcznej — i przy
  modelu płatnym zawsze generuje koszt.
- Deterministyczne reguły (progi przykrycia 40/60/80 cm (od wierzchu najwyższego pakietu do nawierzchni; kod MG/RT jest traktowany jak OR/RT), marker, zgodność
  kodu pakietu i serii mikrorurki z planem) mogą wyłącznie **obniżyć**
  werdykt „bez uwag" do „wymaga uwagi" — nigdy odwrotnie — i nie zmieniają
  ręcznej decyzji inspektora. Poprzednie wersje sugestii zapisuje
  `photo_suggestion_history` przy każdej zmianie treści analizy.
- Wymaga sekretu serwerowego `OPENROUTER_API_KEY` (zob. `.env.example`,
  nigdy `NEXT_PUBLIC_`) oraz migracji `0002_vision.sql` i
  `0009_analysis.sql`. Bez klucza analiza jest niedostępna; zdjęcia plików
  lokalnych i konta grup nie mają dostępu do analizy.
- Konto OpenRouter i wybór modelu wymagają akceptacji polityki prywatności
  dostawcy przez właściciela organizacji.

## Wdrożenie

Docelowy układ: repozytorium na GitHub + Supabase Free (region
Frankfurt). Kroki pierwszej instalacji — `supabase/README.md`.
Hosting Vercel/`vercel.json` (region `fra1`) pozostaje opcją na później.

Zdjęcia pochodzą z DeepUp: synchronizacja zapisuje metadane
(`photos.object_path` = `deepup:<fid>`), a oryginały są pobierane
na żądanie przez API i nigdzie nie archiwizowane. Plan budowy pochodzi
z QFieldCloud — synchronizacja importuje warstwę Adressen z geopakietu
projektu do `plan_addresses` i dopina `photos.expected_color`.

## Geometria DeepUp (warstwy)

- „Synchronizuj geometrię" w panelu „Projekty" importuje 11 warstw WFS
  (trasy, wykopy, głębokość, nawierzchnie, technologie, markery, rury,
  połączenia, punkty adresowe, węzły) — każdą osobnym wywołaniem,
  sekwencyjnie. Zalecana kolejność przy pierwszym uruchomieniu: najpierw
  synchronizacja zdjęć, potem geometrii. Żadne wywołanie AI nie jest
  związane z tym importem.
- Import jest nieufny: stronicowanie WFS wymaga stabilnej liczby obiektów,
  unikalnych `fid` i zgodności projektu — duplikat, brak strony albo obcy
  obiekt przerywają synchronizację zamiast zapisać niekompletne dane.
- Każda warstwa jest zapisywana jako **niezmienna migawka** nazwana skrótem
  SHA-256 treści; wskaźnik `deepup_layers` przełącza się dopiero po
  zweryfikowaniu kompletności zapisu, więc nieudana synchronizacja zostawia
  poprzednią wersję nietkniętą. Koszt: stare migawki nie są usuwane
  automatycznie (retencja do ręcznego czyszczenia w przyszłości).
- Pokrycie jest ograniczone do atrybutów z listy dozwolonej
  (`lib/deepup-layers.ts`); wysokość (Z) geometrii XYZ jest ignorowana,
  obiekty bez geometrii są zachowane i liczone osobno — brak geometrii
  nie oznacza braku obiektu w terenie. Import nie udowadnia kompletności
  dokumentacji budowy.

## Kompletność dokumentacji

- Przycisk „Kompletność" w warsztacie (projekty powiązane z DeepUp) otwiera
  ocenę pokrycia dokumentacji na podstawie zsynchronizowanej geometrii
  (migracja 0012, funkcja `documentation_input`). Tematy: przykrycie,
  zagęszczanie, taśma, markery, połączenia, krańce rur, przyłącza,
  geolokalizacja.
- Ocena działa wyłącznie na ostatniej **opublikowanej** migawce geometrii i
  wymaga wcześniej: synchronizacji zdjęć oraz synchronizacji geometrii —
  niepełny zestaw warstw albo rozbieżna liczba zdjęć przerywa ocenę
  komunikatem zamiast dać fałszywy wynik.
- Korytarz 5 m wokół obiektu służy tylko do wyszukiwania zdjęć —
  nie potwierdza przypisania zdjęcia do obiektu. Kilometraż liczony jest od
  początku pojedynczej trasy; końcówki krótsze niż interwał nie dostają
  oceny. Stany to sygnały do weryfikacji człowieka — nigdy decyzja
  odbiorowa.

## Mapa dokumentacji

- Przycisk „Mapa" w warsztacie (projekty powiązane z DeepUp oraz demo)
  otwiera interaktywną mapę wskazań do kontroli na podstawie funkcji
  `documentation_map` (migracja 0014). Pokazuje wyłącznie braki zdjęć
  w pobliżu i przerwy w pomiarach głębokości — te same wskazania co ocena
  kompletności, ale na tle tras, wykopów i rur.
- Geometria zwracana z serwera jest **uproszczona do wyświetlania**
  (`st_simplify` z tolerancją 0,2 m w lokalnym układzie UTM) i zawiera
  tylko współrzędne — żadne atrybuty obiektów DeepUp nie są ujawniane.
  Uprawnienia i migawka danych są identyczne jak w ocenie kompletności.
- Ograniczenia: wskazania to sygnały do weryfikacji, nie potwierdzone
  braki; obiekty bez geometrii są liczone osobno i nie pojawiają się na
  mapie; podkład OpenStreetMap jest opcjonalny i włączany ręcznie
  (jedynie wtedy przeglądarka kontaktuje się z zewnętrznym serwerem
  kafelków).

## Ograniczenia

- Dane demonstracyjne i wyniki kontroli NIE są dowodem wykonania ani
  protokołem odbioru — raport jest dokumentem roboczym.
- Kontrole „porównanie z planem" używają prostych reguł
  (`lib/inspection.ts`) i dają wyłącznie ostrzeżenia o głębokości wykopu —
  nie potwierdzają przykrycia; brak reguły = brak oceny, nigdy ciche
  zaakceptowanie.
- Bez skonfigurowanego Supabase logowanie i zapis decyzji są niedostępne
  (poza trybem demo).
