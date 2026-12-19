/**
 * Webhook da Stripe (https://api.gerenciamentofotovoltaico.com.br/api/webhooks/stripe).
 *
 * O evento serve só de gatilho: o estado gravado vem sempre de uma consulta à assinatura
 * na Stripe. Assim não importa a versão da API, a ordem ou a repetição dos eventos.
 * Em caso de falha responde 500, para a Stripe reenviar.
 */
import { NextRequest, NextResponse } from 'next/server';
import Stripe from 'stripe';
import { createSupabaseServiceRoleClient } from '@/lib/supabase/service';
import { criticalLog } from '@/lib/utils/productionLogger';
import { getCustomerId, getInvoiceSubscriptionId, isTerminal } from '@/lib/billing/stripeStatus';
import {
  alertReplacedSubscription, applyReconciliation, createStripeClient, resolveSubscription,
} from '@/lib/billing/reconcile';
import { SUPERADMIN_PORTAL_URL, escapeHtml, formatBrl, notifySuperadmin } from '@/lib/billing/notify';

export const maxDuration = 60;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(request: NextRequest) {
  const stripe = createStripeClient();
  const endpointSecret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!stripe || !endpointSecret) {
    criticalLog.error('[Stripe Webhook] Chaves da Stripe não configuradas');
    return NextResponse.json({ error: 'Webhook não configurado' }, { status: 500 });
  }

  let event: Stripe.Event;
  try {
    const signature = request.headers.get('stripe-signature') || '';
    event = stripe.webhooks.constructEvent(await request.text(), signature, endpointSecret);
  } catch {
    return NextResponse.json({ error: 'Invalid signature' }, { status: 400 });
  }

  const supabase = createSupabaseServiceRoleClient();
  const { error: claimError } = await supabase
    .from('stripe_webhook_events')
    .insert({ stripe_event_id: event.id, event_type: event.type });
  if (claimError?.code === '23505') {
    return NextResponse.json({ received: true, status: 'already_processed' });
  }
  if (claimError) {
    criticalLog.error(`[Stripe Webhook] Não foi possível registrar o evento (${claimError.code})`);
  }

  try {
    const orgId = await handleEvent(stripe, supabase, event);
    if (orgId && !claimError) {
      await supabase.from('stripe_webhook_events').update({ organization_id: orgId }).eq('stripe_event_id', event.id);
    }
    return NextResponse.json({ received: true });
  } catch (error: any) {
    criticalLog.error(`[Stripe Webhook] Falha em ${event.type} (${event.id})`, error);
    await supabase.from('stripe_webhook_events').delete().eq('stripe_event_id', event.id);
    return NextResponse.json({ error: 'Webhook processing failed' }, { status: 500 });
  }
}

async function handleEvent(stripe: Stripe, supabase: any, event: Stripe.Event): Promise<string | null> {
  const object = event.data.object as any;

  switch (event.type) {
    case 'checkout.session.completed':
    case 'checkout.session.async_payment_succeeded':
      if (object.mode !== 'subscription') return null;
      return reconcile(stripe, supabase, event, {
        subscriptionId: object.subscription, metadata: object.metadata, preferHint: true,
      });

    case 'customer.subscription.created':
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted':
    case 'customer.subscription.paused':
    case 'customer.subscription.resumed':
      return reconcile(stripe, supabase, event, { subscriptionId: object.id, metadata: object.metadata });

    case 'invoice.paid':
    case 'invoice.payment_succeeded':
    case 'invoice.payment_failed': {
      const subscriptionId = getInvoiceSubscriptionId(object);
      if (!subscriptionId) return null;
      return reconcile(stripe, supabase, event, {
        subscriptionId,
        failedAmount: event.type === 'invoice.payment_failed' ? object.amount_due ?? 0 : undefined,
      });
    }

    case 'charge.refunded':
      return alertRefundWithAccess(stripe, supabase, object);

    default:
      return null;
  }
}

