/**
 * Consome `woocommerce.order_*` do `event_log`. O evento só aponta a linha do
 * arquivo do webhook; o corpo do pedido é lido de lá.
 *  1. Grava o pedido em `orders` como `external` (doutrina da #2442), sem dado
 *     pessoal no `payload`.
 *  2. Acha ou cria o contato pelo telefone (E.164) ou e-mail.
 *     Contato que nasce aqui vai para a carteira do responsável escolhido.
 *  3. Os gatilhos de automação (`order.created`, `order.paid`,
 *     `order.payment_refused`, `order.tracking_updated`) saem dentro da mesma
 *     função que grava o pedido (`fn_woocommerce_gravar_pedido`).
 *
 * A escrita e a régua da LGPD são as do conector da Yampi.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { audit } from "@/lib/audit";
import { encontrarOuCriarContato } from "@/lib/contacts/encontrar-ou-criar";
import type { EventRow, HandlerResult } from "@/lib/event-log/dispatcher";
import { moduloLigado } from "@/lib/instalacao/modulos";
import { logger } from "@/lib/logger";
import { formatCents } from "@/lib/money";
import { createAdminClient } from "@/lib/supabase/admin";
import { WOOCOMMERCE_PROVIDER } from "@/lib/woocommerce/config";
import { chaveDaLoja, configuracaoDaLoja } from "@/lib/woocommerce/loja";
import { lerPedidoWoo, type ClienteWoo } from "@/lib/woocommerce/pedido";

export const WOOCOMMERCE_ORDER_CONSUMER_KEY = "woocommerce-order.v1";

export const EVENTOS_WOOCOMMERCE = [
  "woocommerce.order_created",
  "woocommerce.order_updated",
] as const;

/** Depois disto, avisar «recebemos seu pedido» já não faz sentido. */
const JANELA_DE_PEDIDO_NOVO_MS = 24 * 60 * 60 * 1000;

interface PedidoGravado {
  contact_id: string | null;
  ordered_at: string | null;
  updated_at_remote: string | null;
  is_anonymized: boolean | null;
}

async function contatoAnonimizado(
  admin: SupabaseClient,
  organizationId: string,
  contactId: string,
): Promise<boolean> {
  const { data, error } = await admin
    .from("contacts")
    .select("is_anonymized")
    .eq("organization_id", organizationId)
    .eq("id", contactId)
    .maybeSingle();
  if (error) throw new Error(`woocommerce_contato: ${error.message}`);
  return (data as { is_anonymized: boolean | null } | null)?.is_anonymized === true;
}

/** Alguém com este telefone ou e-mail foi apagado a pedido depois da referência? */
async function apagadoDesde(
  admin: SupabaseClient,
  organizationId: string,
  referencia: string | null,
  cliente: ClienteWoo,
): Promise<boolean> {
  if (!cliente.phone && !cliente.email) return false;
  const { data, error } = await admin.rpc("fn_lgpd_titular_apagado_desde", {
    p_org: organizationId,
    p_referencia: referencia,
    p_telefone: cliente.phone,
    p_email: cliente.email,
  });
  if (error) throw new Error(`woocommerce_marca_de_apagamento: ${error.message}`);
  return data === true;
}

/**
 * A criação do pedido como a loja a mandou, ou a chegada do aviso se for mais
 * antiga. Sem a data da loja, `null`: falha fechada.
 */
function referenciaDoAviso(recebidoEm: string | null, criadoEm: string | null): string | null {
  if (!criadoEm) return null;
  if (!recebidoEm) return criadoEm;
  return Date.parse(criadoEm) < Date.parse(recebidoEm) ? criadoEm : recebidoEm;
}

/** Falhar aqui não segura o pedido: o contato só fica sem responsável. */
async function entregarAoResponsavel(
  admin: SupabaseClient,
  organizationId: string,
  contactId: string,
  responsavelId: string,
): Promise<void> {
  const { error } = await admin.rpc("fn_definir_carteira_do_cliente", {
    p_org: organizationId,
    p_actor: null,
    p_contact: contactId,
    p_dono: responsavelId,
    p_origem: "automacao",
  });
  if (error) {
    logger.warn("[woocommerce.worker] responsável não aplicado", {
      organization_id: organizationId,
      detalhe: error.message,
    });
    return;
  }
  await audit({
    action: "contact.carteira_changed",
    organizationId,
    resourceType: "contact",
    resourceId: contactId,
    metadata: {
      antes: null,
      depois: responsavelId,
      origem: "automacao",
      motivo: "pedido_woocommerce",
    },
  });
}

