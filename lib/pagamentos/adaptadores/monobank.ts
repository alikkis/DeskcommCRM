/**
 * O MONOBANK (Ucrânia) como gateway da EMPRESA que cobra o cliente dela, em
 * hryvnia: uma fatura com página de pagamento (cartão, Apple Pay, Google Pay ou o
 * aplicativo do banco). Não tem Pix, e o banco não pede documento do pagador.
 *
 * Tudo aqui saiu da documentação (monobank.ua/api-docs/acquiring), lida em
 * 31/12/2026. Nada foi medido numa conta de teste ainda. O que não é óbvio:
 * - O endereço do aviso vai em CADA fatura, com o segredo da conta na URL. O banco
 *   também assina o corpo (`X-Sign`); conferir a assinatura pede guardar e renovar a
 *   chave pública dele, e fica para depois. O aviso é só pista: quem prova é a releitura.
 * - Não existe busca pela referência. O extrato a traz, mas só depois de alguém
 *   tentar pagar: ver `buscarPorReferencia`.
 * - A fatura vive no máximo 30 dias, contados da criação, e o banco corta em silêncio o
 *   que passar. O nosso prazo vai até o fim do dia: por isso o limite é de 29.
 * - O banco não avisa que a fatura expirou: quem descobre é a conferência periódica.
 * - Com o cupom fiscal (ПРРО) ligado, criar sem a lista de itens dá 400. Nem a conta
 *   nem o código do erro dizem que foi isso: ver `criar`.
 * - O token não diz se é de teste ou de produção: a pessoa escolhe ao conectar.
 */
import { z } from "zod";

import { ErroDoProvedor } from "@/lib/erro-do-provedor";
import { logger } from "@/lib/logger";

import { hashDoToken, PARAMETRO_DO_TOKEN_NA_URL, verificarOrigem } from "../assinatura";
import { AVISO_EM_CADA_COBRANCA, type AdaptadorDeRecebimento, type CobrancaLida, type ContextoDoRecebimento, type Instrumento, type SituacaoNoGateway } from "./porta";

const BASE = "https://api.monobank.ua";
/** ISO 4217 numérico da hryvnia. */
const CCY_UAH = 980;
const TEMPO_LIMITE_MS = 20_000;
const TENTATIVAS = 3;
const DIA_MS = 86_400_000;
const VIDA_MAXIMA_MS = 30 * DIA_MS;
/** O prazo é um dia civil sem fuso: a folga garante que ele acabe em qualquer lugar antes da fatura. */
const FOLGA_DO_FUSO_MS = DIA_MS / 2;
/** Quanto do extrato se lê atrás de uma referência. A reserva sem resposta é procurada em minutos. */
const EXTRATO_MS = 7 * DIA_MS;
/** Só o que cabe num cabeçalho HTTP. A documentação não descreve a forma do token. */
const TOKEN = /^[\x21-\x7e]{10,300}$/;
const CODIGO_SEGURO = /^[A-Za-z0-9_.:-]{1,80}$/;

const SITUACAO: Readonly<Record<string, SituacaoNoGateway>> = {
  created: "pendente",
  processing: "pendente",
  success: "paga",
  reversed: "estornada",
  // Ninguém mais paga por ela.
  expired: "cancelada",
  // `failure` fica de fora de propósito, e vira `desconhecida`: a documentação não diz se a
  // mesma página aceita outra tentativa. Assim a equipe é avisada e o lembrete não sai.
};

const fatura = z.object({
  invoiceId: z.string().min(1).max(128),
  status: z.string().min(1).max(40),
  amount: z.number().int(),
  ccy: z.number().int(),
  reference: z.string().nullish(),
  modifiedDate: z.string().nullish(),
  cancelList: z.array(z.object({ status: z.string(), amount: z.number().int().nullish() })).nullish(),
});
type Fatura = z.infer<typeof fatura>;
const pistaDoBanco = fatura.pick({ invoiceId: true, status: true, reference: true });
const criada = z.object({ invoiceId: z.string().min(1).max(128), pageUrl: z.string() });
const extrato = z.object({ list: z.array(z.object({ invoiceId: z.string().min(1), reference: z.string().nullish() })) });
const lojista = z.object({ merchantId: z.string().min(1), merchantName: z.string().nullish() });
const corpoDeErro = z.object({ errCode: z.string().regex(CODIGO_SEGURO) });
const id = encodeURIComponent;

