import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServiceRoleClient } from '@/lib/supabase/service';
import { criticalLog } from '@/lib/utils/productionLogger';
import { requireTenantAdmin } from '@/lib/billing/auth';
import { createStripeClient } from '@/lib/billing/reconcile';

export async function POST(request: NextRequest) {
  try {
    const tenantId = request.headers.get('x-tenant-id');
    if (!tenantId) {
      return NextResponse.json({ error: 'Tenant não identificado' }, { status: 400 });
    }

    const supabase = createSupabaseServiceRoleClient();
    const { data: org } = await supabase
      .from('organizations')
      .select('stripe_customer_id, slug, subscription_status')
      .eq('id', tenantId)
      .maybeSingle();

    // Com o acesso suspenso o cliente não consegue nem entrar; sem esta exceção ele não
    // teria como pagar. O host vem do middleware/Vercel, não do que o navegador declara.
    const host = request.headers.get('host') || '';
    const isSuspendedTenantPage =
      org?.subscription_status === 'suspended' &&
      host === `${org.slug}.gerenciamentofotovoltaico.com.br`;
    if (!isSuspendedTenantPage) {
      const user = await requireTenantAdmin(request, tenantId);
      if (user instanceof NextResponse) return user;
    }

    if (!org?.stripe_customer_id) {
      return NextResponse.json({ error: 'Nenhuma assinatura encontrada para esta conta' }, { status: 404 });
    }
    const stripe = createStripeClient();
    if (!stripe) return NextResponse.json({ error: 'Stripe não configurado' }, { status: 500 });

    const session = await stripe.billingPortal.sessions.create({
      customer: org.stripe_customer_id,
      return_url: await getReturnUrl(request, host),
    });
    return NextResponse.json({ url: session.url });
  } catch (error: any) {
    criticalLog.error('[BillingPortal] Erro ao abrir o portal', error);
    return NextResponse.json({ error: 'Não foi possível abrir o portal de pagamento' }, { status: 500 });
  }
}

// Só volta para o próprio site, nunca para um endereço externo enviado na requisição.
async function getReturnUrl(request: NextRequest, host: string): Promise<string> {
  const fallback = `${host.startsWith('localhost') ? 'http' : 'https'}://${host}/admin/assinaturas`;
  try {
    const { returnUrl } = await request.json();
    const url = new URL(returnUrl);
    return url.host === host && /^https?:$/.test(url.protocol) ? returnUrl : fallback;
  } catch {
    return fallback;
  }
}
