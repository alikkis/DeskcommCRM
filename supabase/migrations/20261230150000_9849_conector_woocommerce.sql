-- manifest: conector do WooCommerce (módulo opcional `woocommerce`, desligado de fábrica). `tenant_integrations` e `webhook_events_log` passam a aceitar o provedor 'woocommerce'; índice único parcial dá idempotência ao receptor; `fn_woocommerce_gravar_pedido` grava o pedido sob as mesmas travas da anonimização (molde de `fn_yampi_gravar_pedido`). `orders_external_provider_check` NÃO muda: o pedido grava como `external`, com `external_id` prefixado por `woocommerce:` (doutrina da #2442). Idempotente; espelho no `supabase/baseline.sql`.

do $woocommerce_provedor$
begin
  alter table public.tenant_integrations
    drop constraint if exists tenant_integrations_provider_check,
    add constraint tenant_integrations_provider_check check (provider in (
      'nuvemshop', 'vtex', 'shopify', 'loja_integrada', 'yampi', 'woocommerce'
    ));

  alter table public.webhook_events_log
    drop constraint if exists webhook_events_log_provider_check,
    add constraint webhook_events_log_provider_check check (provider in (
      'waha', 'nuvemshop', 'generic', 'meta_cloud', 'zernio', 'datafy', 'telegram', 'twilio',
      'stripe', 'asaas', 'efi', 'loja_integrada', 'yampi', 'woocommerce'
    ));
end
$woocommerce_provedor$;

create unique index if not exists uniq_webhook_events_log_woocommerce
  on public.webhook_events_log (organization_id, external_id)
  where provider = 'woocommerce' and external_id is not null;

-- A escrita do pedido do WooCommerce, sob as MESMAS travas da anonimização e na
-- mesma ordem dela (ver `fn_yampi_gravar_pedido`, de onde o corpo vem).
create or replace function public.fn_woocommerce_gravar_pedido(
  p_org uuid,
  p_external_id text,
  p_referencia timestamptz,
  p_telefone text,
  p_email text,
  p_contato uuid,
  p_operacional jsonb,
  p_pessoal jsonb
)
returns jsonb language plpgsql volatile
set search_path = public, pg_temp as $$
declare
  v_pedido public.orders;
  v_op public.orders := jsonb_populate_record(null::public.orders, coalesce(p_operacional, '{}'::jsonb));
  v_pe public.orders := jsonb_populate_record(null::public.orders, coalesce(p_pessoal, '{}'::jsonb));
  v_pessoal boolean;
  v_vinculo_apagado boolean;
  v_sobrevivente uuid := p_contato;
  v_acima uuid;
begin
  -- Ficha absorvida: a trava da SOBREVIVENTE vem antes da dela, a ordem da
  -- cascata (que trava a sobrevivente, vira a ficha e só então, na recursão,
  -- trava as absorvidas). Na ordem inversa, as duas esperariam uma à outra.
  for v_i in 1..5 loop
    select c.is_merged_into into v_acima
      from public.contacts c
     where c.organization_id = p_org and c.id = v_sobrevivente;
    exit when v_acima is null;
    v_sobrevivente := v_acima;
  end loop;
  if v_sobrevivente is not null and v_sobrevivente is distinct from p_contato then
    perform public.fn_service_lock(p_org, v_sobrevivente);
  end if;
  if p_contato is not null then
    perform public.fn_service_lock(p_org, p_contato);
  end if;
  perform pg_advisory_xact_lock_shared(public.fn_lgpd_chave_da_marca(p_org));

  select * into v_pedido from public.orders
   where organization_id = p_org and external_provider = 'external' and external_id = p_external_id
   for update;

  -- Sob a trava: um aviso mais velho que o gravado não desfaz o mais novo,
  -- mesmo com dois sendo processados ao mesmo tempo.
  if v_pedido.updated_at_remote > v_op.updated_at_remote then
    return jsonb_build_object('pessoal', false, 'previo', true, 'desatualizado', true);
  end if;

  v_pessoal := p_pessoal is not null
    and not coalesce(v_pedido.is_anonymized, false)
    and not public.fn_lgpd_titular_apagado_desde(p_org, p_referencia, p_telefone, p_email)
    and (p_contato is null or exists (
      select 1 from public.contacts c
       where c.organization_id = p_org and c.id = p_contato and not c.is_anonymized));

  if v_pedido.id is null then
    insert into public.orders (
      organization_id, external_provider, external_id, status, total_cents, currency,
      payment_method, fulfillment_status, ordered_at, updated_at_remote,
      contact_id, customer_external_id, payload, tracking_code)
    values (
      p_org, 'external', p_external_id, v_op.status, v_op.total_cents, coalesce(v_op.currency, 'UAH'),
      v_op.payment_method, v_op.fulfillment_status, v_op.ordered_at, v_op.updated_at_remote,
      case when v_pessoal then p_contato end,
      case when v_pessoal then v_pe.customer_external_id end,
      coalesce(v_op.payload, '{}'::jsonb),
      case when v_pessoal then v_pe.tracking_code end);
  elsif v_pessoal then
    update public.orders set
      status = v_op.status, total_cents = v_op.total_cents, currency = coalesce(v_op.currency, currency),
      payment_method = v_op.payment_method, fulfillment_status = v_op.fulfillment_status,
      ordered_at = v_op.ordered_at, updated_at_remote = v_op.updated_at_remote, updated_at = now(),
      payload = coalesce(v_op.payload, payload),
      contact_id = p_contato, customer_external_id = v_pe.customer_external_id,
      tracking_code = v_pe.tracking_code
     where id = v_pedido.id;
  else
    -- Suprimido: o operacional muda. A linha sem contato perde o pessoal e não
    -- ganha marca (é um pedido sem contato como os outros). A linha ainda ligada
    -- a um contato já anonimizado (a cascata não a alcançou) é tratada como a
    -- cascata a trataria: perde o pessoal e é marcada. A ligada a outro contato
    -- vivo não é tocada no pessoal.
    v_vinculo_apagado := v_pedido.contact_id is not null and exists (
      select 1 from public.contacts c
       where c.organization_id = p_org and c.id = v_pedido.contact_id and c.is_anonymized);
    update public.orders set
      status = v_op.status, total_cents = v_op.total_cents, currency = coalesce(v_op.currency, currency),
      payment_method = v_op.payment_method, fulfillment_status = v_op.fulfillment_status,
      ordered_at = v_op.ordered_at, updated_at_remote = v_op.updated_at_remote, updated_at = now(),
      payload = coalesce(v_op.payload, payload),
      is_anonymized = is_anonymized or v_vinculo_apagado,
      contact_id = case when v_pedido.contact_id is null or v_vinculo_apagado then null else contact_id end,
      customer_external_id = case when v_pedido.contact_id is null or v_vinculo_apagado then null else customer_external_id end,
      tracking_code = case when v_pedido.contact_id is null or v_vinculo_apagado then null else tracking_code end
     where id = v_pedido.id;
  end if;

  return jsonb_build_object('pessoal', v_pessoal, 'previo', v_pedido.id is not null);
end $$;
revoke execute on function public.fn_woocommerce_gravar_pedido(uuid, text, timestamptz, text, text, uuid, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.fn_woocommerce_gravar_pedido(uuid, text, timestamptz, text, text, uuid, jsonb, jsonb) to service_role;

notify pgrst, 'reload schema';