function erroDoMonobank(status: number, corpo: unknown): ErroDoProvedor {
  if (status === 401 || status === 403) return new ErroDoProvedor(status, "chave_invalida", false, true);
  if (status === 429) return new ErroDoProvedor(429, "rate_limit", true);
  if (status >= 500) return new ErroDoProvedor(status, "provedor_fora", true);
  const lido = corpoDeErro.safeParse(corpo);
  return new ErroDoProvedor(status, lido.success ? lido.data.errCode : "recusado", false);
}

/** O GET repete o que é passageiro; o POST, nunca: uma resposta perdida pode ter criado a fatura. */
async function chamar(ctx: ContextoDoRecebimento, caminho: string, corpo?: Record<string, unknown>): Promise<unknown> {
  if (!TOKEN.test(ctx.chave)) throw new ErroDoProvedor(null, "sem_chave", false, true);
  const buscar = ctx.fetch ?? fetch;
  const esperar = ctx.esperar ?? ((ms: number) => new Promise<void>((pronto) => setTimeout(pronto, ms)));
  for (let tentativa = 1; ; tentativa += 1) {
    let erro: ErroDoProvedor;
    try {
      const r = await buscar(`${(ctx.baseUrl ?? BASE).replace(/\/+$/, "")}${caminho}`, {
        method: corpo === undefined ? "GET" : "POST",
        headers: {
          "x-token": ctx.chave,
          "user-agent": `recebimento-na-conversa/${ctx.marca}`,
          accept: "application/json",
          ...(corpo === undefined ? {} : { "content-type": "application/json" }),
        },
        ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }),
        cache: "no-store",
        // O cabeçalho leva o token: ele não segue para outro endereço.
        redirect: "error",
        signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
      });
      // `invoice/remove` responde 200 sem corpo: quem precisa do corpo o confere em `ler`.
      const json: unknown = await r.json().catch(() => null);
      if (r.ok) return json;
      erro = erroDoMonobank(r.status, json);
    } catch {
      // Sem a mensagem da rede, que pode repetir o endereço.
      erro = new ErroDoProvedor(null, "sem_resposta", true);
    }
    if (corpo !== undefined || !erro.transitorio || tentativa >= TENTATIVAS) throw erro;
    logger.warn("pagamentos.monobank.nova_tentativa", { status: erro.status, codigo: erro.codigo, tentativa });
    await esperar(500 * 2 ** (tentativa - 1));
  }
}

function ler<T>(forma: z.ZodType<T>, dados: unknown): T {
  const lido = forma.safeParse(dados);
  if (!lido.success) throw new ErroDoProvedor(200, "resposta_invalida", false);
  return lido.data;
}

const diaNaUcrania = (instante: string | null | undefined): string | null =>
  instante && !Number.isNaN(Date.parse(instante))
    ? new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Kyiv", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(instante))
    : null;

function cobrancaLida(f: Fatura): CobrancaLida {
  // O CRM só cria em hryvnia: valor em outra moeda não se compara com o nosso.
  const situacao = f.ccy === CCY_UAH ? (SITUACAO[f.status] ?? "desconhecida") : "desconhecida";
  if (situacao === "desconhecida") logger.warn("pagamentos.monobank.situacao_desconhecida", { situacao: f.status, ccy: f.ccy });
  const entrou = situacao === "paga" || situacao === "estornada";
  const devolvido = (f.cancelList ?? []).filter((c) => c.status === "success").reduce((soma, c) => soma + (c.amount ?? 0), 0);
  return {
    provedorRef: f.invoiceId,
    referencia: f.reference ?? null,
    situacao,
    cobradoCents: f.amount,
    pagoCents: entrou ? f.amount : 0,
    estornadoCents: situacao === "estornada" ? f.amount : entrou ? devolvido : 0,
    pagamentos: entrou ? [f.invoiceId] : [],
    pagoNoDia: entrou ? diaNaUcrania(f.modifiedDate) : null,
    venceNoDia: null,
  };
}

