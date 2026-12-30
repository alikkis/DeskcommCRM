/**
 * Tradução do pedido do WooCommerce (REST v3, o corpo que o webhook entrega)
 * para a linha de `orders`. Puro: sem banco e sem rede.
 */
import { normalizePhoneBR } from "@/lib/channels/phone-variants";
import {
  RASCUNHOS,
  STATUS_PADRAO,
  type RegrasDaLoja,
  type StatusDoPedido,
} from "@/lib/woocommerce/loja";

export interface ClienteWoo {
  externalId: string | null;
  name: string | null;
  email: string | null;
  /** Já em E.164, ou `null` quando não dá para saber o país do número. */
  phone: string | null;
}

export interface PedidoWoo {
  externalId: string;
  orderNumber: string;
  wooStatus: string;
  /** `null`: status próprio da loja que a empresa ainda não disse o que é. */
  status: StatusDoPedido | null;
  /** O dinheiro entrou, segundo a loja. */
  pago: boolean;
  totalCents: number;
  currency: string;
  paymentMethod: string | null;
  fulfillmentStatus: string | null;
  trackingCode: string | null;
  /** Link da loja para pagar o pedido (o WooCommerce manda `payment_url`). */
  paymentUrl: string | null;
  createdAtRemote: string | null;
  updatedAtRemote: string | null;
  orderedAt: string;
  customer: ClienteWoo;
  /** Só o operacional: nada que identifique o cliente. */
  payload: Record<string, unknown>;
}

/** O `external_id` é prefixado: o pedido grava como `external` (doutrina da #2442). */
export const PREFIXO_DO_PEDIDO = "woocommerce:";

function objeto(v: unknown): Record<string, unknown> | null {
  return v !== null && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : null;
}

function texto(v: unknown): string | null {
  if (typeof v === "string") return v.trim() || null;
  return typeof v === "number" && Number.isFinite(v) ? String(v) : null;
}

/** Os campos `*_gmt` vêm sem fuso; são UTC. */
function dataGmt(v: unknown): string | null {
  const bruto = texto(v);
  if (!bruto) return null;
  const data = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(bruto) ? bruto : `${bruto}Z`);
  return Number.isNaN(data.getTime()) ? null : data.toISOString();
}

function centavos(v: unknown): number {
  const n = Number.parseFloat(texto(v) ?? "");
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : 0;
}

const E164 = /^[1-9]\d{9,14}$/;
/** Códigos de celular da Ucrânia (sem o zero). */
const CELULAR_UA = /^(39|50|63|66|67|68|73|75|77|9[1-9])\d{7}$/;

function umTelefone(limpo: string, codigo: string): string | null {
  let digitos = limpo.replace(/\D/g, "");
  if (digitos.startsWith("00")) digitos = digitos.slice(2);
  else if (limpo.startsWith("+") && !digitos.startsWith("0")) {
    return E164.test(digitos) ? `+${digitos}` : null;
  }
  if (/^380\d{9}$/.test(digitos)) return `+${digitos}`;
  if (limpo.startsWith("00")) return E164.test(digitos) ? `+${digitos}` : null;

  if (codigo === "UA") {
    // «8 067…» é o prefixo interurbano antigo; «067…» é o de hoje.
    const nacional = /^(?:80|0)(\d{9})$/.exec(digitos)?.[1];
    if (nacional) return `+380${nacional}`;
    return CELULAR_UA.test(digitos) ? `+380${digitos}` : null;
  }
  return codigo === "BR" ? normalizePhoneBR(digitos) : null;
}

/**
 * Telefone do checkout → E.164. O campo é livre: a loja ucraniana recebe
 * «067…», «+38 (067)…», «8067…» e dois números separados por vírgula. Sem país
 * conhecido, devolve `null`: um número adivinhado manda mensagem para outra
 * pessoa.
 */
export function telefoneDoClienteWoo(
  bruto: string | null,
  pais: string | null,
  moeda: string,
): string | null {
  const codigo = pais?.toUpperCase() || (moeda === "UAH" ? "UA" : moeda === "BRL" ? "BR" : "");
  for (const parte of (bruto ?? "").split(/[,;/]/)) {
    const achado = umTelefone(parte.trim(), codigo);
    if (achado) return achado;
  }
  return null;
}

/**
 * O dinheiro entrou? Na entrega (`cod` e as formas que a empresa marcou) a loja
 * põe o pedido em `processing`, e até preenche `date_paid`, sem ter recebido:
 * só conta quando concluído.
 */
