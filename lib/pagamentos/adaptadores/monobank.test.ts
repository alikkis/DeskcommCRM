import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ErroDoProvedor } from "@/lib/erro-do-provedor";

import { aceitaMoeda, adaptadorDeRecebimento, instrumentoPadrao } from "./index";
import { adaptadorMonobank } from "./monobank";
import { nadaFoiCriado, type ContextoDoRecebimento, type PedidoDeCobranca } from "./porta";

/** Contra um monobank de mentira, nas formas da documentação oficial lida em 31/12/2026. Nada aqui foi medido no banco. */

const TOKEN = ["uTokenDeMentira", "0000000000000000"].join("");
const AVISO = "https://crm.exemplo/api/v1/webhooks/pagamento/monobank?l=abc&t=segredo-da-conta";

type Resposta = { status?: number; corpo?: unknown } | "rede_caiu";
type Chamada = { rota: string; url: URL; init: RequestInit; corpo: Record<string, unknown> | undefined };

function mono(rotas: Record<string, Resposta>, extra: Partial<ContextoDoRecebimento> = {}) {
  const chamadas: Chamada[] = [];
  const falso: typeof fetch = async (entrada, init) => {
    const url = new URL(String(entrada));
    const rota = `${init?.method ?? "GET"} ${url.pathname.replace("/api/merchant", "")}`;
    chamadas.push({ rota, url, init: init!, corpo: typeof init?.body === "string" ? JSON.parse(init.body) : undefined });
    const r = rotas[rota];
    if (r === "rede_caiu") throw new TypeError(`fetch failed ${url} ${TOKEN}`);
    if (r === undefined) return Response.json({ errCode: "NOT_FOUND", errText: "x" }, { status: 404 });
    return r.corpo === undefined ? new Response(null, { status: r.status ?? 200 }) : Response.json(r.corpo, { status: r.status ?? 200 });
  };
  const ctx: ContextoDoRecebimento = { chave: TOKEN, marca: "a1b2", modo: "producao", fetch: falso, esperar: async () => {}, ...extra };
  return { ctx, chamadas, rotas: () => chamadas.map((c) => c.rota) };
}

const fatura = (extra: Record<string, unknown> = {}) => ({
  invoiceId: "inv_1", status: "created", amount: 15010, ccy: 980, reference: "REF1", modifiedDate: "2026-12-31T22:30:00Z", ...extra,
});
const comStatus = (extra: Record<string, unknown>) => mono({ "GET /invoice/status": { corpo: fatura(extra) } }).ctx;
const pedido: PedidoDeCobranca = {
  pagador: { contatoRef: "c1", nome: "Марія", documento: "1234567890" },
  valorCents: 15010, moeda: "UAH", avisoUrl: AVISO, venceNoDia: "2027-01-05", descricao: "Консультація", referencia: "REF1",
};
const CRIADA = { "POST /invoice/create": { corpo: { invoiceId: "inv_1", pageUrl: "https://pay.mbnk.biz/inv_1" } } };
const instrumento = adaptadorMonobank.instrumentos.fatura!;
const erroDe = (p: Promise<unknown>) => p.then(() => null, (e: unknown) => e as ErroDoProvedor);

beforeEach(() => void vi.useFakeTimers({ now: new Date("2026-12-31T12:00:00Z"), toFake: ["Date"] }));
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it("está no registro e cobra só em hryvnia; o Asaas, só em reais", () => {
  expect(adaptadorDeRecebimento("monobank")).toBe(adaptadorMonobank);
  const aceita = (provedor: string) => ["UAH", "BRL"].filter((m) => aceitaMoeda(instrumentoPadrao(adaptadorDeRecebimento(provedor)!)!.instrumento, m));
  expect([aceita("monobank"), aceita("asaas")]).toEqual([["UAH"], ["BRL"]]);
});

