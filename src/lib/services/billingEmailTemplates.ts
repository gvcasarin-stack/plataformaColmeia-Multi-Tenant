/**
 * Template visual e traduções compartilhadas pelos e-mails de billing
 * (webhook da Stripe, job de sync e rota de teste), para manter a
 * mesma identidade visual usada nos e-mails de atualização de status
 * de projeto e documentos (ver emailTemplates em emailService.ts).
 */

export function formatSubscriptionStatus(status: string): string {
  switch (status) {
    case 'active': return 'Ativa';
    case 'past_due': return 'Pagamento pendente';
    case 'suspended': return 'Suspensa';
    case 'canceled':
    case 'cancelled': return 'Cancelada';
    default: return status;
  }
}

export function formatStripeStatus(status: string): string {
  switch (status) {
    case 'active': return 'Ativa';
    case 'trialing': return 'Em período de teste';
    case 'past_due': return 'Pagamento pendente';
    case 'unpaid': return 'Não paga';
    case 'paused': return 'Pausada';
    case 'canceled': return 'Cancelada';
    case 'incomplete': return 'Incompleta';
    case 'incomplete_expired': return 'Expirada';
    case 'not_found': return 'Não encontrada na Stripe';
    default: return status;
  }
}

export function billingEmailTemplate(opts: {
  heading: string;
  bodyHtml: string;
  ctaUrl?: string;
  ctaLabel?: string;
  accentColor?: string;
}): string {
  const { heading, bodyHtml, ctaUrl, ctaLabel, accentColor = '#10b981' } = opts;

  return `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
      <div style="background-color: ${accentColor}; padding: 20px; text-align: center;">
        <h1 style="color: white; margin: 0;">Sistema de Gerenciamento Fotovoltaico</h1>
      </div>
      <div style="padding: 20px; border: 1px solid #e5e7eb; border-top: none;">
        <h2 style="color: ${accentColor};">${heading}</h2>
        ${bodyHtml}
        ${ctaUrl && ctaLabel ? `
        <div style="margin: 30px 0; text-align: center;">
          <a href="${ctaUrl}" style="background-color: ${accentColor}; color: white; padding: 12px 20px; text-decoration: none; border-radius: 4px; display: inline-block; font-weight: bold;">${ctaLabel}</a>
        </div>` : ''}
        <p style="color: #6b7280; font-size: 0.8rem; margin-top: 30px; text-align: center; border-top: 1px solid #e5e7eb; padding-top: 20px;">
          Este é um e-mail automático, por favor não responda.<br>
          &copy; ${new Date().getFullYear()} Sistema de Gerenciamento Fotovoltaico. Todos os direitos reservados.
        </p>
      </div>
    </div>
  `;
}