/** Vira link na conversa do cliente: só https (http só contra o dublê em loopback). */
function linkSeguro(ctx: ContextoDoRecebimento, url: string): string | null {
  const esquema = URL.canParse(url) ? new URL(url).protocol : "invalido";
  if (esquema === "https:" || (esquema === "http:" && ctx.baseUrl !== undefined)) return url;
  logger.warn("pagamentos.monobank.link_recusado", { esquema });
  return null;
}

/** Segundos de vida da fatura: até o fim do dia prometido. `prazoMaximoDias` garante que ele cabe nos 30 dias. */
function validade(venceNoDia: string): number {
  const fimDoDia = Date.parse(`${venceNoDia}T00:00:00Z`) + DIA_MS - Date.now();
  return Math.floor(Math.min(fimDoDia + FOLGA_DO_FUSO_MS, VIDA_MAXIMA_MS) / 1000);
}

/**
 * O 400 da criação: nada foi criado. Todo 400 do banco vem com o mesmo `BAD_REQUEST`, e só o texto
 * livre explica. Valor, moeda e prazo já saíram conferidos: a frase da recusa cita o cupom fiscal como
 * possibilidade, sem afirmar.
 */
async function criar(ctx: ContextoDoRecebimento, corpo: Record<string, unknown>): Promise<unknown> {
  try {
    return await chamar(ctx, "/api/merchant/invoice/create", corpo);
  } catch (e) {
    if (e instanceof ErroDoProvedor && e.status === 400) throw new ErroDoProvedor(400, "talvez_exija_itens", false);
    throw e;
  }
}

async function lerFatura(ctx: ContextoDoRecebimento, provedorRef: string): Promise<CobrancaLida | null> {
  try {
    const lida = ler(fatura, await chamar(ctx, `/api/merchant/invoice/status?invoiceId=${id(provedorRef)}`));
    if (lida.invoiceId !== provedorRef) throw new ErroDoProvedor(200, "resposta_invalida", false);
    return cobrancaLida(lida);
  } catch (e) {
    if (e instanceof ErroDoProvedor && e.status === 404) return null;
    throw e;
  }
}

const faturaDoMonobank: Instrumento = {
  id: "fatura",
  formas: ["link"],
  moedas: ["UAH"],
  dadosDoPagador: [],
  devolveLink: true,
  devolveCopiaECola: false,
  validade: "dia",
  usoUnico: true,
  cancelavel: true,
  // Só o que alguém já tentou pagar aparece no extrato.
  conciliavel: false,
  // A documentação não diz o mínimo: quem recusa valor baixo é o banco.
  minimoCents: 1,
  prazoMaximoDias: 29,

  async faltaDoPagador() {
    return null;
  },

  async criarCobranca(ctx, pedido) {
    if (pedido.moeda !== "UAH") throw new ErroDoProvedor(null, "moeda_nao_aceita", false);
    const nova = ler(
      criada,
      await criar(ctx, {
        amount: pedido.valorCents,
        ccy: CCY_UAH,
        // Sem `basketOrder`: com o cupom fiscal (ПРРО) ligado o banco a exige, e código e imposto do
        // item são da empresa. O CRM ainda não tem onde guardá-los, e não os inventa.
        merchantPaymInfo: { reference: pedido.referencia, destination: pedido.descricao },
        validity: validade(pedido.venceNoDia),
        ...(pedido.avisoUrl ? { webHookUrl: pedido.avisoUrl } : {}),
      }),
    );
    return {
      provedorRef: nova.invoiceId,
      referencia: pedido.referencia,
      situacao: "pendente",
      cobradoCents: pedido.valorCents,
      pagoCents: 0,
      estornadoCents: 0,
      pagamentos: [],
      pagoNoDia: null,
      venceNoDia: pedido.venceNoDia,
      linkUrl: linkSeguro(ctx, nova.pageUrl),
      pixCopiaECola: null,
    };
  },

  /**
   * Pelo extrato, que só lista a fatura que alguém tentou pagar. A que ficou sem
   * resposta e ninguém abriu NÃO aparece: o link dela se perdeu com a resposta, não
   * chegou a pessoa nenhuma, e ela expira sozinha. Por isso não vira cobrança em dobro.
   */
  async buscarPorReferencia(ctx, referencia) {
    const desde = Math.floor((Date.now() - EXTRATO_MS) / 1000);
    const { list } = ler(extrato, await chamar(ctx, `/api/merchant/statement?from=${desde}`));
    // O extrato vem do mais novo para o mais antigo; cada tentativa de pagar é uma linha.
    const refs = [...new Set(list.filter((l) => l.reference === referencia).map((l) => l.invoiceId))].reverse();
    const lidas: CobrancaLida[] = [];
    for (const ref of refs) {
      const lida = await lerFatura(ctx, ref);
      if (lida) lidas.push(lida);
    }
    return lidas;
  },

  lerCobranca: lerFatura,

  /** O banco só devolve o link na criação. */
  async lerMeiosDePagar() {
    return { linkUrl: null, pixCopiaECola: null };
  },

  async cancelarCobranca(ctx, provedorRef) {
    try {
      await chamar(ctx, "/api/merchant/invoice/remove", { invoiceId: provedorRef });
      return { cancelada: true };
    } catch (e) {
      // 400 = já paga, em pagamento ou expirada; 404 = não existe. O resto (rede, chave) sobe.
      if (!(e instanceof ErroDoProvedor) || (e.status !== 400 && e.status !== 404)) throw e;
      const lida = await lerFatura(ctx, provedorRef);
      if (lida === null || lida.situacao === "cancelada") return { cancelada: true };
      return { cancelada: false, lida };
    }
  },
};

