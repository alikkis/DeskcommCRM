/**
 * Consome `woocommerce.order_*` do `event_log`. O evento só aponta a linha do
 * arquivo do webhook; o corpo do pedido é lido de lá.
 *  1. Grava o pedido em `orders` como `external` (doutrina da #2442), sem dado
 *     pessoal no `payload`.
 *  2. Acha ou cria o contato pelo telefone (E.164) ou e-mail.
 *  3. Emite os gatilhos de automação (`order.created`, `order.paid`,
 *     `order.payment_refused`, `order.tracking_updated`).
 *
 * A escrita e a régua da LGPD são as do conector da Yampi.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { encontrarOuCriarContato } from "@/lib/contacts/encontrar-ou-criar";
import type { EventRow, HandlerResult } from "@/lib/event-log/dispatcher";
import { moduloLigado } from "@/lib/instalacao/modulos";
import { logger } from "@/lib/logger";
import { formatCents } from "@/lib/money";
import type { GatilhoDeAutomacao } from "@/lib/schemas/webhooks";
import { createAdminClient } from "@/lib/supabase/admin";
import { WOOCOMMERCE_PROVIDER } from "@/lib/woocommerce/config";
import { lerPedidoWoo, type ClienteWoo, type StatusDoPedido } from "@/lib/woocommerce/pedido";

export const WOOCOMMERCE_ORDER_CONSUMER_KEY = "woocommerce-order.v1";

export const EVENTOS_WOOCOMMERCE = [
  "woocommerce.order_created",
  "woocommerce.order_updated",
] as const;

/** Pedido visto pela primeira vez até um dia depois de criado é pedido novo. */
const JANELA_DE_PEDIDO_NOVO_MS = 24 * 60 * 60 * 1000;

const POSTO_DO_STATUS: Record<StatusDoPedido, number> = {
  pending: 0,
  paid: 1,
  fulfilled: 2,
  shipped: 3,
  delivered: 4,
  cancelled: 5,
  refunded: 5,
};

/**
 * Aviso COMPROVADAMENTE mais novo vale como veio (a loja pode reabrir um pedido
 * cancelado). Sem essa prova, o status não volta: a fila não promete ordem.
 */
function statusAGravar(
  anterior: PedidoGravado | null,
  novo: StatusDoPedido,
  modificadoEm: string | null,
): StatusDoPedido {
  if (!anterior) return novo;
  if (
    anterior.updated_at_remote &&
    modificadoEm &&
    Date.parse(modificadoEm) > Date.parse(anterior.updated_at_remote)
  ) {
    return novo;
  }
  const atual = anterior.status as StatusDoPedido;
  if (!(atual in POSTO_DO_STATUS)) return novo;
  return POSTO_DO_STATUS[novo] >= POSTO_DO_STATUS[atual] ? novo : atual;
}

interface PedidoGravado {
  contact_id: string | null;
  status: string;
  tracking_code: string | null;
  ordered_at: string | null;
  updated_at_remote: string | null;
  is_anonymized: boolean | null;
  payload: { pago?: boolean; woo_status?: string } | null;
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

async function emitir(
  admin: SupabaseClient,
  organizationId: string,
  tipo: GatilhoDeAutomacao,
  contactId: string,
  payload: Record<string, unknown>,
): Promise<void> {
  const { error } = await admin.from("event_log").insert({
    organization_id: organizationId,
    event_type: tipo,
    entity_kind: "contact",
    entity_id: contactId,
    payload: { ...payload, contact_id: contactId },
  });
  if (error) {
    logger.error("[woocommerce.worker] emit failed", {
      organization_id: organizationId,
      tipo,
      detalhe: error.message,
    });
  }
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

  const pedido = lerPedidoWoo(linha.payload_parsed);
  if (!pedido) return fim("skipped", "nao_e_pedido");

  const { data: existente, error: erroDaLeitura } = await admin
    .from("orders")
    .select(
      "contact_id, status, tracking_code, ordered_at, updated_at_remote, is_anonymized, payload",
    )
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
  }

