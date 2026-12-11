import { NextRequest, NextResponse } from 'next/server';
import Stripe from 'stripe';
import { SESClient, SendEmailCommand } from '@aws-sdk/client-ses';
import { createSupabaseServiceRoleClient } from '@/lib/supabase/service';
import { devLog } from '@/lib/utils/productionLogger';
import { billingEmailTemplate, formatSubscriptionStatus, formatStripeStatus } from '@/lib/services/billingEmailTemplates';

const SUPERADMIN_EMAIL = 'atendimento@colmeiasolar.com';
// Domínio custom do próprio tenant do superadmin (ver middleware.ts, regra 9).
const SUPERADMIN_PORTAL_URL = 'https://app.colmeiasolar.com/admin/assinaturas';

function getSESClient() {
  return new SESClient({
    region: process.env.AWS_REGION || 'sa-east-1',
    credentials: {
      accessKeyId: process.env.AWS_ACCESS_KEY_ID || '',
      secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || '',
    },
  });
}

async function sendSyncAlertEmail(subject: string, bodyHtml: string) {
  try {
    const ses = getSESClient();
    const from = process.env.SES_SENDER_EMAIL || process.env.EMAIL_FROM || 'noreply@gerenciamentofotovoltaico.com.br';
    await ses.send(new SendEmailCommand({
      Source: from,
      Destination: { ToAddresses: [SUPERADMIN_EMAIL] },
      Message: {
        Subject: { Data: subject, Charset: 'UTF-8' },
        Body: { Html: { Data: bodyHtml, Charset: 'UTF-8' } },
      },
    }));
    devLog.log('[SyncStripe] E-mail de alerta enviado ao superadmin');
  } catch (err: any) {
    devLog.error('[SyncStripe] Falha ao enviar e-mail de alerta:', err.message);
  }
}

// Mapeamento do status Stripe → nosso subscription_status
function mapStripeStatus(stripeStatus: string): string {
  switch (stripeStatus) {
    case 'active':
      return 'active';
    case 'trialing':
      return 'active'; // trial gerenciado pelo campo is_trial, não pelo subscription_status
    case 'past_due':
      return 'past_due';
    case 'unpaid':
      return 'suspended';
    case 'paused':
      return 'suspended';
    case 'canceled':
    case 'incomplete_expired':
      return 'canceled';
    case 'incomplete':
      return 'past_due';
    default:
      return 'past_due';
  }
}

