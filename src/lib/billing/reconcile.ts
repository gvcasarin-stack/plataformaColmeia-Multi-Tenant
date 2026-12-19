import Stripe from 'stripe';
import { criticalLog } from '@/lib/utils/productionLogger';
import { formatSubscriptionStatus } from '@/lib/services/billingEmailTemplates';
import { BillingPlan, getCustomerId, isTerminal, planBillingUpdate } from './stripeStatus';
import {
  Notice, escapeHtml, formatBrl, formatDate, notifySuperadmin, notifyTenant, tenantPortalUrl,
} from './notify';

type Source = 'webhook' | 'sync';

export function createStripeClient(): Stripe | null {
  const key = process.env.STRIPE_SECRET_KEY;
  // O SDK só tipa a versão mais nova; o projeto consulta a Stripe nesta desde o início.
  return key ? new Stripe(key, { apiVersion: '2024-12-18.acacia' as any }) : null;
}

async function loadOrg(supabase: any, orgId: string): Promise<any | null> {
  const { data, error } = await supabase.from('organizations').select('*').eq('id', orgId).maybeSingle();
  if (error) throw new Error(`Falha ao ler organização: ${error.message}`);
  return data;
}

/**
 * Assinatura que vale para a organização. Uma assinatura antiga encerrada nunca derruba
 * quem já tem outra em vigor (cliente que cancelou e assinou de novo).
 */
export async function resolveSubscription(
  stripe: Stripe,
  org: any,
  hintId?: string | null,
  preferHint = false
): Promise<{ subscription: any | null; replaced: any | null }> {
  const currentId: string | null = org.stripe_subscription_id;
  const current = currentId ? await stripe.subscriptions.retrieve(currentId) : null;
  const hint = hintId && hintId !== currentId ? await stripe.subscriptions.retrieve(hintId) : null;

  if (hint && preferHint && !isTerminal(hint.status)) {
    return { subscription: hint, replaced: current && !isTerminal(current.status) ? current : null };
  }
  if (current && !isTerminal(current.status)) return { subscription: current, replaced: null };
  if (hint && !isTerminal(hint.status)) return { subscription: hint, replaced: null };

  const customerId = org.stripe_customer_id || getCustomerId(current) || getCustomerId(hint);
  if (customerId) {
    const { data } = await stripe.subscriptions.list({ customer: customerId, status: 'active', limit: 1 });
    if (data.length) return { subscription: data[0], replaced: null };
  }
  return { subscription: current || hint, replaced: null };
}

// Grava só se ninguém alterou o estado desde a leitura. A Stripe dispara vários eventos ao
// mesmo tempo para o mesmo pagamento; sem isso, cada um mandaria o seu próprio e-mail.
async function compareAndSwap(supabase: any, org: any, update: Record<string, any>): Promise<boolean> {
  let query = supabase
    .from('organizations')
    .update({ ...update, updated_at: new Date().toISOString() })
    .eq('id', org.id);
  const guards = ['subscription_status', 'payment_failure_count', 'stripe_subscription_id'];
  if ('subscription_cancel_at' in org) guards.push('subscription_cancel_at');
  for (const column of guards) {
    query = org[column] === null || org[column] === undefined
      ? query.is(column, null)
      : query.eq(column, org[column]);
  }
  const { data, error } = await query.select('id');
  if (error) throw new Error(`Falha ao gravar organização: ${error.message}`);
  return (data || []).length > 0;
}

// Inadimplência que o sync descobriu sozinho: o webhook não avisou, então o cliente
// precisa receber o aviso e o prazo antes de qualquer suspensão.
export const isUnannouncedFailure = (org: any, source: Source) =>
  source === 'sync' && (org.payment_failure_count ?? 0) === 0;

export interface ReconcileResult {
  org: any;
  plan: BillingPlan;
  previousStatus: string | null;
  previousCancelAt: string | null;
}

