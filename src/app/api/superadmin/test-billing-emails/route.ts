/**
 * Rota de teste: dispara 1 exemplo de cada template de e-mail de billing
 * (os mesmos usados pelo webhook da Stripe e pelo job de sync) com dados
 * fictícios, para revisão visual, e cria as notificações in-app
 * correspondentes para o superadmin. Não toca em nenhuma organização real.
 */
import { NextRequest, NextResponse } from 'next/server';
import { SESClient, SendEmailCommand } from '@aws-sdk/client-ses';
import { createSupabaseServiceRoleClient } from '@/lib/supabase/service';
import { devLog } from '@/lib/utils/productionLogger';
import { billingEmailTemplate } from '@/lib/services/billingEmailTemplates';

const TEST_RECIPIENT = 'atendimento@colmeiasolar.com';
const SUPPORT_EMAIL = process.env.SES_SENDER_EMAIL || process.env.EMAIL_FROM || 'noreply@gerenciamentofotovoltaico.com.br';
// Domínio custom do próprio tenant do superadmin (ver middleware.ts, regra 9).
const SUPERADMIN_PORTAL_URL = 'https://app.colmeiasolar.com/admin/assinaturas';
// Exemplo fictício de subdomínio de tenant — o domínio raiz sem subdomínio
// não resolve nenhum tenant e redireciona para /wrong-domain.
const TENANT_PORTAL_URL_EXAMPLE = 'https://empresateste.gerenciamentofotovoltaico.com.br/admin/assinaturas';

function getSESClient() {
  return new SESClient({
    region: process.env.AWS_REGION || 'sa-east-1',
    credentials: {
      accessKeyId: process.env.AWS_ACCESS_KEY_ID || '',
      secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || '',
    },
  });
}