export const adaptadorMonobank: AdaptadorDeRecebimento = {
  id: "monobank",
  nome: "monobank",
  // O token não tem prefixo próprio: só dá para reconhecê-lo ao lado do nome do cabeçalho.
  padraoDaChave: /(?<=x-token["']?\s*[:=]\s*["']?)[\x21\x23-\x26\x28-\x7e]{10,}/gi,
  // O token de teste (api.monobank.ua) e o de produção (web.monobank.ua) têm a mesma cara.
  modoDaChave: () => null,
  pedeOModo: true,
  instrumentoPadrao: faturaDoMonobank.id,
  instrumentos: Object.freeze({ [faturaDoMonobank.id]: faturaDoMonobank }),

  async testarConexao(ctx) {
    if (!TOKEN.test(ctx.chave)) return { ok: false, motivo: "chave_invalida" };
    if (!ctx.modo) return { ok: false, motivo: "falta_modo" };
    try {
      const lido = ler(lojista, await chamar(ctx, "/api/merchant/details"));
      return {
        ok: true,
        modo: ctx.modo,
        // O modo entra na identidade: se os dois tokens abrirem o mesmo lojista, trocar o de teste pelo
        // de produção cria outra conta, e a cobrança de teste antiga não passa a valer dinheiro.
        conta: { id: ctx.modo === "teste" ? `teste:${lido.merchantId}` : lido.merchantId, nome: lido.merchantName?.trim() || null },
        // O banco não informa a situação nem o limite da conta, e na Ucrânia não há Pix.
        prontidao: { conta_aprovada: "nao_se_aplica", chave_pix: "nao_se_aplica", limite_diario: "nao_se_aplica" },
      };
    } catch (e) {
      if (!(e instanceof ErroDoProvedor)) throw e;
      return { ok: false, motivo: e.credencialInvalida ? "chave_invalida" : "provedor_fora" };
    }
  },

  /** Nada a cadastrar na conta. */
  async prepararAviso() {
    return { avisoId: AVISO_EM_CADA_COBRANCA };
  },
  async lerAviso() {
    return { ligado: true, filaInterrompida: false };
  },
  async removerAviso() {},

  verificarAviso(corpoCru, _headers, segredo, parametros) {
    if (!verificarOrigem(new Headers(), parametros.get(PARAMETRO_DO_TOKEN_NA_URL), hashDoToken(segredo)).ok) return null;
    let json: unknown = null;
    try {
      json = JSON.parse(corpoCru);
    } catch {
      // Segredo certo e corpo ilegível: vira pista vazia.
    }
    const lido = pistaDoBanco.safeParse(json);
    // O aviso não traz id: `eventoId` vazio faz o serviço reler sempre. O id da fatura se repete
    // de um aviso para o outro, e usá-lo descartaria o de "pago" como repetição do anterior.
    return { eventoId: "", tipo: lido.data?.status ?? "DESCONHECIDO", provedorRef: lido.data?.invoiceId ?? null, referencia: lido.data?.reference ?? null };
  },
};
