/**
 * Confirma o pagamento na volta do checkout, sem depender do webhook.
 *
 * A organização vem da metadata gravada por nós na sessão, e o status vem da assinatura
 * atual. Uma sessão antiga já paga não reativa quem cancelou nem outra organização.
 */
import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServiceRoleClient } from '@/lib/supabase/service';
import { criticalLog } from '@/lib/utils/productionLogger';
import { applyReconciliation, createStripeClient, resolveSubscription } from '@/lib/billing/reconcile';

export async function POST(request: NextRequest) {
  try {
    const { sessionId } = await request.json();
    if (typeof sessionId !== 'string' || !sessionId.startsWith('cs_')) {
      return NextResponse.json({ error: 'sessionId inválido' }, { status: 400 });
    }

    const stripe = createStripeClient();
    if (!stripe) return NextResponse.json({ error: 'Stripe não configurado' }, { status: 500 });

    const session = await stripe.checkout.sessions.retrieve(sessionId);
    if (session.payment_status === 'unpaid') {
      return NextResponse.json({ success: false, error: 'Pagamento não foi aprovado', payment_status: session.payment_status });
    }

    const organizationId = session.metadata?.organizationId;
    const subscriptionId = typeof session.subscription === 'string' ? session.subscription : session.subscription?.id;
    if (!organizationId || !subscriptionId) {
      return NextResponse.json({ error: 'Sessão sem assinatura vinculada' }, { status: 400 });
    }

    const supabase = createSupabaseServiceRoleClient();
    const { data: org } = await supabase.from('organizations').select('*').eq('id', organizationId).maybeSingle();
    if (!org) return NextResponse.json({ error: 'Organização não encontrada' }, { status: 404 });

    const { subscription } = await resolveSubscription(stripe, org, subscriptionId);
    const { plan } = await applyReconciliation(supabase, org.id, subscription, { source: 'webhook' });

    return NextResponse.json({
      success: true,
      message: 'Pagamento sincronizado com sucesso',
      data: { payment_status: session.payment_status, subscription_status: plan.status },
    });
  } catch (error: any) {
    criticalLog.error('[Stripe Sync] Erro ao sincronizar pagamento', error);
    return NextResponse.json({ error: 'Erro interno do servidor' }, { status: 500 });
  }
}
