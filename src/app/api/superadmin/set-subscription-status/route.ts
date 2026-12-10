import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServiceRoleClient } from '@/lib/supabase/service';
import { devLog } from '@/lib/utils/productionLogger';

const ALLOWED_STATUSES = ['active', 'past_due', 'suspended', 'canceled'];

// Ação manual do superadmin para corrigir o status de cobrança de uma tenant
// na hora, sem precisar esperar o próximo sync automático com a Stripe.
export async function POST(request: NextRequest) {
  try {
    const tenantId = request.headers.get('x-tenant-id');
    if (!tenantId) {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    }

    const supabase = createSupabaseServiceRoleClient();

    const authHeader = request.headers.get('authorization');
    if (authHeader) {
      const token = authHeader.replace('Bearer ', '');
      const { data: { user } } = await supabase.auth.getUser(token);
      if (user) {
        const { data: profile } = await supabase
          .from('profiles')
          .select('role')
          .eq('id', user.id)
          .single();
        if (profile?.role !== 'superadmin') {
          return NextResponse.json({ error: 'Acesso restrito a superadmin' }, { status: 403 });
        }
      }
    }

    const { organizationId, status } = await request.json();

    if (!organizationId || !status) {
      return NextResponse.json({ error: 'organizationId e status são obrigatórios' }, { status: 400 });
    }

    if (!ALLOWED_STATUSES.includes(status)) {
      return NextResponse.json({ error: `status inválido. Use um de: ${ALLOWED_STATUSES.join(', ')}` }, { status: 400 });
    }

    const { data: org, error: updateError } = await supabase
      .from('organizations')
      .update({ subscription_status: status, updated_at: new Date().toISOString() })
      .eq('id', organizationId)
      .select('id, name, subscription_status')
      .single();

    if (updateError || !org) {
      devLog.error('[SetSubscriptionStatus] Erro ao atualizar organização:', updateError);
      return NextResponse.json({ error: updateError?.message || 'Organização não encontrada' }, { status: 500 });
    }

    devLog.log('[SetSubscriptionStatus] Status alterado manualmente:', { orgId: org.id, name: org.name, status });

    return NextResponse.json({ success: true, organization: org });
  } catch (error: any) {
    devLog.error('[SetSubscriptionStatus] Erro:', error.message);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
