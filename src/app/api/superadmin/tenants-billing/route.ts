import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServiceRoleClient } from '@/lib/supabase/service';
import { devLog } from '@/lib/utils/productionLogger';
import { requireSuperadmin } from '@/lib/billing/auth';

export async function GET(request: NextRequest) {
  try {
    const user = await requireSuperadmin(request);
    if (user instanceof NextResponse) return user;

    const supabase = createSupabaseServiceRoleClient();

    const { data: orgs, error } = await supabase
      .from('organizations')
      .select('*, plans (name, price)')
      .order('subscription_status', { ascending: false })
      .order('payment_failure_count', { ascending: false });

    if (error) {
      devLog.error('[TenantsBilling] Erro ao buscar orgs:', error);
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    const data = (orgs || []).map((o: any) => ({
      id: o.id,
      name: o.name,
      slug: o.slug,
      status: o.status,
      subscription_status: o.subscription_status,
      subscription_cancel_at: o.subscription_cancel_at ?? null,
      payment_failure_count: o.payment_failure_count,
      last_payment_failure_at: o.last_payment_failure_at,
      first_payment_failure_at: o.first_payment_failure_at,
      stripe_customer_id: o.stripe_customer_id,
      stripe_subscription_id: o.stripe_subscription_id,
      is_trial: o.is_trial,
      trial_end_date: o.trial_end_date,
      updated_at: o.updated_at,
      plans: o.plans,
    }));
    return NextResponse.json({ success: true, data });
  } catch (error: any) {
    devLog.error('[TenantsBilling] Erro:', error.message);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
