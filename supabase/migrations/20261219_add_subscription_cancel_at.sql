-- Data em que a assinatura termina quando o cliente agenda o cancelamento na
-- Stripe. Até essa data a Stripe mantém o status 'active'.
alter table organizations
  add column if not exists subscription_cancel_at timestamptz;

-- Já descrita em scripts/webhook-idempotency.sql; repetida aqui porque o webhook
-- depende dela para não processar (e não avisar) duas vezes o mesmo evento.
create table if not exists stripe_webhook_events (
  id uuid primary key default gen_random_uuid(),
  stripe_event_id varchar not null unique,
  event_type varchar not null,
  organization_id uuid references organizations(id),
  processed_at timestamp default now(),
  metadata jsonb,
  created_at timestamp default now()
);

-- Sem policies: só o service role (servidor) acessa.
alter table stripe_webhook_events enable row level security;
