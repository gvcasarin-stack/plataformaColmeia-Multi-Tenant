import { createSupabaseBrowserClient } from '@/lib/supabase/client';

/** fetch com o token da sessão: neste projeto ela não chega ao servidor por cookie. */
export async function billingFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const { data: { session } } = await createSupabaseBrowserClient().auth.getSession();
  const headers = new Headers(init.headers);
  headers.delete('Authorization');
  if (session?.access_token) headers.set('Authorization', `Bearer ${session.access_token}`);
  return fetch(url, { ...init, headers });
}