describe("criar", () => {
  it("manda valor, referência, prazo e o endereço do aviso; o documento não vai", async () => {
    const { ctx, chamadas } = mono(CRIADA);
    const r = await instrumento.criarCobranca(ctx, pedido);
    expect(r).toMatchObject({ provedorRef: "inv_1", referencia: "REF1", situacao: "pendente", linkUrl: "https://pay.mbnk.biz/inv_1", pixCopiaECola: null });
    expect(chamadas).toHaveLength(1);
    expect(chamadas[0]!.url.origin).toBe("https://api.monobank.ua");
    expect(chamadas[0]!.corpo).toEqual({
      amount: 15010, ccy: 980, webHookUrl: AVISO,
      merchantPaymInfo: { reference: "REF1", destination: "Консультація" },
      // Até o fim do dia 5, com 12 horas de folga para o fuso.
      validity: (Date.parse("2027-01-06T12:00:00Z") - Date.now()) / 1000,
    });
    expect(chamadas[0]!.init.redirect).toBe("error");
    expect(JSON.stringify(chamadas[0]!.corpo)).not.toContain("1234567890");
  });

  it("sem endereço público, cria sem aviso", async () => {
    const { ctx, chamadas } = mono(CRIADA);
    await instrumento.criarCobranca(ctx, { ...pedido, avisoUrl: null });
    expect(chamadas[0]!.corpo).not.toHaveProperty("webHookUrl");
  });

  it("o prazo máximo, de 29 dias, cabe nos 30 do banco até o fim do último dia", async () => {
    const { ctx, chamadas } = mono(CRIADA);
    // Já é dia 1º em Kyiv e ainda dia 31 em UTC: o caso mais apertado.
    vi.setSystemTime(new Date("2026-12-31T22:00:00Z"));
    expect(instrumento.prazoMaximoDias).toBe(29);
    await instrumento.criarCobranca(ctx, { ...pedido, venceNoDia: "2027-01-30" });
    const { validity } = chamadas[0]!.corpo as { validity: number };
    expect(validity).toBe(30 * 86_400);
    expect(Date.now() + validity * 1000).toBe(Date.parse("2027-01-31T00:00:00+02:00"));
  });

  it("outra moeda nem sai", async () => {
    const { ctx, chamadas } = mono(CRIADA);
    expect(nadaFoiCriado(await erroDe(instrumento.criarCobranca(ctx, { ...pedido, moeda: "BRL" })))).toBe(true);
    expect(chamadas).toHaveLength(0);
  });

  it("400: nada foi criado, e a recusa lembra do cupom fiscal", async () => {
    const e = await erroDe(instrumento.criarCobranca(mono({ "POST /invoice/create": { status: 400, corpo: { errCode: "BAD_REQUEST", errText: "x" } } }).ctx, pedido));
    expect(e).toMatchObject({ status: 400, codigo: "talvez_exija_itens" });
    expect(nadaFoiCriado(e)).toBe(true);
  });

  it.each([["rede", "rede_caiu"], ["500", { status: 500, corpo: {} }], ["429", { status: 429, corpo: {} }], ["200 ilegível", { corpo: {} }]] as [string, Resposta][])(
    "%s: nunca repete o POST",
    async (_nome, resposta) => {
      const { ctx, rotas } = mono({ "POST /invoice/create": resposta });
      const e = await erroDe(instrumento.criarCobranca(ctx, pedido));
      expect(rotas()).toEqual(["POST /invoice/create"]);
      expect(nadaFoiCriado(e)).toBe(_nome === "429");
    },
  );

  it("o erro leva só status e código: nem token, nem endereço, nem a mensagem do banco", async () => {
    const daRede = await erroDe(instrumento.criarCobranca(mono({ "POST /invoice/create": "rede_caiu" }).ctx, pedido));
    const doBanco = await erroDe(instrumento.criarCobranca(mono({ "POST /invoice/create": { status: 400, corpo: { errCode: "BAD_REQUEST", errText: "segredo" } } }).ctx, pedido));
    for (const e of [daRede!, doBanco!]) expect(`${e.message} ${JSON.stringify(e)} ${String(e.cause)}`).not.toMatch(/uToken|https?:|segredo/);
    expect(doBanco).toMatchObject({ status: 400 });
  });

  it("link que não é https não chega ao cliente, e a fatura não se perde", async () => {
    const { ctx } = mono({ "POST /invoice/create": { corpo: { invoiceId: "inv_1", pageUrl: "javascript:alert(1)" } } });
    expect(await instrumento.criarCobranca(ctx, pedido)).toMatchObject({ provedorRef: "inv_1", linkUrl: null });
  });
});