export async function applyReconciliation(
  supabase: any,
  orgId: string,
  subscription: any,
  opts: { source: Source; failedAmount?: number; planId?: string | null }
): Promise<ReconcileResult> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const org = await loadOrg(supabase, orgId);
    if (!org) throw new Error('Organização não encontrada');

    const plan = planBillingUpdate(org, subscription, {
      now: new Date(),
      paymentFailed: opts.failedAmount !== undefined || isUnannouncedFailure(org, opts.source),
    });
    if (opts.planId && opts.planId !== org.plan_id) plan.update.plan_id = opts.planId;

    const result: ReconcileResult = {
      org, plan,
      previousStatus: org.subscription_status,
      previousCancelAt: org.subscription_cancel_at ?? null,
    };
    if (Object.keys(plan.update).length === 0) return result;
    if (await compareAndSwap(supabase, org, plan.update)) {
      await announce(supabase, result, opts);
      return result;
    }
  }
  throw new Error('Organização alterada por outro processo durante a atualização');
}

function composeNotices({ org, plan, previousStatus, previousCancelAt }: ReconcileResult, failedAmount?: number) {
  const name = escapeHtml(org.name);
  const ctaUrl = tenantPortalUrl(org.slug);
  const statusChanged = plan.status !== previousStatus;
  let tenant: Notice | null = null;
  let admin: { title: string; detail: string; severe?: boolean } | null = null;

  if (statusChanged && plan.status === 'canceled') {
    tenant = {
      subject: 'Assinatura encerrada',
      template: {
        heading: 'Assinatura encerrada', accentColor: '#ef4444',
        bodyHtml: `<p>Olá,</p><p>A assinatura de <strong>${name}</strong> foi encerrada e o acesso ao painel foi finalizado.</p><p>Se quiser voltar, é só assinar novamente pelo botão abaixo.</p>`,
        ctaUrl, ctaLabel: 'Assinar novamente',
      },
      inApp: { type: 'error', title: 'Assinatura encerrada', message: 'Sua assinatura foi encerrada.' },
    };
    admin = { title: 'Assinatura encerrada', detail: 'O acesso ao painel foi bloqueado.', severe: true };
  } else if (statusChanged && plan.status === 'suspended') {
    tenant = {
      subject: 'Acesso suspenso por falta de pagamento',
      template: {
        heading: 'Acesso suspenso', accentColor: '#ef4444',
        bodyHtml: `<p>Olá,</p><p>Não conseguimos confirmar o pagamento da assinatura de <strong>${name}</strong> e o acesso ao painel foi <strong>suspenso</strong>.</p><p>O acesso volta automaticamente assim que o pagamento for confirmado.</p>`,
        ctaUrl, ctaLabel: 'Regularizar pagamento',
      },
      inApp: { type: 'warning', title: 'Acesso suspenso por falta de pagamento', message: 'Regularize o pagamento para restaurar o acesso.' },
    };
    admin = { title: 'Acesso suspenso por falta de pagamento', detail: `Falhas de cobrança registradas: ${plan.failureCount}.`, severe: true };
  } else if (plan.registeredFailure && plan.status === 'past_due') {
    const deadline = formatDate(plan.deadline!);
    const amount = failedAmount ? ` de <strong>${formatBrl(failedAmount)}</strong>` : '';
    tenant = {
      subject: plan.failureCount > 1 ? 'Nova tentativa de cobrança falhou' : 'Problema no pagamento da sua assinatura',
      template: {
        heading: 'Problema no pagamento', accentColor: '#f59e0b',
        bodyHtml: `<p>Olá,</p><p>A cobrança${amount} da assinatura de <strong>${name}</strong> não foi aprovada.</p><p><strong>Regularize até ${deadline} para não ter o acesso suspenso.</strong> A suspensão pode acontecer antes se a cobrança falhar 3 vezes.</p>`,
        ctaUrl, ctaLabel: 'Atualizar forma de pagamento',
      },
      inApp: { type: 'warning', title: 'Falha no pagamento da assinatura', message: `A cobrança não foi aprovada. Regularize até ${deadline}.` },
    };
    admin = {
      title: `Falha de pagamento (${plan.failureCount}ª)`,
      detail: `${failedAmount ? `Valor: ${formatBrl(failedAmount)}. ` : ''}Prazo para suspensão: ${deadline}.`,
    };
  } else if (statusChanged && plan.status === 'active' && ['past_due', 'suspended', 'canceled'].includes(previousStatus || '')) {
    tenant = {
      subject: 'Assinatura regularizada',
      template: {
        heading: 'Assinatura regularizada',
        bodyHtml: `<p>Olá,</p><p>A assinatura de <strong>${name}</strong> está ativa e o acesso ao painel está liberado. Obrigado!</p>`,
        ctaUrl, ctaLabel: 'Acessar o painel',
      },
      inApp: { type: 'warning', title: 'Assinatura regularizada', message: 'Sua assinatura está ativa.' },
    };
    admin = { title: 'Assinatura regularizada', detail: `Status anterior: ${formatSubscriptionStatus(previousStatus!)}.` };
  } else if ('subscription_cancel_at' in plan.update && plan.status !== 'canceled') {
    if (plan.cancelAt) {
      const date = formatDate(plan.cancelAt);
      tenant = {
        subject: 'Cancelamento agendado',
        template: {
          heading: 'Cancelamento agendado', accentColor: '#f59e0b',
          bodyHtml: `<p>Olá,</p><p>O cancelamento da assinatura de <strong>${name}</strong> está confirmado. Ela termina em <strong>${date}</strong> e não será renovada.</p><p>Até lá o acesso continua normal. Se mudar de ideia, reative antes dessa data em "Gerenciar assinatura".</p>`,
          ctaUrl, ctaLabel: 'Gerenciar assinatura',
        },
        inApp: { type: 'warning', title: 'Cancelamento agendado', message: `Sua assinatura termina em ${date}.` },
      };
      admin = {
        title: 'Cliente agendou o cancelamento',
        detail: `O acesso continua até ${date}. Se você reembolsar o período, cancele também a assinatura imediatamente na Stripe.`,
      };
    } else if (previousCancelAt) {
      admin = { title: 'Cancelamento desfeito', detail: 'A assinatura volta a renovar normalmente.' };
    }
  }
  return { tenant, admin };
}

