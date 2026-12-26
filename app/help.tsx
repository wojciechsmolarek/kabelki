'use client';

import { CircleHelp, Search, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { defaults, routeNotes, type Rules } from '@/lib/rules';
import styles from './help.module.css';

type Item = { title: string; text?: string; steps?: string[] };
type Section = { title: string; items: Item[] };

const fold = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replaceAll('ł', 'l');

export function Help({ rules, project }: { rules?: Rules; project?: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const article = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);

  const r = rules ?? defaults;
  const sections: Section[] = [
    {
      title: 'Od czego zacząć?',
      items: [
        {
          title: 'Przegląd projektu',
          text:
            'Link „Przegląd projektu” obok logo otwiera podsumowanie: postęp decyzji, ' +
            'rejony z uwagami i mapę wskazań. Kliknięcie rejonu przechodzi do jego zdjęć, ' +
            'a „Pierwsza uwaga” do konkretnego zdjęcia. To podgląd pracy, nie lista usterek.',
        },
        {
          title: 'Rejon a projekt',
          text:
            'Rejon to ulica lub odcinek wybrany u góry ekranu. Projekt obejmuje wszystkie jego rejony.',
          steps: [
            'Analiza AI — sprawdź bieżące zdjęcie lub zdjęcia z rejonu. Analiza może być płatna.',
            'Raport — zobacz zapisane decyzje dla całego rejonu.',
            'Mapa dokumentacji — znajdź na planie budowy miejsca wymagające sprawdzenia.',
            'Kompletność — sprawdź, jakich zdjęć szukać przy konkretnym obiekcie lub na odcinku trasy.',
          ],
        },
        {
          title: 'Jak sprawdzić rejon',
          steps: [
            'Kliknij nazwę rejonu u góry. Wpisz ulicę lub miejscowość i wybierz wynik.',
            'Włącz filtr „Do sprawdzenia” — zobaczysz tylko zdjęcia bez decyzji.',
            'Oceń każde zdjęcie i zapisz decyzję („Zapisz i dalej”).',
            'Pasek postępu w wyborze rejonu pokazuje zapisane decyzje.',
            'Na koniec otwórz „Raport” i wydrukuj lub zapisz PDF.',
          ],
        },
        {
          title: 'Kto co widzi',
          text:
            'Kontroler ocenia zdjęcia i zapisuje decyzje. Administrator widzi dodatkowo panel „Projekty” ' +
            'i wytyczne. Grupa robocza może oglądać, ale nie zapisywać. Aby wrócić do listy rejonów, ' +
            'kliknij nazwę rejonu u góry — wybór i decyzje zostają. Filtr „Do sprawdzenia” w wyborze ' +
            'rejonu pokazuje rejony ze zdjęciami bez decyzji.',
        },
      ],
    },
    {
      title: 'Rejony i zdjęcia',
      items: [
        {
          title: 'Szukaj rejonu',
          text:
            'Wpisz ulicę, miejscowość lub projekt — kilka słów działa naraz, bez znaków diakrytycznych ' +
            'i z „ß” jako „ss”. Wyniki sortowane są po nazwie z uwzględnieniem numerów.',
        },
        {
          title: 'Ulubione i ostatnie',
          text:
            'Gwiazdka przy rejonie dodaje go do „Ulubione” — nie zmienia wybranego rejonu. ' +
            'Alt+Enter przełącza gwiazdkę dla podświetlonego wiersza. „Ostatnie” pokazuje do 5 ' +
            'niedawno otwartych rejonów. Liczniki pokazują decyzje zapisane przez ludzi — ' +
            'nie są miarą kompletności dokumentacji.',
        },
        {
          title: 'Gdzie to jest zapisane',
          text:
            'Ulubione, ostatnie i ostatnio oglądane zdjęcie są zapamiętywane w przeglądarce ' +
            'na Twoim koncie — nie trafiają na serwer i nie pojawiają się u innych.',
        },
        {
          title: 'Praca ze zdjęciem',
          text:
            'Szukaj zdjęć po adresie lub kategorii. Strzałki lub lista zmieniają zdjęcie, ' +
            'przyciski powiększenia zbliżają detal. „Kopiuj link do zdjęcia” daje adres, który ' +
            'otwiera dokładnie ten rejon i to zdjęcie — tylko dla zalogowanych z dostępem. ' +
            'Linki nie zawierają filtrów ani plików lokalnych.',
        },
      ],
    },
    {
      title: 'Decyzje i postęp',
      items: [
        {
          title: 'Znaczenie statusów',
          steps: [
            'Zgodne — zdjęcie pokazuje wymagany element i wygląda poprawnie.',
            'Do uzupełnienia — czegoś brakuje na zdjęciu, np. nie widać miarki.',
            'Do poprawy — masz dowód wady wykonania, np. po potwierdzeniu adresu i planu widać inny kolor mikrorurki niż w QField.',
            'Do wyjaśnienia — zdjęcie nie pozwala rozstrzygnąć sprawy, np. nie wiadomo, czy łata stoi na pakiecie, czy na dnie wykopu.',
            'Do sprawdzenia — jeszcze bez decyzji.',
          ],
        },
        {
          title: 'Zapisywanie',
          text:
            '„Zapisz i dalej” zapisuje decyzję i przechodzi do następnego zdjęcia bez decyzji ' +
            'w bieżącym filtrze. Istniejącą decyzję można zmienić — wybierz nowy status i zapisz. ' +
            'Notatka może mieć do 2000 znaków. Odświeżenie strony usuwa niezapisane zmiany. ' +
            'Wynik analizy AI nigdy nie jest sam w sobie decyzją.',
        },
      ],
    },
    {
      title: 'Mapa dokumentacji',
      items: [
        {
          title: 'Co pokazuje',
          text:
            'Mapa działa w zakresie całego projektu i pokazuje tylko wskazania do kontroli: ' +
            'czerwone — brak zdjęć w pobliżu obiektu, bursztynowe — zdjęcia są w pobliżu, ale żadne ' +
            'nie jest oznaczone jako pomiar. Brak zdjęcia nie oznacza, że pracy nie wykonano. ' +
            'To wycinek dokumentacji, nie pełna ocena.',
        },
        {
          title: 'Jak czytać oznaczenia',
          text:
            'Korytarz wyszukiwania zdjęć to 5 m od obiektu — to obszar poszukiwania dowodów, ' +
            'nie tolerancja wykonania. Odcinki w metrach liczone są od początku trasy DeepUp, ' +
            'nie od początku ulicy. „fid” to identyfikator obiektu DeepUp.',
        },
        {
          title: 'Obsługa',
          text:
            'Wybieraj wskazanie z listy albo klikając punkt lub odcinek na mapie. Filtry tematu i stanu ' +
            'zawężają listę. Przełączniki warstw pokazują trasy, wykopy i rury. Niebieskie punkty ' +
            'to zdjęcia w pobliżu wybranego wskazania — kliknięcie otwiera je w nowej karcie. ' +
            '„Pokaż całość” dopasowuje widok do całego projektu. Podkład OpenStreetMap jest ' +
            'opcjonalny i zewnętrzny — dopiero jego włączenie wysyła zapytania poza aplikację.',
        },
      ],
    },
    {
      title: 'Kompletność',
      items: [
        {
          title: 'Tematy kontroli',
          text:
            'Ocena sprawdza osobno: przykrycie, zagęszczanie, taśmę, markery, połączenia rur, ' +
            'początek i koniec rury, przyłącza oraz geolokalizację zdjęć.',
        },
        {
          title: 'Cztery stany',
          steps: [
            'Bez zdjęć w pobliżu — w korytarzu 5 m nie ma żadnego zdjęcia.',
            'Do weryfikacji — zdjęcia są blisko, ale trzeba potwierdzić ich treść, liczbę lub powiązanie z obiektem.',
            'Możliwe dowody — kandydat wskazany przez kategorię DeepUp lub analizę AI.',
            'Niepełne dane — brak geometrii, GPS albo zbyt krótki odcinek do oceny.',
          ],
        },
        {
          title: 'Przykłady',
          text:
            'Przy wymaganiu jednego zdjęcia co 50 m pomiary na 10. i 90. metrze trafiają do dwóch ' +
            'kolejnych przedziałów. Między nimi jest jednak 80 m przerwy. Sprawdź inne ujęcia z tego ' +
            'odcinka. To samo zdjęcie może leżeć blisko kilku obiektów i nie potwierdza automatycznie ' +
            'żadnego z nich. Krótkie końcówki trasy i zdjęcia bez GPS dostają stan „niepełne dane”.',
        },
      ],
    },
    {
      title: 'Wytyczne i QField',
      items: [
        {
          title: project ? `Reguły projektu „${project}”` : 'Reguły domyślne',
          steps: routeNotes(r),
        },
        {
          title: 'Jak czytać wymiary',
          text:
            'Przykrycie mierzy się od wierzchu najwyższego pakietu rur w górę — nie od spodu wykopu. ' +
            'Obsypka i podsypka to warstwy piasku wokół pakietu, osobne od przykrycia.',
        },
        {
          title: 'Oznaczenia pakietów w QField',
          text:
            'OR/OR oznacza magentę. OR/WS to biały pasek, OR/SW czarny, a OR/RT i MG/RT ' +
            'oznaczają ten sam czerwony pasek. Kolor mikrorurki klienta sprawdź osobno w planie ' +
            'dla właściwego adresu.',
        },
        {
          title: 'Przyłącze',
          text:
            'Nie ustalaj aktywności klienta na podstawie zdjęcia. Jeśli adres lub przypisanie ' +
            'do planu jest niepewne, wybierz „Do wyjaśnienia” i opisz wątpliwość.',
        },
        {
          title: 'Zagęszczanie',
          text:
            'Zdjęcie wsypywanego kruszywa pokazuje zasypywanie. Pracująca zagęszczarka dokumentuje ' +
            'proces zagęszczania. Wynik badania płytą dokumentuje parametry gruntu. ' +
            'To trzy różne rodzaje dowodów.',
        },
      ],
    },
    {
      title: 'Analiza AI',
      items: [
        {
          title: 'Pojedyncze zdjęcie a rejon',
          text:
            'W panelu „Analiza AI” wybierz „Sprawdź zdjęcie” lub „Analizuj rejon”. Otwarcie panelu ' +
            'nie wysyła zdjęć do analizy. Nowe wywołania OpenRouter mogą kosztować. Analiza rejonu ' +
            'korzysta z zapisanych wyników, gdy są aktualne. „Przeanalizuj wszystkie ponownie” ' +
            'wymusza nową analizę. Nie zamykaj okna w trakcie pracy.',
        },
        {
          title: 'Jak czytać wynik',
          text:
            '„AI: do uwagi” obejmuje ostrzeżenia, nieczytelne ujęcia i nieaktualne wyniki, ' +
            'np. po zmianie zdjęcia. „AI: bez analizy” oznacza brak werdyktu. „AI: bez uwag” ' +
            'nie jest decyzją odbiorową. Ocenę zapisuje kontroler.',
        },
      ],
    },
    {
      title: 'Raport i PDF',
      items: [
        {
          title: 'Co zawiera',
          text:
            'Raport obejmuje cały wybrany rejon — wszystkie jego zdjęcia, niezależnie od ' +
            'bieżącego filtru kolejki. Nie obejmuje innych rejonów projektu. Zawiera decyzje ' +
            'z notatkami i listę kontrolną wytycznych; wyniki AI są pokazane osobno.',
        },
        {
          title: 'Druk i PDF',
          text:
            'Przycisk druku otwiera okno drukowania przeglądarki — wybierz „Zapisz jako PDF”, ' +
            'aby otrzymać plik. „Wróć” przenosi z powrotem do warsztatu bez utraty pracy.',
        },
      ],
    },
    {
      title: 'Projekty i problemy',
      items: [
        {
          title: 'Synchronizacja (administrator)',
          text:
            'W panelu „Projekty” najpierw synchronizuj zdjęcia z DeepUp, potem geometrię warstw. ' +
            'Powiązanie z QFieldCloud i synchronizacja planu działają osobno dla każdego projektu.',
        },
        {
          title: 'Wytyczne i reguły',
          text:
            'Reguły dziedziczone są z organizacji; projekt może nadpisać wybrane wartości. ' +
            'Każda zmiana tworzy nową wersję — historia jest zachowana.',
        },
        {
          title: 'Coś nie działa',
          steps: [
            'Poproś administratora o sprawdzenie roli i przypisania do projektu.',
            'Zdjęcia się nie wczytują — użyj przycisku ponowienia w widoku rejonu.',
            'Puste wyniki — zmień wyszukiwanie lub filtr; zdjęcia bez GPS nie mają oceny pozycji.',
            'Zapisz decyzję przed odświeżeniem strony.',
            'Decyzje w demo zostają w przeglądarce. Własne zdjęcia lokalne i ich oceny znikają ' +
            'po odświeżeniu — wcześniej zapisz raport.',
          ],
        },
      ],
    },
  ];

  const words = fold(query).trim().split(/\s+/).filter(Boolean);
  const filtered = words.length
    ? sections.filter((s) => {
        const hay = fold(
          s.title +
            ' ' +
            s.items.map((i) => `${i.title} ${i.text ?? ''} ${(i.steps ?? []).join(' ')}`).join(' '),
        );
        return words.every((w) => hay.includes(w));
      })
    : sections;
  const shown = filtered[Math.min(active, filtered.length - 1)];

  const openDialog = () => {
    setQuery('');
    setActive(0);
    dialog.current?.showModal();
    input.current?.focus();
  };
  const choose = (i: number) => {
    setActive(i);
    article.current?.scrollTo({ top: 0 });
  };

  return (
    <>
      <button
        ref={trigger}
        type="button"
        onClick={openDialog}
        className="flex h-11 items-center gap-1.5 rounded-md border border-hairline bg-surface px-3 text-sm text-ink-soft hover:bg-paper hover:text-ink"
      >
        <CircleHelp className="size-4" aria-hidden="true" />
        Pomoc
      </button>
      <dialog
        ref={dialog}
        aria-label="Pomoc"
        className={styles.dialog}
        onClose={() => trigger.current?.focus()}
      >
        <div className={styles.head}>
          <h2 className={styles.title}>Pomoc</h2>
          <button
            type="button"
            aria-label="Zamknij"
            onClick={() => dialog.current?.close()}
            className={styles.close}
          >
            <X className="size-5" aria-hidden="true" />
          </button>
        </div>
        <div className={styles.searchRow}>
          <div className={styles.searchBox}>
            <Search className={`${styles.searchIcon} size-4`} aria-hidden="true" />
            <input
              ref={input}
              type="search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActive(0);
              }}
              placeholder="Szukaj w pomocy"
              aria-label="Szukaj w pomocy"
              className={styles.search}
            />
            {query && (
              <button
                type="button"
                aria-label="Wyczyść wyszukiwanie"
                onClick={() => {
                  setQuery('');
                  setActive(0);
                  input.current?.focus();
                }}
                className={styles.clear}
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            )}
          </div>
          {filtered.length > 0 && (
            <select
              aria-label="Wybierz temat"
              value={filtered.indexOf(shown)}
              onChange={(e) => choose(Number(e.target.value))}
              className={styles.topicSelect}
            >
              {filtered.map((s, i) => (
                <option key={s.title} value={i}>
                  {s.title}
                </option>
              ))}
            </select>
          )}
        </div>
        <div className={styles.body}>
          <nav className={styles.rail} aria-label="Tematy pomocy">
            {filtered.map((s, i) => (
              <button
                key={s.title}
                type="button"
                aria-current={s === shown}
                onClick={() => choose(i)}
                className={styles.topicBtn}
              >
                {s.title}
              </button>
            ))}
          </nav>
          {shown ? (
            <div
              ref={article}
              key={shown.title}
              tabIndex={0}
              className={styles.article}
            >
              <h2>{shown.title}</h2>
              {shown.items.map((item) => (
                <section key={item.title}>
                  <h3>{item.title}</h3>
                  {item.text && <p>{item.text}</p>}
                  {item.steps && (
                    <ol>
                      {item.steps.map((s) => (
                        <li key={s}>{s}</li>
                      ))}
                    </ol>
                  )}
                </section>
              ))}
              {!rules && shown.title === 'Wytyczne i QField' && (
                <p className={styles.meta}>
                  Pokazano wartości domyślne reguł — projekt może je nadpisywać.
                </p>
              )}
            </div>
          ) : (
            <p className={styles.empty} role="status">
              Brak wyników dla „{query}”. Zmień lub wyczyść wyszukiwanie.
            </p>
          )}
        </div>
      </dialog>
    </>
  );
}
