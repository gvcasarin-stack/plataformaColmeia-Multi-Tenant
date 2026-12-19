import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { createSupabaseServiceRoleClient } from '@/lib/supabase/service';

export interface BillingUser {
  id: string;
  role: string;
  tenantId: string | null;
}

/** Usuário da requisição, com o token validado no Supabase (não apenas decodificado). */
export async function getBillingUser(request: NextRequest): Promise<BillingUser | null> {
  const supabase = createSupabaseServiceRoleClient();
  const authorization = request.headers.get('authorization') || '';
  const token = authorization.toLowerCase().startsWith('bearer ') ? authorization.slice(7).trim() : '';

  const { data, error } = token
    ? await supabase.auth.getUser(token)
    : await createSupabaseServerClient().auth.getUser();
  if (error || !data?.user) return null;

  const { data: profile } = await supabase
    .from('users')
    .select('id, role, tenant_id')
    .eq('id', data.user.id)
    .maybeSingle();
  return profile ? { id: profile.id, role: profile.role, tenantId: profile.tenant_id } : null;
}

const deny = (status: 401 | 403, error: string) =>
  NextResponse.json({ success: false, error }, { status });

export async function requireSuperadmin(request: NextRequest): Promise<BillingUser | NextResponse> {
  const user = await getBillingUser(request);
  if (!user) return deny(401, 'Sessão expirada. Entre novamente.');
  if (user.role !== 'superadmin') return deny(403, 'Acesso restrito a superadmin');
  return user;
}

/** Administrador da própria tenant (superadmin pode operar em qualquer uma). */
export async function requireTenantAdmin(
  request: NextRequest,
  tenantId: string
): Promise<BillingUser | NextResponse> {
  const user = await getBillingUser(request);
  if (!user) return deny(401, 'Sessão expirada. Entre novamente.');
  if (user.role === 'superadmin') return user;
  if (user.tenantId !== tenantId || !['admin', 'owner'].includes(user.role)) {
    return deny(403, 'Apenas o administrador da conta pode acessar a cobrança.');
  }
  return user;
}
