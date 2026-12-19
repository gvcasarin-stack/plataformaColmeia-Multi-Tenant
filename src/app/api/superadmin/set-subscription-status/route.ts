import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServiceRoleClient } from '@/lib/supabase/service';
import { devLog } from '@/lib/utils/productionLogger';
import { requireSuperadmin } from '@/lib/billing/auth';

const ALLOWED_STATUSES = ['active', 'past_due', 'suspended', 'canceled'];

// Ação manual do superadmin para corrigir o status de cobrança de uma tenant
// na hora, sem precisar esperar o próximo sync automático com a Stripe.
export async function POST(request: NextRequest) {
  try {
    const user = await requireSuperadmin(request);
    if (user instanceof NextResponse) return user;

    const supabase = createSupabaseServiceRoleClient();

    const { organizationId, status } = await request.json();

    if (!organizationId || !status) {
      return NextResponse.json({ error: 'organizationId e status são obrigatórios' }, { status: 400 });
    }

    if (!ALLOWED_STATUSES.includes(status)) {
      return NextResponse.json({ error: `status inválido. Use um de: ${ALLOWED_STATUSES.join(', ')}` }, { status: 400 });
    }

    const { data: org, error: updateError } = await supabase
      .from('organizations')
      .update({
        subscription_status: status,
        updated_at: new Date().toISOString(),
        // Reativar recomeça o prazo de 7 dias; sem isso o próximo sync suspenderia de novo.
        ...(status === 'active' && { payment_failure_count: 0, first_payment_failure_at: null }),
      })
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
