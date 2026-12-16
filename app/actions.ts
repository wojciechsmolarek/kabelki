'use server';

import { redirect } from 'next/navigation';
import { isDecision, type Decision } from '@/lib/inspection';
import { createClient, supabaseConfigured } from '@/lib/supabase';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function signIn(formData: FormData) {
  if (!supabaseConfigured()) redirect('/');
  const email = String(formData.get('email') ?? '');
  const password = String(formData.get('password') ?? '');

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  redirect(error ? '/?error=login' : '/');
}

export async function signOut() {
  if (!supabaseConfigured()) redirect('/');
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect('/');
}

export async function saveReview(
  photoId: string,
  decision: Decision,
): Promise<boolean> {
  if (!supabaseConfigured()) return false;
  if (!UUID_RE.test(photoId) || !isDecision(decision)) return false;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return false;

  const { error } = await supabase.from('reviews').upsert(
    {
      photo_id: photoId,
      reviewer_id: user.id,
      decision: decision.status,
      note: decision.note,
    },
    { onConflict: 'photo_id' },
  );
  return !error;
}