  const status = statusAGravar(anterior, pedido.status, pedido.updatedAtRemote);
  const trackingCode = pedido.trackingCode ?? anterior?.tracking_code ?? null;
  const semComoComparar = contactId === null && !cliente.phone && !cliente.email;

  const { data: gravado, error: erroDaEscrita } = await admin.rpc("fn_woocommerce_gravar_pedido", {
    p_org: org,
    p_external_id: pedido.externalId,
    p_referencia: referencia,
    p_telefone: cliente.phone,
    p_email: cliente.email,
    p_contato: contactId,
    p_operacional: {
      status,
      total_cents: pedido.totalCents,
      currency: pedido.currency,
      payment_method: pedido.paymentMethod,
      fulfillment_status: pedido.fulfillmentStatus,
      ordered_at: pedido.createdAtRemote ?? anterior?.ordered_at ?? pedido.orderedAt,
      updated_at_remote: pedido.updatedAtRemote ?? anterior?.updated_at_remote ?? null,
      payload: { ...pedido.payload, pago: pedido.pago },
    },
    p_pessoal:
      suprimido || semComoComparar
        ? null
        : { customer_external_id: cliente.externalId, tracking_code: trackingCode },
  });
  if (erroDaEscrita) return fim("error", erroDaEscrita.message);
  const escrita = (gravado ?? {}) as {
    pessoal?: boolean;
    previo?: boolean;
    desatualizado?: boolean;
  };
  if (escrita.desatualizado) return fim("skipped", "pedido_desatualizado");
  const feito = escrita.previo ? "pedido_atualizado" : "pedido_gravado";

  // De novo antes de emitir: a anonimização pode ter corrido depois da escrita.
  if (
    suprimido ||
    escrita.pessoal !== true ||
    !contactId ||
    (await apagadoDesde(admin, org, referencia, cliente)) ||
    (await contatoAnonimizado(admin, org, contactId))
  ) {
    return fim("ok", feito);
  }

  const comum = {
    provider: WOOCOMMERCE_PROVIDER,
    order_id: pedido.externalId,
    order_number: pedido.orderNumber,
    status,
    payment_method: pedido.paymentMethod,
    payment_url: pedido.paymentUrl,
    tracking_code: trackingCode,
    total_cents: pedido.totalCents,
    total_formatted: formatCents(pedido.totalCents, pedido.currency),
    currency: pedido.currency,
  };
  const gatilhos: GatilhoDeAutomacao[] = [];
  const novo =
    !escrita.previo &&
    pedido.createdAtRemote !== null &&
    Date.parse(pedido.updatedAtRemote ?? pedido.createdAtRemote) -
      Date.parse(pedido.createdAtRemote) <=
      JANELA_DE_PEDIDO_NOVO_MS;
  // Pedido ANTIGO visto pela primeira vez (loja recém-conectada) não dispara nada.
  if (novo) {
    gatilhos.push("order.created");
    if (pedido.pago) gatilhos.push("order.paid");
    if (pedido.wooStatus === "failed") gatilhos.push("order.payment_refused");
  } else if (anterior) {
    if (pedido.pago && anterior.payload?.pago !== true) gatilhos.push("order.paid");
    if (pedido.wooStatus === "failed" && anterior.payload?.woo_status !== "failed") {
      gatilhos.push("order.payment_refused");
    }
    const rastreioNovo = Boolean(pedido.trackingCode) && pedido.trackingCode !== anterior.tracking_code;
    const saiuParaEntrega =
      status !== anterior.status && (status === "shipped" || status === "delivered");
    if (rastreioNovo || saiuParaEntrega) gatilhos.push("order.tracking_updated");
  }
  for (const tipo of gatilhos) await emitir(admin, org, tipo, contactId, comum);

  return fim("ok", feito);
}