describe("ler", () => {
  it.each([
    ["created", "pendente", 0], ["processing", "pendente", 0], ["success", "paga", 15010], ["reversed", "estornada", 15010],
    ["expired", "cancelada", 0], ["failure", "desconhecida", 0], ["hold", "desconhecida", 0], ["novidade", "desconhecida", 0],
  ])("%s vira %s", async (status, situacao, pagoCents) => {
    expect(await instrumento.lerCobranca(comStatus({ status }), "inv_1")).toMatchObject({ situacao, pagoCents, cobradoCents: 15010 });
  });

  it("pago: a data é a da Ucrânia, não a UTC", async () => {
    expect(await instrumento.lerCobranca(comStatus({ status: "success" }), "inv_1")).toMatchObject({ pagoNoDia: "2027-01-01", pagamentos: ["inv_1"], estornadoCents: 0 });
  });

  it("devolução em parte: soma só o que terminou", async () => {
    const cancelList = [{ status: "success", amount: 5000 }, { status: "processing", amount: 100 }, { status: "failure", amount: 7 }];
    expect(await instrumento.lerCobranca(comStatus({ status: "success", finalAmount: 10010, cancelList }), "inv_1")).toMatchObject({ situacao: "paga", pagoCents: 15010, estornadoCents: 5000 });
  });

  it("outra moeda nunca é paga; outra fatura é erro; desconhecida é nulo", async () => {
    expect(await instrumento.lerCobranca(comStatus({ status: "success", ccy: 840 }), "inv_1")).toMatchObject({ situacao: "desconhecida", pagoCents: 0 });
    expect(await erroDe(instrumento.lerCobranca(comStatus({ invoiceId: "inv_2" }), "inv_1"))).toMatchObject({ codigo: "resposta_invalida" });
    expect(await instrumento.lerCobranca(mono({}).ctx, "inv_1")).toBeNull();
  });

  it("a leitura repete o que é passageiro", async () => {
    const { ctx, chamadas } = mono({ "GET /invoice/status": { status: 503, corpo: {} } });
    expect(await erroDe(instrumento.lerCobranca(ctx, "inv_1"))).toMatchObject({ status: 503, transitorio: true });
    expect(chamadas).toHaveLength(3);
  });
});

it("pela referência: acha no extrato, relê cada fatura uma vez, da mais antiga para a mais nova", async () => {
  const list = [
    { invoiceId: "inv_1", reference: "REF1", status: "success" }, { invoiceId: "inv_1", reference: "REF1", status: "failure" },
    { invoiceId: "inv_9", reference: "OUTRA", status: "success" }, { invoiceId: "inv_8", status: "success" },
  ];
  const { ctx, chamadas } = mono({ "GET /statement": { corpo: { list } }, "GET /invoice/status": { corpo: fatura({ status: "success" }) } });
  expect(await instrumento.buscarPorReferencia(ctx, "REF1")).toMatchObject([{ provedorRef: "inv_1", situacao: "paga" }]);
  expect(chamadas.map((c) => c.rota)).toEqual(["GET /statement", "GET /invoice/status"]);
  expect(chamadas[0]!.url.searchParams.get("from")).toBe(String(Date.parse("2026-12-24T12:00:00Z") / 1000));
});

describe("cancelar", () => {
  it("200 sem corpo é cancelada", async () => {
    const { ctx, chamadas } = mono({ "POST /invoice/remove": {} });
    expect(await instrumento.cancelarCobranca(ctx, "inv_1")).toEqual({ cancelada: true });
    expect(chamadas[0]!.corpo).toEqual({ invoiceId: "inv_1" });
  });

  it("recusada: relê. Paga devolve a leitura; expirada ou sumida já não se paga", async () => {
    const recusa = { "POST /invoice/remove": { status: 400, corpo: { errCode: "BAD_REQUEST" } } };
    const com = (status: string) => mono({ ...recusa, "GET /invoice/status": { corpo: fatura({ status }) } }).ctx;
    expect(await instrumento.cancelarCobranca(com("success"), "inv_1")).toMatchObject({ cancelada: false, lida: { situacao: "paga" } });
    expect(await instrumento.cancelarCobranca(com("expired"), "inv_1")).toEqual({ cancelada: true });
    expect(await instrumento.cancelarCobranca(mono(recusa).ctx, "inv_1")).toEqual({ cancelada: true });
  });

  it("banco fora do ar sobe, sem dizer que cancelou", async () => {
    expect(await erroDe(instrumento.cancelarCobranca(mono({ "POST /invoice/remove": "rede_caiu" }).ctx, "inv_1"))).toMatchObject({ transitorio: true });
  });
});