export async function processWooCommerceEvent(row: EventRow): Promise<HandlerResult> {
  const consumer_key = WOOCOMMERCE_ORDER_CONSUMER_KEY;
  const fim = (status: HandlerResult["status"], detail: string): HandlerResult => ({
    consumer_key,
    status,
    detail,
  });
  if (!(EVENTOS_WOOCOMMERCE as readonly string[]).includes(row.event_type)) {
    return fim("skipped", "evento_nao_consumido");
  }

  const admin = createAdminClient();
  const org = row.organization_id;
  if (!(await moduloLigado(admin, "woocommerce", org))) return fim("skipped", "modulo_desligado");

  const idDoAviso = row.payload?.webhook_event_id;
  if (typeof idDoAviso !== "string") return fim("skipped", "corpo_do_aviso_indisponivel");
  const { data: aviso, error: erroDoAviso } = await admin
    .from("webhook_events_log")
    .select("payload_parsed, received_at")
    .eq("id", idDoAviso)
    .eq("organization_id", org)
    .eq("provider", WOOCOMMERCE_PROVIDER)
    .maybeSingle();
  if (erroDoAviso) return fim("error", erroDoAviso.message);
  const linha = aviso as {
    payload_parsed?: Record<string, unknown> | null;
    received_at?: string | null;
  } | null;
  // Corpo esvaziado pela retenção: reentregar não o traz de volta.
  if (!linha?.payload_parsed) return fim("skipped", "corpo_do_aviso_indisponivel");

  const { data: integracao, error: erroDaLoja } = await admin
    .from("tenant_integrations")
    .select("store_metadata")
    .eq("organization_id", org)
    .eq("provider", WOOCOMMERCE_PROVIDER)
    .maybeSingle();
  if (erroDaLoja) return fim("error", erroDaLoja.message);
  const loja = configuracaoDaLoja(
    (integracao as { store_metadata?: unknown } | null)?.store_metadata,
  );
  // A loja que mandou o aviso, e não a conectada agora: podem ter trocado no meio.
  const chave =
    typeof row.payload?.loja === "string"
      ? row.payload.loja
      : loja.storeUrl && chaveDaLoja(loja.storeUrl);
  if (!chave) return fim("skipped", "loja_nao_configurada");

  const pedido = lerPedidoWoo(linha.payload_parsed, { ...loja, chave });
  if (!pedido) return fim("skipped", "nao_e_pedido");

  const { data: existente, error: erroDaLeitura } = await admin
    .from("orders")
    .select("contact_id, ordered_at, updated_at_remote, is_anonymized")
    .eq("organization_id", org)
    .eq("external_provider", "external")
    .eq("external_id", pedido.externalId)
    .maybeSingle();
  if (erroDaLeitura) return fim("error", erroDaLeitura.message);
  const anterior = (existente ?? null) as PedidoGravado | null;

  if (
    anterior?.updated_at_remote &&
    pedido.updatedAtRemote &&
    Date.parse(pedido.updatedAtRemote) < Date.parse(anterior.updated_at_remote)
  ) {
    return fim("skipped", "pedido_desatualizado");
  }

  // Titular anonimizado não ganha contato novo nem mensagem.
  const referencia = referenciaDoAviso(linha.received_at ?? null, pedido.createdAtRemote);
  const cliente = pedido.customer;
  let suprimido =
    anterior?.is_anonymized === true ||
    (anterior?.contact_id != null && (await contatoAnonimizado(admin, org, anterior.contact_id))) ||
    (await apagadoDesde(admin, org, referencia, cliente));

  let contactId: string | null = anterior?.contact_id ?? null;
  if (!suprimido && !contactId) {
    const resolvido = await encontrarOuCriarContato(admin, org, {
      nome: cliente.name,
      telefone: cliente.phone,
      email: cliente.email,
      source: WOOCOMMERCE_PROVIDER,
      sourceMetadata: cliente.externalId ? { woocommerce_customer_id: cliente.externalId } : {},
      supressao: { referencia },
    });
    suprimido = resolvido.suprimido === true;
    contactId = resolvido.id;
    if (contactId && resolvido.criado && loja.responsavelId) {
      await entregarAoResponsavel(admin, org, contactId, loja.responsavelId);
    }
  }

  const semComoComparar = contactId === null && !cliente.phone && !cliente.email;

  // Novo é o pedido feito com a loja já conectada, e há pouco: a primeira visita
  // de um pedido antigo (ou de antes da conexão) entra sem mandar mensagem.
  const criadoEm = pedido.createdAtRemote ? Date.parse(pedido.createdAtRemote) : null;
  const novo =
    criadoEm !== null &&
    loja.conectadaEm !== null &&
    criadoEm >= Date.parse(loja.conectadaEm) &&
    Date.now() - criadoEm <= JANELA_DE_PEDIDO_NOVO_MS;

  const { data: gravado, error: erroDaEscrita } = await admin.rpc("fn_woocommerce_gravar_pedido", {
    p_org: org,
    p_external_id: pedido.externalId,
    p_referencia: referencia,
    p_telefone: cliente.phone,
    p_email: cliente.email,
    p_contato: contactId,
    p_operacional: {
      status: pedido.status,
      total_cents: pedido.totalCents,
      currency: pedido.currency,
      payment_method: pedido.paymentMethod,
      fulfillment_status: pedido.fulfillmentStatus,
      ordered_at: pedido.createdAtRemote ?? anterior?.ordered_at ?? pedido.orderedAt,
      updated_at_remote: pedido.updatedAtRemote,
      payload: { ...pedido.payload, pago: pedido.pago },
    },
    p_pessoal:
      suprimido || semComoComparar
        ? null
        : { customer_external_id: cliente.externalId, tracking_code: pedido.trackingCode },
    // Status que a empresa não mapeou não manda mensagem a ninguém.
    p_gatilhos:
      pedido.status === null
        ? null
        : {
            novo,
            recusado: pedido.wooStatus === "failed",
            evento: {
              provider: WOOCOMMERCE_PROVIDER,
              order_id: pedido.externalId,
              order_number: pedido.orderNumber,
              payment_method: pedido.paymentMethod,
              payment_url: pedido.paymentUrl,
              total_cents: pedido.totalCents,
              total_formatted: formatCents(pedido.totalCents, pedido.currency),
              currency: pedido.currency,
            },
          },
  });
  if (erroDaEscrita) return fim("error", erroDaEscrita.message);
  const escrita = (gravado ?? {}) as { previo?: boolean; desatualizado?: boolean };
  if (escrita.desatualizado) return fim("skipped", "pedido_desatualizado");
  return fim("ok", escrita.previo ? "pedido_atualizado" : "pedido_gravado");
}
