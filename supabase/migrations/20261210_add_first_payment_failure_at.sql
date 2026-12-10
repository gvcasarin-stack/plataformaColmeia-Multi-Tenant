-- Adiciona first_payment_failure_at: marca a data da PRIMEIRA falha de pagamento
-- de uma sequência (diferente de last_payment_failure_at, que é sobrescrito a
-- cada nova tentativa falhada). É essa data que o job de reconciliação usa como
-- base para o prazo de 7 dias de suspensão automática por inadimplência, e que
-- os e-mails ao cliente usam para informar a data exata de corte.
alter table organizations
  add column if not exists first_payment_failure_at timestamptz;
