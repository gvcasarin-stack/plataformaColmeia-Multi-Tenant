-- A constraint organizations_subscription_status_check não incluía 'suspended',
-- fazendo com que toda tentativa de suspender uma organização por
-- inadimplência (webhook de 3ª falha, backstop de 7 dias, botão manual
-- "Suspender agora") falhasse silenciosamente no banco.
alter table organizations
  drop constraint if exists organizations_subscription_status_check;

alter table organizations
  add constraint organizations_subscription_status_check
  check (subscription_status = any (array[
    'trial'::text,
    'active'::text,
    'past_due'::text,
    'suspended'::text,
    'canceled'::text,
    'incomplete'::text,
    'unpaid'::text,
    'trial_expired'::text
  ]));
