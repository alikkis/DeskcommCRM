/**
 * O que se sabe da loja conectada: endereço, status e formas de pagamento que
 * ela tem, e o que a empresa decidiu sobre eles. Mora em
 * `tenant_integrations.store_metadata` e este arquivo é o único que lê o formato.
 */
export const STATUS_DO_PEDIDO = [
  "pending",
  "paid",
  "fulfilled",
  "shipped",
  "delivered",
  "cancelled",
  "refunded",
] as const;
export type StatusDoPedido = (typeof STATUS_DO_PEDIDO)[number];

/** Os status do núcleo do WooCommerce. Fora daqui, só o mapa da empresa decide. */
export const STATUS_PADRAO: Readonly<Record<string, StatusDoPedido>> = {
  pending: "pending",
  "on-hold": "pending",
  failed: "pending",
  processing: "paid",
  completed: "fulfilled",
  cancelled: "cancelled",
  trash: "cancelled",
  refunded: "refunded",
};

/** Rascunhos do checkout: não são pedido. */
export const RASCUNHOS: ReadonlySet<string> = new Set(["checkout-draft", "auto-draft", "draft"]);

export interface StatusDaLoja {
  slug: string;
  nome: string;
}

export interface FormaDePagamento {
  id: string;
  titulo: string;
  ativo: boolean;
}

export type MapaDeStatus = Readonly<Record<string, StatusDoPedido>>;

/** O que a tradução do pedido precisa saber. */
export interface RegrasDaLoja {
  /** Separa pedidos de mesmo número vindos de lojas diferentes. */
  chave: string;
  mapaDeStatus: MapaDeStatus;
  /** Ids das formas em que o dinheiro só chega na entrega. `cod` conta sempre. */
  pagamentoNaEntrega: readonly string[];
}

export interface ConfiguracaoDaLoja {
  storeUrl: string | null;
  /** Pedido criado antes disto não dispara automação. */
  conectadaEm: string | null;
  statuses: StatusDaLoja[];
  gateways: FormaDePagamento[];
  webhooks: Record<string, string> | null;
  mapaDeStatus: Record<string, StatusDoPedido>;
  pagamentoNaEntrega: string[];
  /** Quem recebe na carteira o contato que nasce de um pedido. */
  responsavelId: string | null;
}

/** `https://loja.ua/pasta`, sem barra final; `null` quando não serve como endereço. */
export function enderecoDaLoja(bruto: string): string | null {
  const texto = bruto.trim();
  if (!texto) return null;
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(texto) ? texto : `https://${texto}`);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (url.username || url.password || !url.hostname.includes(".")) return null;
    return `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
  } catch {
    return null;
  }
}

/** Protocolo e `www.` mudam sem a loja mudar; o resto do endereço, não. */
export function chaveDaLoja(storeUrl: string): string {
  const url = new URL(storeUrl);
  return `${url.host.replace(/^www\./, "")}${url.pathname.replace(/\/+$/, "")}`.toLowerCase();
}

/** Só uma sugestão para a primeira conexão: quem decide é a empresa, na tela. */
export function pareceNaEntrega(forma: Pick<FormaDePagamento, "id" | "titulo">): boolean {
  return /\bcod\b|(^|_)cod($|_)|cash.?on.?delivery|накладен|наложен|післяплат|na entrega|contra.?reembolso/i.test(
    `${forma.id} ${forma.titulo}`,
  );
}

const registro = (v: unknown): Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
const lista = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.map(registro) : []);
const texto = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

export function configuracaoDaLoja(metadata: unknown): ConfiguracaoDaLoja {
  const m = registro(metadata);
  const webhooks = registro(m.webhooks);
  return {
    storeUrl: texto(m.store_url),
    conectadaEm: texto(m.conectada_em),
    statuses: lista(m.statuses).flatMap((s) => {
      const slug = texto(s.slug);
      return slug ? [{ slug, nome: texto(s.nome) ?? slug }] : [];
    }),
    gateways: lista(m.gateways).flatMap((g) => {
      const id = texto(g.id);
      return id ? [{ id, titulo: texto(g.titulo) ?? id, ativo: g.ativo === true }] : [];
    }),
    webhooks: m.webhooks
      ? Object.fromEntries(
          Object.entries(webhooks).filter((e): e is [string, string] => typeof e[1] === "string"),
        )
      : null,
    mapaDeStatus: Object.fromEntries(
      Object.entries(registro(m.mapa_de_status)).filter((e): e is [string, StatusDoPedido] =>
        (STATUS_DO_PEDIDO as readonly unknown[]).includes(e[1]),
      ),
    ),
    pagamentoNaEntrega: Array.isArray(m.pagamento_na_entrega)
      ? m.pagamento_na_entrega.filter((x): x is string => typeof x === "string")
      : [],
    responsavelId: texto(m.responsavel_id),
  };
}

export function metadataDaLoja(c: ConfiguracaoDaLoja): Record<string, unknown> {
  return {
    store_url: c.storeUrl,
    conectada_em: c.conectadaEm,
    statuses: c.statuses,
    gateways: c.gateways,
    webhooks: c.webhooks,
    mapa_de_status: c.mapaDeStatus,
    pagamento_na_entrega: c.pagamentoNaEntrega,
    responsavel_id: c.responsavelId,
  };
}

/** Os status que a loja usa e o CRM ainda não sabe o que significam. */
export function semMapa(c: Pick<ConfiguracaoDaLoja, "statuses" | "mapaDeStatus">): StatusDaLoja[] {
  return c.statuses.filter(
    ({ slug }) =>
      !RASCUNHOS.has(slug) &&
      !Object.hasOwn(c.mapaDeStatus, slug) &&
      !Object.hasOwn(STATUS_PADRAO, slug),
  );
}
