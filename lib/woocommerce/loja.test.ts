import { describe, expect, it } from "vitest";

import { consultarLoja, type BuscaNaLoja } from "@/lib/woocommerce/cliente";
import {
  chaveDaLoja,
  configuracaoDaLoja,
  enderecoDaLoja,
  pareceNaEntrega,
  semMapa,
} from "@/lib/woocommerce/loja";

describe("endereço da loja", () => {
  it.each([
    ["loja.ua", "https://loja.ua"],
    ["https://www.Loja.ua/", "https://www.loja.ua"],
    ["https://loja.ua/shop/?x=1#y", "https://loja.ua/shop"],
  ])("%s → %s", (bruto, esperado) => expect(enderecoDaLoja(bruto)).toBe(esperado));

  it("recusa o que não é endereço ou leva credencial", () => {
    for (const ruim of ["", "ftp://loja.ua", "https://a:b@loja.ua", "não é"]) {
      expect(enderecoDaLoja(ruim)).toBeNull();
    }
  });

  it("www e protocolo não mudam a loja; a pasta muda", () => {
    expect(chaveDaLoja("https://www.loja.ua")).toBe(chaveDaLoja("http://loja.ua"));
    expect(chaveDaLoja("https://loja.ua/shop")).not.toBe(chaveDaLoja("https://loja.ua"));
  });
});

describe("configuração gravada", () => {
  it("descarta o que não reconhece em vez de lançar", () => {
    const c = configuracaoDaLoja({
      store_url: "https://loja.ua",
      mapa_de_status: { ok: "shipped", ruim: "qualquer" },
      pagamento_na_entrega: ["np", 3],
      statuses: [{ slug: "ok", nome: "OK" }, { slug: "novo", nome: "Novo" }, null],
    });
    expect(c.mapaDeStatus).toEqual({ ok: "shipped" });
    expect(c.pagamentoNaEntrega).toEqual(["np"]);
    expect(semMapa(c).map((s) => s.slug)).toEqual(["novo"]);
    expect(configuracaoDaLoja(null).storeUrl).toBeNull();
  });

  it("sugere a forma de pagamento na entrega pelo nome", () => {
    expect(pareceNaEntrega({ id: "cod", titulo: "" })).toBe(true);
    expect(pareceNaEntrega({ id: "np_x", titulo: "Накладений платіж" })).toBe(true);
    expect(pareceNaEntrega({ id: "x", titulo: "Післяплата Новою поштою" })).toBe(true);
    expect(pareceNaEntrega({ id: "liqpay", titulo: "Картка онлайн" })).toBe(false);
  });
});

describe("consultarLoja", () => {
  const credencial = { storeUrl: "https://loja.ua", chave: "ck_1", segredo: "cs_1" };
  const entrega = "https://crm.ua/api/v1/webhooks/woocommerce/tok";
  const respostas: Record<string, unknown> = {
    "reports/orders/totals": [
      { slug: "processing", name: "В обробці", total: 1 },
      { slug: "vidpravleno", name: "Відправлено", total: 0 },
    ],
    payment_gateways: [
      {
        id: "cod",
        title: "Накладений платіж",
        method_title: "COD",
        enabled: true,
        settings: { k: "x" },
      },
      { id: "liqpay", title: "", method_title: "LiqPay", enabled: false },
    ],
    webhooks: [
      { topic: "order.created", status: "active", delivery_url: entrega },
      { topic: "order.updated", status: "disabled", delivery_url: entrega },
      { topic: "order.updated", status: "active", delivery_url: "https://outro/" },
    ],
  };
  const chamadas: Array<{ url: string; init: RequestInit }> = [];
  const busca: BuscaNaLoja = async (url, init) => {
    chamadas.push({ url, init });
    const rota = Object.keys(respostas).find((r) => url.includes(`/wp-json/wc/v3/${r}`));
    return Response.json(respostas[rota!]);
  };

  it("traz status, formas de pagamento e a situação dos dois webhooks", async () => {
    const r = await consultarLoja(credencial, entrega, busca);
    expect(r).toMatchObject({
      ok: true,
      statuses: [
        { slug: "processing", nome: "В обробці" },
        { slug: "vidpravleno", nome: "Відправлено" },
      ],
      gateways: [
        { id: "cod", titulo: "Накладений платіж", ativo: true },
        { id: "liqpay", titulo: "LiqPay", ativo: false },
      ],
      webhooks: { "order.created": "active", "order.updated": "disabled" },
    });
  });

  it("só lê, e a chave nunca vai na URL", () => {
    for (const { url, init } of chamadas) {
      expect(init.method ?? "GET").toBe("GET");
      expect(url).not.toMatch(/ck_1|cs_1|consumer/);
      expect(new Headers(init.headers).get("authorization")).toBe(`Basic ${btoa("ck_1:cs_1")}`);
    }
  });

  it.each([
    [401, "{}", "chave_recusada"],
    [403, "{}", "chave_recusada"],
    [404, "{}", "api_nao_encontrada"],
    [301, "", "endereco_redireciona"],
    [500, "", "loja_com_erro"],
    [200, "<html>", "resposta_invalida"],
    [200, '{"a":1}', "resposta_invalida"],
  ])("HTTP %s %s → %s", async (status, corpo, erro) => {
    const r = await consultarLoja(credencial, entrega, async () => new Response(corpo, { status }));
    expect(r).toEqual({ ok: false, erro });
  });

  it("falha de rede e endereço interno são erros distintos", async () => {
    const cai = async () => {
      throw new Error("ECONNREFUSED");
    };
    expect(await consultarLoja(credencial, entrega, cai)).toEqual({
      ok: false,
      erro: "loja_inalcancavel",
    });
    // Sem busca injetada, a guarda de saída recusa antes de qualquer conexão.
    expect(await consultarLoja({ ...credencial, storeUrl: "https://127.0.0.1" }, entrega)).toEqual({
      ok: false,
      erro: "endereco_recusado",
    });
  });

  it("corta resposta acima do teto", async () => {
    const enorme = async () => new Response(`["${"x".repeat(3_000_000)}"]`);
    expect(await consultarLoja(credencial, entrega, enorme)).toEqual({
      ok: false,
      erro: "resposta_invalida",
    });
  });
});
