/**
 * Leitura da API REST da loja (`/wp-json/wc/v3`). Só GET: a chave pedida é de
 * leitura. A chave vai no cabeçalho, nunca na URL (que fica em log), mesmo que
 * o WooCommerce aceite as duas formas.
 */
import { fetchNoEnderecoConferido } from "@/lib/automation/outbound-fetch";
import { assertDestinoResolvidoSeguro } from "@/lib/automation/outbound-ip";
import { assertSafeOutboundUrl } from "@/lib/automation/outbound-url";
import type { FormaDePagamento, StatusDaLoja } from "@/lib/woocommerce/loja";

export interface CredencialDaLoja {
  storeUrl: string;
  chave: string;
  segredo: string;
}

export type ErroDaLoja =
  | "endereco_recusado"
  | "endereco_redireciona"
  | "loja_inalcancavel"
  | "chave_recusada"
  | "api_nao_encontrada"
  | "loja_com_erro"
  | "resposta_invalida";

export type BuscaNaLoja = (url: string, init: RequestInit) => Promise<Response>;

export type RetratoDaLoja =
  | {
      ok: true;
      statuses: StatusDaLoja[];
      gateways: FormaDePagamento[];
      /** Situação por tópico, só dos webhooks que apontam para cá; `null` = a chave não pôde ler. */
      webhooks: Record<string, string> | null;
    }
  | { ok: false; erro: ErroDaLoja };

const PRAZO_MS = 15_000;
const TETO_DE_BYTES = 2_000_000;
const TOPICOS = ["order.created", "order.updated"];

class FalhaDaLoja extends Error {
  constructor(readonly erro: ErroDaLoja) {
    super(erro);
  }
}

const buscaProtegida: BuscaNaLoja = async (url, init) => {
  let enderecos;
  try {
    assertSafeOutboundUrl(url);
    enderecos = await assertDestinoResolvidoSeguro(new URL(url).hostname);
  } catch (e) {
    const motivo = e instanceof Error ? e.message : "";
    throw new FalhaDaLoja(/dns/.test(motivo) ? "loja_inalcancavel" : "endereco_recusado");
  }
  return fetchNoEnderecoConferido(url, init, enderecos);
};

async function lerComTeto(res: Response): Promise<string> {
  const leitor = res.body?.getReader();
  if (!leitor) return "";
  const partes: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await leitor.read();
    if (done) return Buffer.concat(partes).toString("utf8");
    total += value.byteLength;
    if (total > TETO_DE_BYTES) {
      await leitor.cancel();
      throw new FalhaDaLoja("resposta_invalida");
    }
    partes.push(value);
  }
}

async function ler(
  c: CredencialDaLoja,
  rota: string,
  buscar: BuscaNaLoja,
): Promise<Record<string, unknown>[]> {
  let status: number;
  let corpo: string;
  try {
    const res = await buscar(`${c.storeUrl}/wp-json/wc/v3/${rota}`, {
      method: "GET",
      headers: {
        authorization: `Basic ${Buffer.from(`${c.chave}:${c.segredo}`).toString("base64")}`,
        accept: "application/json",
      },
      signal: AbortSignal.timeout(PRAZO_MS),
    });
    status = res.status;
    corpo = await lerComTeto(res);
  } catch (e) {
    throw e instanceof FalhaDaLoja ? e : new FalhaDaLoja("loja_inalcancavel");
  }
  if (status >= 300 && status < 400) throw new FalhaDaLoja("endereco_redireciona");
  if (status === 401 || status === 403) throw new FalhaDaLoja("chave_recusada");
  if (status === 404) throw new FalhaDaLoja("api_nao_encontrada");
  if (status !== 200) throw new FalhaDaLoja("loja_com_erro");
  let dados: unknown;
  try {
    dados = JSON.parse(corpo.replace(/^\uFEFF/, ""));
  } catch {
    throw new FalhaDaLoja("resposta_invalida");
  }
  if (!Array.isArray(dados)) throw new FalhaDaLoja("resposta_invalida");
  return dados.filter((x): x is Record<string, unknown> => x !== null && typeof x === "object");
}

/** O título é editável na loja e aceita HTML; aqui é só rótulo. */
const rotulo = (...opcoes: unknown[]): string => {
  for (const o of opcoes) {
    const limpo = typeof o === "string" ? o.replace(/<[^>]*>/g, "").trim() : "";
    if (limpo) return limpo.slice(0, 120);
  }
  return "";
};

export async function consultarLoja(
  c: CredencialDaLoja,
  urlDeEntrega: string,
  buscar: BuscaNaLoja = buscaProtegida,
): Promise<RetratoDaLoja> {
  try {
    const statuses = (await ler(c, "reports/orders/totals", buscar)).flatMap((s) =>
      typeof s.slug === "string" && s.slug ? [{ slug: s.slug, nome: rotulo(s.name, s.slug) }] : [],
    );
    const gateways = (await ler(c, "payment_gateways", buscar)).flatMap((g) =>
      typeof g.id === "string" && g.id
        ? [{ id: g.id, titulo: rotulo(g.title, g.method_title, g.id), ativo: g.enabled === true }]
        : [],
    );
    // Conferência extra: sem ela a conexão continua valendo.
    const webhooks = await ler(c, "webhooks?per_page=100", buscar).then(
      (linhas) => {
        const daqui = linhas.filter((w) => w.delivery_url === urlDeEntrega);
        return Object.fromEntries(
          TOPICOS.map((topico) => {
            const doTopico = daqui.filter((w) => w.topic === topico).map((w) => String(w.status));
            return [topico, doTopico.includes("active") ? "active" : (doTopico[0] ?? "ausente")];
          }),
        );
      },
      () => null,
    );
    return { ok: true, statuses, gateways, webhooks };
  } catch (e) {
    if (e instanceof FalhaDaLoja) return { ok: false, erro: e.erro };
    throw e;
  }
}
