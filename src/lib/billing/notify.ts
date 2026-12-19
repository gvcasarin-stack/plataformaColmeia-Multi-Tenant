import { SESClient, SendEmailCommand } from '@aws-sdk/client-ses';
import { billingEmailTemplate } from '@/lib/services/billingEmailTemplates';
import { criticalLog } from '@/lib/utils/productionLogger';

export const SUPERADMIN_EMAIL = 'atendimento@colmeiasolar.com';
// Domínio próprio da tenant do superadmin (ver middleware.ts, regra 9).
export const SUPERADMIN_PORTAL_URL = 'https://app.colmeiasolar.com/admin/assinaturas';

// O domínio raiz não resolve nenhuma tenant; o link precisa do subdomínio do cliente.
export const tenantPortalUrl = (slug: string) =>
  `https://${slug}.gerenciamentofotovoltaico.com.br/admin/assinaturas`;

const HTML_ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escapeHtml = (value: unknown) =>
  String(value ?? '').replace(/[&<>"']/g, c => HTML_ENTITIES[c]);

export const formatBrl = (cents: number) =>
  (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export const formatDate = (date: string | Date) =>
  new Date(date).toLocaleDateString('pt-BR', {
    day: '2-digit', month: 'long', year: 'numeric', timeZone: 'America/Sao_Paulo',
  });

type Template = Parameters<typeof billingEmailTemplate>[0];

export interface Notice {
  subject: string;
  template: Template;
  inApp: { type: 'warning' | 'error'; title: string; message: string; data?: any };
}

async function sendEmail(to: string, subject: string, template: Template) {
  try {
    const ses = new SESClient({
      region: process.env.AWS_REGION || 'sa-east-1',
      credentials: {
        accessKeyId: process.env.AWS_ACCESS_KEY_ID || '',
        secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || '',
      },
    });
    await ses.send(new SendEmailCommand({
      Source: process.env.SES_SENDER_EMAIL || process.env.EMAIL_FROM || 'noreply@gerenciamentofotovoltaico.com.br',
      Destination: { ToAddresses: [to] },
      Message: {
        Subject: { Data: subject.replace(/\s+/g, ' '), Charset: 'UTF-8' },
        Body: { Html: { Data: billingEmailTemplate(template), Charset: 'UTF-8' } },
      },
    }));
  } catch (err: any) {
    criticalLog.error(`[Billing] Falha ao enviar e-mail de cobrança (${err?.name || 'erro'})`);
  }
}

async function insertInApp(supabase: any, users: any[], notification: Record<string, any>) {
  if (!users.length) return;
  const { error } = await supabase.from('notifications').insert(
    users.map(u => ({ category: 'system', read: false, ...notification, user_id: u.id, tenant_id: u.tenant_id }))
  );
  if (error) criticalLog.error(`[Billing] Falha ao criar notificação interna (${error.code || 'erro'})`);
}

export async function notifySuperadmin(supabase: any, { subject, template, inApp }: Notice) {
  const { data: users } = await supabase
    .from('users').select('id, tenant_id').eq('email', SUPERADMIN_EMAIL).limit(1);
  await Promise.all([
    sendEmail(SUPERADMIN_EMAIL, subject, template),
    insertInApp(supabase, users || [], { priority: 'high', ...inApp }),
  ]);
}

/** E-mail para o administrador mais antigo da tenant; aviso interno para todos os administradores dela. */
export async function notifyTenant(supabase: any, org: any, { subject, template, inApp }: Notice) {
  const { data } = await supabase
    .from('users')
    .select('id, email, tenant_id')
    .eq('tenant_id', org.id)
    .in('role', ['admin', 'owner'])
    .order('created_at', { ascending: true });
  const admins = data || [];
  const to = admins.find((u: any) => u.email)?.email || org.contact_email;

  if (!to) criticalLog.error(`[Billing] Organização ${org.id} sem e-mail de administrador`);
  await Promise.all([
    to ? sendEmail(to, subject, template) : null,
    insertInApp(supabase, admins, { priority: 'normal', ...inApp }),
  ]);
}
