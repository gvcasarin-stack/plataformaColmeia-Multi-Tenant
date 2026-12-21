import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServiceRoleClient } from '@/lib/supabase/service';
import { criticalLog } from '@/lib/utils/productionLogger';
import { formatStripeStatus, formatSubscriptionStatus } from '@/lib/services/billingEmailTemplates';
import { requireSuperadmin } from '@/lib/billing/auth';
import { hasAccess, isExpiredTrial, planBillingUpdate } from '@/lib/billing/stripeStatus';
import {
  applyReconciliation, createStripeClient, isUnannouncedFailure, resolveSubscription,
} from '@/lib/billing/reconcile';
import { SUPERADMIN_PORTAL_URL, escapeHtml, formatDate, notifySuperadmin } from '@/lib/billing/notify';

export const maxDuration = 60;
export const dynamic = 'force-dynamic';

// Tenant da própria Colmeia (ver middleware.ts, regra 9): não paga assinatura.
const INTERNAL_TENANT_IDS = ['061ff77b-8b3a-4732-9158-a574c1f1690a'];
const CONCURRENCY = 5;

interface SyncResults {
  total: number;
  updated: number;
  unchanged: number;
  errors: number;
  details: { name: string; old: string; new: string; stripeStatus: string; note?: string }[];
  errorDetails: { name: string; error: string }[];
  unchangedDetails: { name: string; stripeStatus: string; cancelAt: string | null; mappedTo: string }[];
  held: string[];
  audit: { name: string; reason: string }[];
  trialBlocked: string[];
}

async function runSync(isCron: boolean) {
  const supabase = createSupabaseServiceRoleClient();
  const stripe = createStripeClient();
  if (!stripe) return NextResponse.json({ error: 'Stripe não configurado' }, { status: 500 });

  const { data: orgs, error } = await supabase.from('organizations').select('*').order('name');
  if (error || !orgs) {
    criticalLog.error('[SyncStripe] Erro ao buscar organizações');
    return NextResponse.json({ error: 'Erro ao buscar organizações' }, { status: 500 });
  }

  const linked = orgs.filter((o: any) => o.stripe_subscription_id);
  const results: SyncResults = {
    total: linked.length, updated: 0, unchanged: 0, errors: 0,
    details: [], errorDetails: [], unchangedDetails: [], held: [], audit: [], trialBlocked: [],
  };
  const fail = (name: string, message: string) => {
    results.errors++;
    results.errorDetails.push({ name, error: message });
  };

  // 1ª etapa: só consulta. Nada é gravado até sabermos quantos acessos seriam cortados.
  const pending: { org: any; subscription: any; blocks: boolean }[] = [];
  for (let i = 0; i < linked.length; i += CONCURRENCY) {
    await Promise.all(linked.slice(i, i + CONCURRENCY).map(async (org: any) => {
      try {
        const { subscription } = await resolveSubscription(stripe, org);
        const plan = planBillingUpdate(org, subscription, {
          now: new Date(), paymentFailed: isUnannouncedFailure(org, 'sync'),
        });
        pending.push({ org, subscription, blocks: hasAccess(org.subscription_status) && !hasAccess(plan.status) });
      } catch (err: any) {
        // Assinatura encerrada continua consultável na Stripe. "Não existe" indica chave ou
        // conta errada, então não corta o acesso: avisa para conferir.
        fail(org.name, err?.code === 'resource_missing'
          ? 'Assinatura não existe nesta conta da Stripe. Status mantido; confira manualmente.'
          : `[${err?.statusCode || 'ERR'}] Falha ao consultar a Stripe`);
      }
    }));
  }

  // Trava contra corte em massa: um erro de configuração não pode derrubar todos os clientes.
  const blocking = pending.filter(p => p.blocks);
  const withAccess = linked.filter((o: any) => hasAccess(o.subscription_status)).length;
  const holdBlocks = blocking.length > 3 && blocking.length > withAccess * 0.25;
  if (holdBlocks) results.held = blocking.map(p => p.org.name);

  const finalStatus = new Map<string, string>();
  for (const { org, subscription, blocks } of pending) {
    if (blocks && holdBlocks) continue;
    try {
      const { plan, previousStatus } = await applyReconciliation(supabase, org.id, subscription, { source: 'sync' });
      finalStatus.set(org.id, plan.status);
      const cancelChanged = 'subscription_cancel_at' in plan.update && plan.status !== 'canceled';
      if (plan.status !== previousStatus || plan.registeredFailure || cancelChanged) {
        results.updated++;
        let note: string | undefined;
        if (plan.cancelAt) note = `termina em ${formatDate(plan.cancelAt)}`;
        else if (plan.status === 'past_due') note = `prazo até ${formatDate(plan.deadline!)}`;
        else if (cancelChanged) note = 'cancelamento desfeito';
        results.details.push({
          name: org.name, old: previousStatus || '—', new: plan.status, stripeStatus: subscription.status, note,
        });
      } else {
        results.unchanged++;
        results.unchangedDetails.push({
          name: org.name, stripeStatus: subscription.status, cancelAt: plan.cancelAt, mappedTo: plan.status,
        });
      }
    } catch {
      fail(org.name, 'Falha ao gravar no banco');
    }
  }

  // Quem usa a plataforma sem um pagamento por trás.
  for (const org of orgs as any[]) {
    if (INTERNAL_TENANT_IDS.includes(org.id) || ['canceled', 'suspended'].includes(org.status)) continue;
    if (finalStatus.has(org.id) || !hasAccess(org.subscription_status)) continue;
    if (org.is_trial) {
      // Teste vencido já é bloqueado na entrada (middleware); só sobra quem tem status
      // 'active' gravado, que conta como liberado manualmente.
      if (isExpiredTrial(org)) {
        results.trialBlocked.push(`${org.name} (vencido em ${formatDate(org.trial_end_date)})`);
      } else if (org.trial_end_date && new Date(org.trial_end_date) < new Date()) {
        results.audit.push({
          name: org.name,
          reason: `teste grátis vencido em ${formatDate(org.trial_end_date)}, mas liberado (status ativo)`,
        });
      }
    } else if (!org.stripe_subscription_id) {
      results.audit.push({ name: org.name, reason: 'acesso liberado sem assinatura na Stripe' });
    }
  }

  const weekday = new Date().toLocaleDateString('en-US', { weekday: 'short', timeZone: 'America/Sao_Paulo' });
  const needsAttention = results.updated > 0 || results.errors > 0 || results.held.length > 0;
  if (needsAttention || (isCron && weekday === 'Mon')) await sendSummary(supabase, results);

  return NextResponse.json({ success: true, results });
}