export async function POST(request: NextRequest) {
  try {
    // Autenticação: aceita CRON_SECRET (cron) ou qualquer admin autenticado (x-tenant-id)
    const authHeader = request.headers.get('authorization') || '';
    const cronSecret = process.env.CRON_SECRET;
    const isCronCall = cronSecret && authHeader === `Bearer ${cronSecret}`;
    const tenantId = request.headers.get('x-tenant-id');

    if (!isCronCall && !tenantId) {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    }

    const supabase = createSupabaseServiceRoleClient();

    const stripeKey = process.env.STRIPE_SECRET_KEY;
    if (!stripeKey) {
      return NextResponse.json({ error: 'Stripe não configurado' }, { status: 500 });
    }

    const stripe = new Stripe(stripeKey, { apiVersion: '2024-12-18.acacia' });

    // Buscar todas as orgs que têm stripe_subscription_id
    const { data: orgs, error } = await supabase
      .from('organizations')
      .select('id, name, slug, stripe_subscription_id, subscription_status, is_trial, first_payment_failure_at')
      .not('stripe_subscription_id', 'is', null);

    if (error || !orgs) {
      devLog.error('[SyncStripe] Erro ao buscar orgs:', error);
      return NextResponse.json({ error: 'Erro ao buscar organizações' }, { status: 500 });
    }

    devLog.log(`[SyncStripe] Iniciando sync de ${orgs.length} organizações`);

    const results = {
      total: orgs.length,
      updated: 0,
      unchanged: 0,
      errors: 0,
      details: [] as { name: string; old: string; new: string; stripeStatusRaw: string; note?: string }[],
      errorDetails: [] as { name: string; error: string }[],
      unchangedDetails: [] as { name: string; stripeStatus: string; cancelAtPeriodEnd: boolean; mappedTo: string }[],
    };

    for (const org of orgs) {
      try {
        const subscription = await stripe.subscriptions.retrieve(org.stripe_subscription_id);
        // cancel_at_period_end = true: o Stripe mantém status 'active' até o fim do
        // período já pago (current_period_end) e só passa para 'canceled' quando esse
        // período efetivamente termina. O acesso deve ser mantido até lá, então usamos
        // o status real do Stripe (sem antecipar o cancelamento).
        let newStatus = mapStripeStatus(subscription.status);
        let forcedByDeadline = false;

        // Rede de segurança: se o Stripe ainda não desistiu de cobrar (status
        // segue 'past_due' por lá) mas já faz mais de 7 dias desde a primeira
        // falha registrada, suspendemos o acesso por aqui mesmo assim, sem
        // depender de o Stripe cancelar a assinatura por conta própria.
        if (
          !org.is_trial &&
          newStatus === 'past_due' &&
          org.first_payment_failure_at &&
          (Date.now() - new Date(org.first_payment_failure_at).getTime()) > 7 * 24 * 60 * 60 * 1000
        ) {
          newStatus = 'suspended';
          forcedByDeadline = true;
        }

        if (newStatus !== org.subscription_status) {
          const { error: updateError } = await supabase
            .from('organizations')
            .update({
              subscription_status: newStatus,
              updated_at: new Date().toISOString(),
            })
            .eq('id', org.id);

          if (updateError) {
            results.errors++;
            results.errorDetails.push({ name: org.name, error: `Update falhou: ${updateError.message}` });
          } else {
            results.updated++;
            results.details.push({
              name: org.name,
              old: org.subscription_status,
              new: newStatus,
              stripeStatusRaw: subscription.status,
              note: forcedByDeadline
                ? 'suspenso por prazo de 7 dias sem pagamento'
                : subscription.cancel_at_period_end ? 'mantém acesso até o fim do período já pago' : undefined,
            });
          }

          devLog.log(`[SyncStripe] Atualizado: ${org.name} | ${org.subscription_status} → ${newStatus} (Stripe: ${subscription.status}${forcedByDeadline ? ', forçado por prazo de 7 dias' : ''})`);
        } else {
          results.unchanged++;
          results.unchangedDetails.push({
            name: org.name,
            stripeStatus: subscription.status,
            cancelAtPeriodEnd: subscription.cancel_at_period_end,
            mappedTo: newStatus,
          });
        }
      } catch (err: any) {
        // Subscription pode ter sido deletada no Stripe sem evento chegar
        if (err?.statusCode === 404 || err?.code === 'resource_missing') {
          await supabase
            .from('organizations')
            .update({
              subscription_status: 'canceled',
              updated_at: new Date().toISOString(),
            })
            .eq('id', org.id);

          results.updated++;
          results.details.push({
            name: org.name,
            old: org.subscription_status,
            new: 'canceled',
            stripeStatusRaw: 'not_found',
          });
        } else {
          devLog.error(`[SyncStripe] Erro ao processar ${org.name}:`, err.message);
          results.errors++;
          results.errorDetails.push({
            name: org.name,
            error: `[${err?.statusCode || err?.status || 'ERR'}] ${err?.message || String(err)}`,
          });
        }
      }
    }

    devLog.log('[SyncStripe] Sync concluído:', results);

    // Avisar o superadmin sempre que o sync encontrar e corrigir alguma
    // divergência (ou falhar em processar alguma org) — é exatamente esse
    // alerta que faltava para percebermos quando o webhook perde um evento.
    if (results.updated > 0 || results.errors > 0) {
      const changesHtml = results.details
        .map(d => `<li><strong>${d.name}</strong>: ${formatSubscriptionStatus(d.old)} → ${formatSubscriptionStatus(d.new)} (Stripe: ${formatStripeStatus(d.stripeStatusRaw)}${d.note ? ` — ${d.note}` : ''})</li>`)
        .join('');
      const errorsHtml = results.errorDetails
        .map(e => `<li><strong>${e.name}</strong>: ${e.error}</li>`)
        .join('');

      await sendSyncAlertEmail(
        `[Billing] Sincronização Stripe — ${results.updated} correção(ões)${results.errors > 0 ? `, ${results.errors} erro(s)` : ''}`,
        billingEmailTemplate({
          heading: 'Sincronização diária com a Stripe',
          bodyHtml: `<p>A sincronização diária com a Stripe encontrou divergências entre o status real da assinatura e o nosso banco, e corrigiu automaticamente:</p>
          ${changesHtml ? `<ul>${changesHtml}</ul>` : '<p>Nenhuma correção de status nesta rodada.</p>'}
          ${errorsHtml ? `<p><strong>Erros ao processar:</strong></p><ul>${errorsHtml}</ul>` : ''}`,
          ctaUrl: SUPERADMIN_PORTAL_URL,
          ctaLabel: 'Ver painel de assinaturas',
        })
      );

      try {
        const { data: superAdminUser } = await supabase
          .from('users')
          .select('id, tenant_id')
          .eq('email', SUPERADMIN_EMAIL)
          .maybeSingle();

        if (superAdminUser) {
          await supabase.from('notifications').insert({
            type: results.errors > 0 ? 'error' : 'warning',
            category: 'system',
            priority: 'high',
            title: `[Billing] Sync Stripe corrigiu ${results.updated} tenant(s)`,
            message: results.details.map(d => `${d.name}: ${formatSubscriptionStatus(d.old)} → ${formatSubscriptionStatus(d.new)}`).join('; ') || 'Ver detalhes no e-mail.',
            user_id: superAdminUser.id,
            tenant_id: superAdminUser.tenant_id,
            read: false,
            data: { results },
          });
        }
      } catch (notifErr: any) {
        devLog.error('[SyncStripe] Erro ao criar notificação in-app do sync:', notifErr.message);
      }
    }

    return NextResponse.json({ success: true, results });

  } catch (error: any) {
    devLog.error('[SyncStripe] Erro geral:', error.message);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

// GET: chamada pelo Vercel Cron (crons usam GET por padrão)
export async function GET(request: NextRequest) {
  // Vercel Cron autentica via Authorization: Bearer CRON_SECRET
  const authHeader = request.headers.get('authorization') || '';
  const cronSecret = process.env.CRON_SECRET;

  if (!cronSecret) {
    devLog.error('[SyncStripe] CRON_SECRET não configurado (ou vazio) — Vercel Cron não consegue autenticar e o sync diário não roda.');
    return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
  }

  if (authHeader !== `Bearer ${cronSecret}`) {
    devLog.error('[SyncStripe] Tentativa de chamar o sync com Authorization inválido.');
    return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
  }

  return POST(request);
}
