/**
 * Rota de teste: dispara 1 exemplo de cada template de e-mail de billing
 * (os mesmos usados pelo webhook da Stripe e pelo job de sync) com dados
 * fictícios, para revisão visual. Não toca em nenhuma organização real.
 */
import { NextRequest, NextResponse } from 'next/server';
import { SESClient, SendEmailCommand } from '@aws-sdk/client-ses';
import { createSupabaseServiceRoleClient } from '@/lib/supabase/service';
import { devLog } from '@/lib/utils/productionLogger';

const TEST_RECIPIENT = 'atendimento@colmeiasolar.com';
const SUPPORT_EMAIL = process.env.SES_SENDER_EMAIL || process.env.EMAIL_FROM || 'noreply@gerenciamentofotovoltaico.com.br';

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
    const portalUrl = 'https://gerenciamentofotovoltaico.com.br/admin/assinaturas';
    const deadlineBrl = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000)
      .toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' });

    const templates: { label: string; to: string; subject: string; body: string }[] = [
      // --- Cliente: 1ª falha de pagamento ---
      {
        label: 'cliente_1a_falha',
        to: TEST_RECIPIENT,
        subject: 'Problema no pagamento da sua assinatura',
        body: `<p>Olá,</p><p>A cobrança de <strong>${amountBrl}</strong> da assinatura de <strong>${orgName}</strong> não foi aprovada.</p><p>Por favor, <a href="${portalUrl}">atualize sua forma de pagamento</a> para evitar a interrupção do serviço.</p><p><strong>Se o pagamento não for regularizado até ${deadlineBrl}, o acesso ao painel será suspenso automaticamente.</strong></p>`,
      },
      // --- Cliente: falha subsequente (ainda não suspenso) ---
      {
        label: 'cliente_falha_subsequente',
        to: TEST_RECIPIENT,
        subject: 'Nova tentativa de cobrança falhou — ação necessária',
        body: `<p>Olá,</p><p>A cobrança de <strong>${amountBrl}</strong> da assinatura de <strong>${orgName}</strong> falhou novamente (tentativa 2).</p><p><strong>Atenção:</strong> se o pagamento não for regularizado até <strong>${deadlineBrl}</strong>, o acesso ao painel será suspenso automaticamente. <a href="${portalUrl}">Atualize seu cartão agora</a>.</p>`,
      },
      // --- Cliente: suspensão por inadimplência ---
      {
        label: 'cliente_suspensao',
        to: TEST_RECIPIENT,
        subject: 'Acesso suspenso por inadimplência',
        body: `<p>Olá,</p><p>Após 3 tentativas sem sucesso, o acesso ao painel de <strong>${orgName}</strong> foi <strong>suspenso</strong>.</p><p>Para restaurar o acesso, <a href="${portalUrl}">atualize sua forma de pagamento</a>. O acesso será restaurado automaticamente após o pagamento ser aprovado.</p>`,
      },
      // --- Cliente: pagamento confirmado / acesso restaurado ---
      {
        label: 'cliente_pagamento_confirmado',
        to: TEST_RECIPIENT,
        subject: 'Pagamento confirmado — acesso restaurado',
        body: `<p>Olá,</p><p>O pagamento de <strong>${amountBrl}</strong> da assinatura de <strong>${orgName}</strong> foi confirmado com sucesso. Seu acesso está totalmente restaurado.</p><p>Obrigado por regularizar!</p>`,
      },
      // --- Cliente: assinatura cancelada ---
      {
        label: 'cliente_cancelamento',
        to: TEST_RECIPIENT,
        subject: 'Assinatura cancelada',
        body: `<p>Olá,</p><p>A assinatura de <strong>${orgName}</strong> foi cancelada e o acesso ao painel foi encerrado.</p><p>Para reativar, entre em contato com nosso time ou assine novamente pelo portal.</p>`,
      },
      // --- Superadmin: alerta de falha de pagamento ---
      {
        label: 'superadmin_falha_pagamento',
        to: TEST_RECIPIENT,
        subject: `[Billing] Falha de pagamento — ${orgName} (tentativa 2)`,
        body: `<p><strong>Tenant:</strong> ${orgName}<br/>
        <strong>Tentativa nº:</strong> 2<br/>
        <strong>Valor:</strong> ${amountBrl}<br/>
        <strong>E-mail admin:</strong> admin@empresateste.com.br<br/>
        <a href="https://dashboard.stripe.com/customers/cus_teste123">Ver no Stripe</a></p>`,
      },
      // --- Superadmin: alerta de cancelamento ---
      {
        label: 'superadmin_cancelamento',
        to: TEST_RECIPIENT,
        subject: `[Billing] Assinatura cancelada — ${orgName}`,
        body: `<p><strong>Tenant:</strong> ${orgName}<br/>
        <strong>E-mail admin:</strong> admin@empresateste.com.br<br/>
        O acesso ao painel foi encerrado automaticamente.</p>`,
      },
      // --- Superadmin: org não encontrada no cancelamento ---
      {
        label: 'superadmin_org_nao_encontrada',
        to: TEST_RECIPIENT,
        subject: '[Billing] Assinatura cancelada na Stripe, mas organização não encontrada',
        body: `<p>A Stripe avisou o cancelamento da assinatura <strong>sub_teste123</strong>, mas não encontramos nenhuma organização com esse <code>stripe_subscription_id</code> no banco. Verifique manualmente em /admin/assinaturas.</p>`,
      },
      // --- Superadmin: resumo do sync diário ---
      {
        label: 'superadmin_resumo_sync',
        to: TEST_RECIPIENT,
        subject: '[Billing] Sincronização Stripe — 1 correção(ões)',
        body: `<p>A sincronização diária com a Stripe encontrou divergências entre o status real da assinatura e o nosso banco, e corrigiu automaticamente:</p>
        <ul><li><strong>${orgName}</strong>: past_due → canceled (Stripe: canceled)</li></ul>
        <p><a href="${portalUrl}">Ver painel de assinaturas</a></p>`,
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

    return NextResponse.json({ success: true, sentTo: TEST_RECIPIENT, results });
  } catch (error: any) {
    devLog.error('[TestBillingEmails] Erro:', error.message);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