async function announce(
  supabase: any,
  result: ReconcileResult,
  { source, failedAmount }: { source: Source; failedAmount?: number }
) {
  const { org, plan } = result;
  const { tenant, admin } = composeNotices(result, failedAmount);
  const jobs: Promise<unknown>[] = [];

  if (tenant) jobs.push(notifyTenant(supabase, org, tenant));
  // No sync o superadmin recebe um resumo único, com todas as mudanças.
  if (admin && source === 'webhook') {
    const title = `[Billing] ${admin.title} — ${org.name}`;
    const customerId = plan.update.stripe_customer_id || org.stripe_customer_id;
    jobs.push(notifySuperadmin(supabase, {
      subject: title,
      template: {
        heading: admin.title, accentColor: admin.severe ? '#ef4444' : '#f59e0b',
        bodyHtml: `<p><strong>Cliente:</strong> ${escapeHtml(org.name)}</p><p>${escapeHtml(admin.detail)}</p>`,
        ctaUrl: `https://dashboard.stripe.com/customers/${customerId}`, ctaLabel: 'Ver cliente na Stripe',
      },
      inApp: { type: admin.severe ? 'error' : 'warning', title, message: admin.detail, data: { orgId: org.id } },
    }));
  }

  const outcomes = await Promise.allSettled(jobs);
  if (outcomes.some(o => o.status === 'rejected')) {
    criticalLog.error(`[Billing] Falha ao avisar sobre a organização ${org.id}`);
  }
}

export async function alertReplacedSubscription(supabase: any, org: any, replaced: any) {
  await notifySuperadmin(supabase, {
    subject: `[Billing] Cliente com duas assinaturas ativas — ${org.name}`,
    template: {
      heading: 'Duas assinaturas ativas', accentColor: '#ef4444',
      bodyHtml: `<p><strong>Cliente:</strong> ${escapeHtml(org.name)}</p><p>O cliente assinou de novo, mas a assinatura anterior (${escapeHtml(replaced.id)}) continua ativa na Stripe. Cancele a anterior para ele não pagar duas vezes.</p>`,
      ctaUrl: `https://dashboard.stripe.com/subscriptions/${replaced.id}`, ctaLabel: 'Ver assinatura anterior',
    },
    inApp: {
      type: 'error', title: `[Billing] Duas assinaturas ativas — ${org.name}`,
      message: 'Cancele a assinatura anterior na Stripe.', data: { orgId: org.id },
    },
  });
}