async function send(to: string, subject: string, bodyHtml: string) {
  const ses = getSESClient();
  await ses.send(new SendEmailCommand({
    Source: SUPPORT_EMAIL,
    Destination: { ToAddresses: [to] },
    Message: {
      Subject: { Data: `[TESTE] ${subject}`, Charset: 'UTF-8' },
      Body: { Html: { Data: bodyHtml, Charset: 'UTF-8' } },
    },
  }));
}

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

    // Dados fictícios usados em todos os templates de exemplo
    const orgName = 'Empresa Teste Solar';
    const amountBrl = (199).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    const portalUrl = TENANT_PORTAL_URL_EXAMPLE;
    const deadlineBrl = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000)
      .toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' });

    const templates: { label: string; to: string; subject: string; body: string }[] = [
      // --- Cliente: 1ª falha de pagamento ---
      {
        label: 'cliente_1a_falha',
        to: TEST_RECIPIENT,
        subject: 'Problema no pagamento da sua assinatura',
        body: billingEmailTemplate({
          heading: 'Problema no pagamento',
          accentColor: '#f59e0b',
          bodyHtml: `<p>Olá,</p><p>A cobrança de <strong>${amountBrl}</strong> da assinatura de <strong>${orgName}</strong> não foi aprovada.</p><p>Por favor, atualize sua forma de pagamento para evitar a interrupção do serviço.</p><p><strong>Se o pagamento não for regularizado até ${deadlineBrl}, o acesso ao painel será suspenso automaticamente.</strong></p>`,
          ctaUrl: portalUrl,
          ctaLabel: 'Atualizar forma de pagamento',
        }),
      },
      // --- Cliente: falha subsequente (ainda não suspenso) ---
      {
        label: 'cliente_falha_subsequente',
        to: TEST_RECIPIENT,
        subject: 'Nova tentativa de cobrança falhou — ação necessária',
        body: billingEmailTemplate({
          heading: 'Nova tentativa de cobrança falhou',
          accentColor: '#f59e0b',
          bodyHtml: `<p>Olá,</p><p>A cobrança de <strong>${amountBrl}</strong> da assinatura de <strong>${orgName}</strong> falhou novamente (tentativa 2).</p><p><strong>Atenção:</strong> se o pagamento não for regularizado até <strong>${deadlineBrl}</strong>, o acesso ao painel será suspenso automaticamente.</p>`,
          ctaUrl: portalUrl,
          ctaLabel: 'Atualizar cartão agora',
        }),
      },
      // --- Cliente: suspensão por inadimplência ---
      {
        label: 'cliente_suspensao',
        to: TEST_RECIPIENT,
        subject: 'Acesso suspenso por inadimplência',
        body: billingEmailTemplate({
          heading: 'Acesso suspenso por inadimplência',
          accentColor: '#ef4444',
          bodyHtml: `<p>Olá,</p><p>Após 3 tentativas sem sucesso, o acesso ao painel de <strong>${orgName}</strong> foi <strong>suspenso</strong>.</p><p>Para restaurar o acesso, atualize sua forma de pagamento. O acesso será restaurado automaticamente após o pagamento ser aprovado.</p>`,
          ctaUrl: portalUrl,
          ctaLabel: 'Atualizar forma de pagamento',
        }),
      },
      // --- Cliente: pagamento confirmado / acesso restaurado ---
      {
        label: 'cliente_pagamento_confirmado',
        to: TEST_RECIPIENT,
        subject: 'Pagamento confirmado — acesso restaurado',
        body: billingEmailTemplate({
          heading: 'Pagamento confirmado',
          bodyHtml: `<p>Olá,</p><p>O pagamento de <strong>${amountBrl}</strong> da assinatura de <strong>${orgName}</strong> foi confirmado com sucesso. Seu acesso está totalmente restaurado.</p><p>Obrigado por regularizar!</p>`,
        }),
      },
      // --- Cliente: assinatura cancelada ---
      {
        label: 'cliente_cancelamento',
        to: TEST_RECIPIENT,
        subject: 'Assinatura cancelada',
        body: billingEmailTemplate({
          heading: 'Assinatura cancelada',
          accentColor: '#ef4444',
          bodyHtml: `<p>Olá,</p><p>A assinatura de <strong>${orgName}</strong> foi cancelada e o acesso ao painel foi encerrado.</p><p>Para reativar, entre em contato com nosso time ou assine novamente pelo portal.</p>`,
        }),
      },
      // --- Superadmin: alerta de falha de pagamento ---
      {
        label: 'superadmin_falha_pagamento',
        to: TEST_RECIPIENT,
        subject: `[Billing] Falha de pagamento — ${orgName} (tentativa 2)`,
        body: billingEmailTemplate({
          heading: 'Falha de pagamento',
          accentColor: '#f59e0b',
          bodyHtml: `<p><strong>Cliente:</strong> ${orgName}<br/>
          <strong>Tentativa nº:</strong> 2<br/>
          <strong>Valor da cobrança:</strong> ${amountBrl}<br/>
          <strong>E-mail do administrador:</strong> admin@empresateste.com.br</p>`,
          ctaUrl: 'https://dashboard.stripe.com/customers/cus_teste123',
          ctaLabel: 'Ver cliente no Stripe',
        }),
      },
      // --- Superadmin: alerta de cancelamento ---
      {
        label: 'superadmin_cancelamento',
        to: TEST_RECIPIENT,
        subject: `[Billing] Assinatura cancelada — ${orgName}`,
        body: billingEmailTemplate({
          heading: 'Assinatura cancelada',
          accentColor: '#ef4444',
          bodyHtml: `<p><strong>Cliente:</strong> ${orgName}<br/>
          <strong>E-mail do administrador:</strong> admin@empresateste.com.br<br/>
          O acesso ao painel foi encerrado automaticamente.</p>`,
          ctaUrl: SUPERADMIN_PORTAL_URL,
          ctaLabel: 'Ver painel de assinaturas',
        }),
      },
      // --- Superadmin: org não encontrada no cancelamento ---
      {
        label: 'superadmin_org_nao_encontrada',
        to: TEST_RECIPIENT,
        subject: '[Billing] Assinatura cancelada na Stripe, mas organização não encontrada',
        body: billingEmailTemplate({
          heading: 'Organização não encontrada',
          accentColor: '#ef4444',
          bodyHtml: `<p>A Stripe avisou o cancelamento da assinatura <strong>sub_teste123</strong>, mas não encontramos nenhuma organização com esse identificador no banco.</p>`,
          ctaUrl: SUPERADMIN_PORTAL_URL,
          ctaLabel: 'Verificar no painel',
        }),
      },
      // --- Superadmin: resumo do sync diário ---
      {
        label: 'superadmin_resumo_sync',
        to: TEST_RECIPIENT,
        subject: '[Billing] Sincronização Stripe — 1 correção(ões)',
        body: billingEmailTemplate({
          heading: 'Sincronização diária com a Stripe',
          bodyHtml: `<p>A sincronização diária com a Stripe encontrou divergências entre o status real da assinatura e o nosso banco, e corrigiu automaticamente:</p>
          <ul><li><strong>${orgName}</strong>: Pagamento pendente → Cancelada (Stripe: Cancelada)</li></ul>`,
          ctaUrl: SUPERADMIN_PORTAL_URL,
          ctaLabel: 'Ver painel de assinaturas',
        }),
      },
    ];

    const results: { label: string; ok: boolean; error?: string }[] = [];
    for (const t of templates) {
      try {
        await send(t.to, t.subject, t.body);
        results.push({ label: t.label, ok: true });
      } catch (err: any) {
        devLog.error('[TestBillingEmails] Falha ao enviar', t.label, err.message);
        results.push({ label: t.label, ok: false, error: err.message });
      }
    }

    // Notificações in-app de exemplo para o superadmin, reproduzindo os
    // mesmos 4 formatos que o webhook/sync realmente criam em produção.
    let notificationsCreated = 0;
    try {
      const { data: superAdminUser } = await supabase
        .from('users')
        .select('id, tenant_id')
        .eq('email', TEST_RECIPIENT)
        .maybeSingle();

      if (superAdminUser) {
        const notifications = [
          {
            type: 'warning',
            category: 'system',
            priority: 'normal',
            title: `[TESTE] [Billing] ${orgName} — falha 2`,
            message: `Falha de pagamento: ${amountBrl}. E-mail admin: admin@empresateste.com.br.`,
            user_id: superAdminUser.id,
            tenant_id: superAdminUser.tenant_id,
            read: false,
            data: { test: true, orgName, failureCount: 2 },
          },
          {
            type: 'error',
            category: 'system',
            priority: 'high',
            title: `[TESTE] [Billing] Assinatura cancelada — ${orgName}`,
            message: `A assinatura de ${orgName} foi cancelada na Stripe. O acesso ao painel foi encerrado.`,
            user_id: superAdminUser.id,
            tenant_id: superAdminUser.tenant_id,
            read: false,
            data: { test: true, orgName },
          },
          {
            type: 'warning',
            category: 'system',
            priority: 'normal',
            title: '[TESTE] Falha no pagamento da assinatura',
            message: `A cobrança de ${amountBrl} não foi aprovada (tentativa 1). Atualize sua forma de pagamento para evitar suspensão.`,
            user_id: superAdminUser.id,
            tenant_id: superAdminUser.tenant_id,
            read: false,
            data: { test: true, orgName },
          },
          {
            type: 'warning',
            category: 'system',
            priority: 'high',
            title: `[TESTE] [Billing] Sync Stripe corrigiu 1 tenant(s)`,
            message: `${orgName}: Pagamento pendente → Cancelada`,
            user_id: superAdminUser.id,
            tenant_id: superAdminUser.tenant_id,
            read: false,
            data: { test: true, orgName },
          },
        ];
        const { error: notifError } = await supabase.from('notifications').insert(notifications);
        if (!notifError) notificationsCreated = notifications.length;
      }
    } catch (notifErr: any) {
      devLog.error('[TestBillingEmails] Erro ao criar notificações in-app:', notifErr.message);
    }

    return NextResponse.json({ success: true, sentTo: TEST_RECIPIENT, results, notificationsCreated });
  } catch (error: any) {
    devLog.error('[TestBillingEmails] Erro:', error.message);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