async function findOrg(
  supabase: any,
  keys: { subscriptionId?: string | null; organizationId?: string; customerId?: string | null }
) {
  const lookups: [string, string | null | undefined][] = [
    ['stripe_subscription_id', keys.subscriptionId],
    ['id', UUID.test(keys.organizationId || '') ? keys.organizationId : null],
    ['stripe_customer_id', keys.customerId],
  ];
  for (const [column, value] of lookups) {
    if (!value) continue;
    const { data, error } = await supabase.from('organizations').select('*').eq(column, value).limit(1);
    if (error) throw new Error(`Falha ao localizar organização: ${error.message}`);
    if (data?.length) return data[0];
  }
  return null;
}

async function reconcile(
  stripe: Stripe,
  supabase: any,
  event: Stripe.Event,
  opts: {
    subscriptionId?: string | null;
    metadata?: Record<string, string> | null;
    preferHint?: boolean;
    failedAmount?: number;
  }
): Promise<string | null> {
  const org = await findOrg(supabase, {
    subscriptionId: opts.subscriptionId,
    organizationId: opts.metadata?.organizationId,
    customerId: getCustomerId(event.data.object),
  });

  if (!org) {
    if (event.type === 'customer.subscription.deleted') {
      await notifySuperadmin(supabase, {
        subject: '[Billing] Assinatura encerrada na Stripe, mas organização não encontrada',
        template: {
          heading: 'Organização não encontrada', accentColor: '#ef4444',
          bodyHtml: `<p>A Stripe encerrou a assinatura <strong>${escapeHtml(opts.subscriptionId)}</strong>, mas nenhuma organização usa esse identificador.</p>`,
          ctaUrl: SUPERADMIN_PORTAL_URL, ctaLabel: 'Verificar no painel',
        },
        inApp: {
          type: 'warning', title: '[Billing] Assinatura sem organização',
          message: `Assinatura ${opts.subscriptionId} encerrada na Stripe.`,
        },
      });
    }
    return null;
  }

  const { subscription, replaced } = await resolveSubscription(stripe, org, opts.subscriptionId, opts.preferHint);
  if (!subscription) return org.id;

  const isNewSubscription = subscription.id !== org.stripe_subscription_id;
  await applyReconciliation(supabase, org.id, subscription, {
    source: 'webhook',
    // Falha de uma assinatura antiga não conta contra a que está em vigor.
    failedAmount: subscription.id === opts.subscriptionId ? opts.failedAmount : undefined,
    planId: isNewSubscription || opts.preferHint
      ? await findPlanId(supabase, subscription.metadata?.planType || opts.metadata?.planType)
      : null,
  });
  if (replaced) await alertReplacedSubscription(supabase, org, replaced);
  return org.id;
}

async function findPlanId(supabase: any, planType?: string): Promise<string | null> {
  if (!planType) return null;
  const { data } = await supabase
    .from('plans').select('id').eq('plan_code', planType).eq('is_active', true).maybeSingle();
  return data?.id ?? null;
}

// Reembolso não encerra a assinatura: avisa quando o cliente segue com acesso.
async function alertRefundWithAccess(stripe: Stripe, supabase: any, charge: any): Promise<string | null> {
  const org = await findOrg(supabase, { customerId: getCustomerId(charge) });
  if (!org) return null;

  const { subscription } = await resolveSubscription(stripe, org);
  if (!subscription || isTerminal(subscription.status)) return org.id;

  const refunded = `${formatBrl(charge.amount_refunded)} de ${formatBrl(charge.amount)}`;
  await notifySuperadmin(supabase, {
    subject: `[Billing] Cliente reembolsado continua com assinatura — ${org.name}`,
    template: {
      heading: 'Cliente reembolsado continua com assinatura', accentColor: '#f59e0b',
      bodyHtml: `<p><strong>Cliente:</strong> ${escapeHtml(org.name)}<br/><strong>Total reembolsado nesta cobrança:</strong> ${refunded}</p><p>O reembolso não encerra a assinatura. Se a intenção era encerrar o acesso, cancele a assinatura <strong>imediatamente</strong> na Stripe. Se foi só um ajuste ou desconto, ignore este aviso.</p>`,
      ctaUrl: `https://dashboard.stripe.com/subscriptions/${subscription.id}`, ctaLabel: 'Ver assinatura na Stripe',
    },
    inApp: {
      type: 'warning', title: `[Billing] Reembolsado, mas com assinatura — ${org.name}`,
      message: `Reembolso de ${refunded}. A assinatura não foi encerrada.`, data: { orgId: org.id },
    },
  });
  return org.id;
}
