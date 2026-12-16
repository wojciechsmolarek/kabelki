import { demoAreas } from '@/lib/demo';
import {
  createClient,
  loadAreaPhotos,
  loadAreas,
  supabaseConfigured,
} from '@/lib/supabase';
import { signIn } from './actions';
import { Workbench } from './workbench';

export const dynamic = 'force-dynamic';

function Message({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className="grid min-h-dvh place-items-center bg-paper px-6 font-sans text-ink">
      <div className="w-full max-w-md border border-hairline bg-surface p-8 text-center">
        <h1 className="font-display text-lg font-semibold tracking-tight">
          {title}
        </h1>
        <div className="mt-3 text-sm leading-6 text-ink-soft">{children}</div>
      </div>
    </main>
  );
}

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const params = await searchParams;

  if (
    !process.env.NEXT_PUBLIC_SUPABASE_URL &&
    !process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY &&
    process.env.NODE_ENV === 'development'
  ) {
    return <Workbench areas={demoAreas} demo />;
  }

  if (!supabaseConfigured()) {
    return (
      <Message title="Kabelki · Instatel">
        Aplikacja nie jest skonfigurowana. Skontaktuj się z administratorem.
      </Message>
    );
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (
    authError &&
    authError.name !== 'AuthSessionMissingError' &&
    authError.status !== 401 &&
    authError.status !== 403
  ) {
    return (
      <Message title="Kabelki · Instatel">
        Nie można zweryfikować sesji. Spróbuj ponownie później.
      </Message>
    );
  }

  if (!user) {
    return (
      <main className="grid min-h-dvh place-items-center bg-paper px-6 font-sans text-ink">
        <div className="w-full max-w-sm border border-hairline bg-surface p-8">
          <p className="font-display text-lg font-semibold tracking-tight">
            Kabelki <span className="text-ink-soft">· Instatel</span>
          </p>
          <h1 className="mt-6 font-display text-base font-medium">
            Logowanie
          </h1>
          <form action={signIn} className="mt-4 grid gap-4">
            <div className="grid gap-1.5">
              <label htmlFor="email" className="text-xs font-medium text-ink-soft">
                E-mail
              </label>
              <input
                id="email"
                name="email"
                type="email"
                required
                autoComplete="email"
                className="h-11 w-full border border-hairline bg-surface px-3 text-sm focus-visible:border-cobalt focus-visible:ring-2 focus-visible:ring-cobalt/30"
              />
            </div>
            <div className="grid gap-1.5">
              <label htmlFor="password" className="text-xs font-medium text-ink-soft">
                Hasło
              </label>
              <input
                id="password"
                name="password"
                type="password"
                required
                autoComplete="current-password"
                className="h-11 w-full border border-hairline bg-surface px-3 text-sm focus-visible:border-cobalt focus-visible:ring-2 focus-visible:ring-cobalt/30"
              />
            </div>
            {params.error === 'login' && (
              <p role="alert" className="border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger">
                Logowanie nie powiodło się. Sprawdź dane i spróbuj ponownie.
              </p>
            )}
            <button
              type="submit"
              className="h-11 w-full bg-cobalt text-sm font-medium text-white hover:bg-cobalt-ink focus-visible:ring-2 focus-visible:ring-cobalt/40"
            >
              Zaloguj się
            </button>
          </form>
        </div>
      </main>
    );
  }

  let areas;
  try {
    areas = await loadAreas();
    // The first area arrives with its photos; other areas load on demand.
    if (areas.length > 0) {
      areas[0].photos = await loadAreaPhotos(supabase, areas[0].id);
    }
  } catch {
    return (
      <Message title="Kabelki · Instatel">
        Nie można wczytać danych. Spróbuj ponownie później.
      </Message>
    );
  }

  return <Workbench areas={areas} demo={false} />;
}
