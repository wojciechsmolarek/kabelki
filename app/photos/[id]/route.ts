import { readPhoto } from '@/lib/photos';
import { createClient, supabaseConfigured } from '@/lib/supabase';

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  if (!supabaseConfigured()) {
    return new Response('Nie znaleziono', { status: 404 });
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return new Response('Brak autoryzacji', { status: 401 });
  }

  const file = await readPhoto(supabase, id);
  if (!file) {
    return new Response('Nie znaleziono', { status: 404 });
  }

  return new Response(file, {
    headers: {
      'Content-Type': file.type,
      'Cache-Control': 'private, no-store',
    },
  });
}