function estaPago(
  status: StatusDoPedido | null,
  wooStatus: string,
  naEntrega: boolean,
  dataDoPagamento: unknown,
): boolean {
  if (wooStatus === "completed") return true;
  if (status === null || ["pending", "cancelled", "refunded"].includes(status)) return false;
  if (status === "fulfilled") return true;
  if (naEntrega) return false;
  return status === "paid" || texto(dataDoPagamento) !== null;
}

/**
 * O WooCommerce não tem rastreio no núcleo: lê a extensão oficial «Shipment
 * Tracking» e a chave `_tracking_number`, comum em plugins.
 */
function rastreio(meta: unknown): string | null {
  if (!Array.isArray(meta)) return null;
  for (const item of meta) {
    const chave = texto(objeto(item)?.key);
    const valor = objeto(item)?.value;
    if (chave === "_wc_shipment_tracking_items" && Array.isArray(valor)) {
      const codigo = texto(objeto(valor.at(-1))?.tracking_number);
      if (codigo) return codigo;
    }
    if (chave === "_tracking_number") {
      const codigo = texto(valor);
      if (codigo) return codigo;
    }
  }
  return null;
}

/** `null` quando não há o que gravar: corpo sem id ou rascunho do checkout. */
export function lerPedidoWoo(
  corpo: Record<string, unknown>,
  regras: RegrasDaLoja,
): PedidoWoo | null {
  const id = texto(corpo.id);
  const wooStatus = texto(corpo.status)?.toLowerCase();
  if (!id || !wooStatus || RASCUNHOS.has(wooStatus)) return null;

  const billing = objeto(corpo.billing) ?? {};
  const shipping = objeto(corpo.shipping) ?? {};
  const moeda = texto(corpo.currency)?.toUpperCase();
  const currency = moeda?.length === 3 ? moeda : "UAH";
  const metodo = texto(corpo.payment_method);
  const naEntrega =
    metodo !== null && (metodo === "cod" || regras.pagamentoNaEntrega.includes(metodo));
  const mapeado = Object.hasOwn(regras.mapaDeStatus, wooStatus)
    ? regras.mapaDeStatus[wooStatus]!
    : Object.hasOwn(STATUS_PADRAO, wooStatus)
      ? STATUS_PADRAO[wooStatus]!
      : null;
  const status = mapeado === "paid" && naEntrega ? "pending" : mapeado;
  const pago = estaPago(status, wooStatus, naEntrega, corpo.date_paid_gmt);
  const trackingCode = rastreio(corpo.meta_data);
  const createdAtRemote = dataGmt(corpo.date_created_gmt);
  const clienteId = texto(corpo.customer_id);
  const nome = [texto(billing.first_name), texto(billing.last_name)].filter(Boolean).join(" ");
  const itens = Array.isArray(corpo.line_items) ? corpo.line_items : [];

  return {
    externalId: `${PREFIXO_DO_PEDIDO}${regras.chave}:${id}`,
    orderNumber: texto(corpo.number) ?? id,
    wooStatus,
    status,
    pago,
    totalCents: centavos(corpo.total),
    currency,
    paymentMethod: texto(corpo.payment_method_title) ?? metodo,
    fulfillmentStatus: status === "shipped" || status === "delivered" ? status : null,
    trackingCode,
    paymentUrl: texto(corpo.payment_url),
    createdAtRemote,
    updatedAtRemote: dataGmt(corpo.date_modified_gmt),
    orderedAt: createdAtRemote ?? new Date().toISOString(),
    customer: {
      // `0` é a compra sem cadastro: não identifica ninguém.
      externalId: clienteId && clienteId !== "0" ? clienteId : null,
      name: nome || null,
      email: texto(billing.email),
      phone:
        telefoneDoClienteWoo(texto(billing.phone), texto(billing.country), currency) ??
        telefoneDoClienteWoo(texto(shipping.phone), texto(shipping.country), currency),
    },
    payload: {
      platform: "woocommerce",
      number: texto(corpo.number) ?? id,
      woo_status: wooStatus,
      payment_method_id: metodo,
      line_items: itens.map((bruto) => {
        const item = objeto(bruto) ?? {};
        return {
          name: texto(item.name),
          sku: texto(item.sku),
          quantity: Number(item.quantity) || 0,
          total_cents: centavos(item.total),
        };
      }),
    },
  };
}
