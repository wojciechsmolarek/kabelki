# Supabase — ręczne provisionowanie

Migracje **nie są uruchamiane automatycznie** i nie wolno ich stosować na
produkcji. Zakładamy ręczną aplikację na projekt testowy/staging w Supabase.

## Co tworzą migracje

1. `supabase/migrations/0001_foundation.sql`:
   - włącza rozszerzenie `postgis` w schemacie `extensions`,
   - tworzy schemat `private` i funkcje pomocnicze (security definer),
   - tworzy wszystkie tabele, indeksy, polityki RLS i trigger `reviews`,
   - tworzy prywatne buckety Storage: `photos`, `thumbs`, `plan-files`
     oraz politykę odczytu obiektów z bucketa `photos`.
2. `supabase/migrations/0002_vision.sql` tworzy
   `vision_settings` (jeden model AI na organizację, zapis tylko przez
   admina organizacji), `photo_suggestions` (zapisane sugestie AI, tylko
   role z prawem recenzji — nigdy grupy), pomocniczą `private.is_org_admin`
   oraz widok `admin_organizations`.

## Pierwsza instalacja (Supabase Free, Frankfurt)

1. Utwórz nowy projekt testowy: plan **Free**, region **Frankfurt (eu-central-1)**.
2. W SQL Editorze uruchom **jednorazowo, w tej kolejności** (wszystkie
   ręcznie, nigdy na produkcji): `supabase/migrations/0001_foundation.sql`,
   `0002_vision.sql`, `0003_deepup.sql`, `0004_returning_policies.sql`,
   `0005_photo_update_policy.sql`, `0006_reviewer_profiles.sql`,
   `0007_plan.sql`, `0008_suggestion_verdict.sql`, `0009_analysis.sql`,
   `0010_deepup_layers.sql`, `0011_rules.sql`, `0012_documentation.sql`, `0013_area_progress.sql` i `0014_documentation_map.sql`.
   Bez `0009_analysis.sql` analiza AI odmawia działania; bez
   `0010_deepup_layers.sql` niedostępna jest synchronizacja geometrii
   warstw DeepUp; bez `0011_rules.sql` reguły kontroli działają wyłącznie
   na wartościach domyślnych; bez `0012_documentation.sql` niedostępna jest
   ocena kompletności dokumentacji; `0013_area_progress.sql` dodaje liczniki
   postępu przeglądu w widoku wyboru rejonu; `0014_documentation_map.sql`
   udostępnia mapę dokumentacji — wymaga wcześniej `0012_documentation.sql`
   oraz co najmniej jednej opublikowanej migawki geometrii (`current_deepup_features`)
   i zdjęć `source='deepup'`. Funkcja `documentation_map` zwraca wyłącznie
   uproszczoną geometrię do wyświetlania (`st_simplify` 0,2 m) i pozycje zdjęć —
   nigdy atrybuty obiektów DeepUp.
3. Wyłącz rejestrację: Authentication → Sign In / Providers →
   „Allow new users to sign up" = off.
4. Utwórz pierwszego użytkownika: Authentication → Users → Add user
   (e-mail + hasło, potwierdź adres e-mail).
5. Skopiuj UID użytkownika z Authentication → Users, w SQL Editorze
   podmień `WSTAW_UID_Z_AUTH` w treści `supabase/bootstrap-admin.sql`
   (podmiana tylko w edytorze — plik w repo zostaje z placeholderem)
   i uruchom. Skrypt zakłada organizację `Instatel` i członkostwo `admin`;
   powtórzenie z tym samym UID niczego nie zmienia. Skrypt odmawia
   dodania kolejnego administratora do istniejącej organizacji.
6. Z dialogu **Connect** projektu przepisz do `.env.local` wartości
   dokładnie pod istniejące zmienne serwera aplikacji:
   `NEXT_PUBLIC_SUPABASE_URL` (Project URL) i
   `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (Publishable key), następnie
   uruchom dev bez nadpisywania zmiennych.
7. Oczekiwany stan startowy: **pusta lista rejonów** do momentu wdrożenia
   prawdziwych danych projektu — aplikacja nie pokazuje sztucznych danych
   poza trybem demo.

## Konta i uprawnienia (brak samorejestracji)

Rejestracja **nie jest wyłączana kodem** — wyłącz ją ręcznie w dashboardzie
Supabase: Authentication → Sign In / Providers → wyłącz „Allow new users to
sign up". Konta zakłada administrator:

1. Authentication → Users → Add user (e-mail + hasło).
2. Utwórz organizację: `insert into organizations (name) values (...)`.
3. Nadaj rolę przez `memberships`:
   - `admin` — pełny wgląd w organizację, `group_id = null`,
   - `controller` — wymaga wiersza w `controller_projects(user_id, project_id)`,
   - `group` — wymaga `group_id` wskazującego grupę **tej samej organizacji**
     (pilnowane kluczem obcym `(organization_id, group_id)`); widoczność
     rejonów przez `group_assignments(group_id, area_id)`.

## Dane

- `projects`, `areas`, `photos` — wypełniane pipeline'ami synchronizacji
  (poza tą aplikacją). `photos.object_path` musi odpowiadać nazwie obiektu
  w buckecie `photos` — inaczej zdjęcie nie będzie dostępne dla klienta.
- `vision_settings` — jeden wiersz na organizację, wybierany wyłącznie przez
  administratora organizacji w aplikacji (panel „Analiza AI"). Model jest
  walidowany względem katalogu OpenRouter.
- `photo_suggestions` — co najwyżej jedna sugestia AI na zdjęcie, zapisywana
  wyłącznie na żądanie („Sprawdź zdjęcie"); nadpisywana przy ponownej
  analizie. Nie modyfikuje `reviews`.

## Analiza AI (OpenRouter)

- Aplikacja wymaga serwerowego `OPENROUTER_API_KEY` (zob. `.env.example` —
  nigdy `NEXT_PUBLIC_`). Bez klucza funkcja jest wyłączona.
- Żadne zdjęcie nie trafia do OpenRouter automatycznie — wyłącznie po
  jawnym potwierdzeniu przez admina lub kontrolera. Wybrany model jest
  odczytywany z `vision_settings` po stronie serwera.
- Konto OpenRouter i model płatny wymagają uprzedniej akceptacji polityki
  prywatności i kosztów dostawcy przez właściciela organizacji; dane mogą
  być przetwarzane poza UE.
- W trybie demo oraz dla plików lokalnych analiza jest niedostępna —
  panel pokazuje wyłącznie podgląd katalogu publicznego.
- `project_links` — mapowanie projektu na zewnętrzne systemy
  (`deepup_id`, `qfield_id`, `layer_mapping`).

## Lokalny development

Aplikacja bez konfiguracji Supabase uruchamia się w trybie demo (tylko
`NODE_ENV=development`). Do pracy z prawdziwym backendem ustaw w `.env.local`:

```
NEXT_PUBLIC_SUPABASE_URL=https://<projekt>.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<klucz publishable>
```

Plik `.env.local` jest w `.gitignore` — nie commitować.
