export const MAX_FAILURES_BEFORE_SUSPEND = 3;
export const GRACE_PERIOD_MS = 7 * 24 * 60 * 60 * 1000;

export type LocalStatus = 'active' | 'past_due' | 'suspended' | 'canceled';

export function mapStripeStatus(stripeStatus: string): LocalStatus {
  switch (stripeStatus) {
    case 'active':
    case 'trialing':
      return 'active';
    case 'unpaid':
    case 'paused':
      return 'suspended';
    case 'canceled':
    case 'incomplete_expired':
      return 'canceled';
    default:
      return 'past_due';
  }
}

export const isTerminal = (stripeStatus: string) => mapStripeStatus(stripeStatus) === 'canceled';

export const hasAccess = (status: string | null | undefined) =>
  status !== 'suspended' && status !== 'canceled';

/**
 * Teste grátis vencido sem pagamento: o acesso é bloqueado até assinar.
 * Mesma regra das telas (status 'active' conta como liberado manualmente) e nunca
 * vale para quem tem assinatura na Stripe; nesse caso quem decide é a assinatura.
 */
export function isExpiredTrial(org: any, now: Date = new Date()): boolean {
  if (!org || org.stripe_subscription_id) return false;
  if (org.subscription_status === 'trial_expired') return true;
  if (org.is_trial !== true || !org.trial_end_date || org.subscription_status === 'active') return false;
  const end = new Date(org.trial_end_date).getTime();
  return Number.isFinite(end) && end < now.getTime();
}

const idOf = (value: any): string | null =>
  typeof value === 'string' ? value : value?.id ?? null;

// A versão da API do endpoint define o formato do evento: até a 2024-12-18 o campo é
// invoice.subscription; a partir da 2025-03-31 (basil) ele mudou para invoice.parent.
export function getInvoiceSubscriptionId(invoice: any): string | null {
  return idOf(invoice?.subscription) ?? idOf(invoice?.parent?.subscription_details?.subscription);
}

export const getCustomerId = (object: any): string | null => idOf(object?.customer);

export function getScheduledCancelAt(subscription: any): string | null {
  if (isTerminal(subscription.status)) return null;
  const seconds =
    subscription.cancel_at ??
    (subscription.cancel_at_period_end
      ? subscription.current_period_end ?? subscription.items?.data?.[0]?.current_period_end
      : null);
  return seconds ? new Date(seconds * 1000).toISOString() : null;
}

export interface BillingPlan {
  status: LocalStatus;
  update: Record<string, any>;
  registeredFailure: boolean;
  failureCount: number;
  deadline: Date | null;
  cancelAt: string | null;
}

const time = (value: any) => (value ? new Date(value).getTime() : null);

/**
 * Decide o estado local de uma organização a partir da assinatura real na Stripe.
 * Função pura: não lê nem grava nada.
 */
export function planBillingUpdate(
  org: any,
  subscription: any,
  { now, paymentFailed }: { now: Date; paymentFailed: boolean }
): BillingPlan {
  const mapped = mapStripeStatus(subscription.status);
  const owing = mapped === 'past_due' || mapped === 'suspended';
  const previousCount = org.payment_failure_count ?? 0;

  const registeredFailure = owing && paymentFailed;
  const failureCount = mapped === 'active' ? 0 : previousCount + (registeredFailure ? 1 : 0);

  let firstFailureAt: string | null = org.first_payment_failure_at ?? null;
  if (mapped === 'active') firstFailureAt = null;
  else if (owing && !firstFailureAt) firstFailureAt = now.toISOString();

  const deadline = owing ? new Date(time(firstFailureAt)! + GRACE_PERIOD_MS) : null;
  const graceOver = failureCount >= MAX_FAILURES_BEFORE_SUSPEND || (deadline !== null && now > deadline);
  const status = mapped === 'past_due' && graceOver ? 'suspended' : mapped;
  const cancelAt = getScheduledCancelAt(subscription);

  const update: Record<string, any> = {};
  const set = (key: string, value: any) => { if (org[key] !== value) update[key] = value; };

  set('subscription_status', status);
  set('stripe_subscription_id', subscription.id);
  if (getCustomerId(subscription)) set('stripe_customer_id', getCustomerId(subscription));
  if (failureCount !== previousCount) update.payment_failure_count = failureCount;
  if (time(org.first_payment_failure_at) !== time(firstFailureAt)) update.first_payment_failure_at = firstFailureAt;
  if (registeredFailure) update.last_payment_failure_at = now.toISOString();
  if (mapped === 'active') {
    set('is_trial', false);
    set('payment_method_added', true);
  }
  // A coluna só existe depois da migração 20261219; sem ela, o restante continua funcionando.
  if ('subscription_cancel_at' in org && time(org.subscription_cancel_at) !== time(cancelAt)) {
    update.subscription_cancel_at = cancelAt;
  }

  return { status, update, registeredFailure, failureCount, deadline, cancelAt };
}