async function sendSummary(supabase: any, results: SyncResults) {
  const bold = (name: string) => `<strong>${escapeHtml(name)}</strong>`;
  const section = (title: string, items: string[]) =>
    items.length ? `<p><strong>${title}</strong></p><ul>${items.map(i => `<li>${i}</li>`).join('')}</ul>` : '';

  const problems = results.errors + results.held.length;
  const title = `[Billing] Sincronização com a Stripe — ${results.updated} mudança(s)${problems ? `, ${problems} para conferir` : ''}`;

  await notifySuperadmin(supabase, {
    subject: title,
    template: {
      heading: 'Sincronização com a Stripe',
      accentColor: problems ? '#ef4444' : '#10b981',
      bodyHtml: [
        `<p>${results.total} assinatura(s) conferida(s).</p>`,
        section('Bloqueios retidos por segurança (muitos de uma vez). Ninguém foi cortado; confira antes:', results.held.map(bold)),
        section('Mudanças:', results.details.map(d =>
          `${bold(d.name)}: ${formatSubscriptionStatus(d.old)} → ${formatSubscriptionStatus(d.new)} (Stripe: ${formatStripeStatus(d.stripeStatus)}${d.note ? `, ${d.note}` : ''})`)),
        section('Não foi possível conferir:', results.errorDetails.map(e => `${bold(e.name)}: ${escapeHtml(e.error)}`)),
        section('Com acesso, mas sem pagamento:', results.audit.map(a => `${bold(a.name)}: ${escapeHtml(a.reason)}`)),
        section('Teste grátis vencido (bloqueado até assinar):', results.trialBlocked.map(t => escapeHtml(t))),
        '<p style="color:#6b7280;font-size:13px">Este resumo chega quando algo muda e toda segunda-feira. Se uma segunda passar sem ele, a sincronização parou.</p>',
      ].join(''),
      ctaUrl: SUPERADMIN_PORTAL_URL, ctaLabel: 'Ver painel de assinaturas',
    },
    inApp: {
      type: problems ? 'error' : 'warning', title,
      message: results.details.map(d => `${d.name}: ${formatSubscriptionStatus(d.new)}`).join('; ') || 'Detalhes no e-mail.',
    },
  });
}

export async function POST(request: NextRequest) {
  const user = await requireSuperadmin(request);
  if (user instanceof NextResponse) return user;
  return runSync(false);
}

// Chamada pelo Vercel Cron, autenticado por CRON_SECRET.
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    criticalLog.error(secret ? '[SyncStripe] Chamada não autorizada' : '[SyncStripe] CRON_SECRET ausente: o sync diário não roda');
    return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
  }
  return runSync(true);
}