describe("conexão", () => {
  it("devolve a conta que o token abre, sem inventar prontidão", async () => {
    const { ctx } = mono({ "GET /details": { corpo: { merchantId: "m1", merchantName: "ТОВ Ворона", edrpou: "4242424242" } } });
    expect(await adaptadorMonobank.testarConexao(ctx)).toEqual({
      ok: true, modo: "producao", conta: { id: "m1", nome: "ТОВ Ворона" },
      prontidao: { conta_aprovada: "nao_se_aplica", chave_pix: "nao_se_aplica", limite_diario: "nao_se_aplica" },
    });
  });

  it("teste ou produção é escolha da pessoa, e entra na identidade da conta", async () => {
    const rotas = { "GET /details": { corpo: { merchantId: "m1", merchantName: "ТОВ Ворона" } } };
    const semModo = mono(rotas, { modo: undefined });
    expect(await adaptadorMonobank.testarConexao(semModo.ctx)).toEqual({ ok: false, motivo: "falta_modo" });
    expect(semModo.chamadas).toHaveLength(0);
    expect(adaptadorMonobank.modoDaChave(TOKEN)).toBeNull();
    expect(await adaptadorMonobank.testarConexao(mono(rotas, { modo: "teste" }).ctx)).toMatchObject({ modo: "teste", conta: { id: "teste:m1" } });
  });

  it("403 é token recusado; fora do ar é fora do ar; token com quebra de linha nem sai", async () => {
    expect(await adaptadorMonobank.testarConexao(mono({ "GET /details": { status: 403, corpo: {} } }).ctx)).toEqual({ ok: false, motivo: "chave_invalida" });
    expect(await adaptadorMonobank.testarConexao(mono({ "GET /details": "rede_caiu" }).ctx)).toEqual({ ok: false, motivo: "provedor_fora" });
    const { ctx, chamadas } = mono({}, { chave: `${TOKEN}\r\nx-outro: 1` });
    expect(await adaptadorMonobank.testarConexao(ctx)).toEqual({ ok: false, motivo: "chave_invalida" });
    expect(chamadas).toHaveLength(0);
  });
});

describe("aviso", () => {
  const corpo = JSON.stringify(fatura({ status: "success", destination: "Консультація" }));
  const verificar = (c: string, query: string) => adaptadorMonobank.verificarAviso(c, new Headers(), "segredo-da-conta", new URL(`https://crm.exemplo/x?${query}`).searchParams);

  it("nada a cadastrar no banco: o endereço vai em cada cobrança", async () => {
    const { ctx, chamadas } = mono({});
    const r = await adaptadorMonobank.prepararAviso(ctx, { url: AVISO, segredo: "gerado", email: "a@b.c" });
    expect(r).toEqual({ avisoId: "em_cada_cobranca" });
    expect(await adaptadorMonobank.lerAviso(ctx, "em_cada_cobranca")).toMatchObject({ ligado: true });
    expect(chamadas).toHaveLength(0);
  });

  it("com o segredo na URL: só a pista, sem id de evento, para sempre reler", () => {
    expect(verificar(corpo, new URL(AVISO).search.slice(1))).toEqual({ eventoId: "", tipo: "success", provedorRef: "inv_1", referencia: "REF1" });
  });

  it("sem segredo ou com outro: não autêntico", () => {
    for (const q of ["l=abc", "l=abc&t=", "l=abc&t=outro"]) expect(verificar(corpo, q)).toBeNull();
  });

  it("autêntico e ilegível: pista vazia, sem recusar", () => {
    expect(verificar("não é json", "t=segredo-da-conta")).toMatchObject({ eventoId: "", provedorRef: null });
  });
});
