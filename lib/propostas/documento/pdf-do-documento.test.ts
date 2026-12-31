// @vitest-environment node
//
// O ambiente é `node` (e não o jsdom da suíte) porque os casos do cabeçalho
// precisam LER o texto de dentro do PDF: em jsdom o `pdfjs-dist` que o
// `extractPdfText` usa abre o arquivo e devolve "no text" com
// `Bad FCHECK in flate stream` — o mesmo motor que extrai o PDF do RAG na
// produção. Nenhum caso deste arquivo toca DOM: o react-pdf renderiza igual
// nos dois ambientes.
import { describe, expect, it } from "vitest";

import { extractPdfText } from "@/lib/ai/rag/extractors/pdf";

import { blocosDoDocumento, renderDocumentoPdf, type DocumentoPdfInput } from "./pdf-do-documento";

const secao = (id: string) => ({ id, title: id, body: `corpo ${id}`, faltantes: [] });

const BASE: DocumentoPdfInput = {
  titulo: "Proposta de Teste",
  numero: 12,
  ano: 2026,
  versao: 1,
  destinatario: { nome: "Maria" },
  secoes: [secao("summary"), secao("investment"), secao("terms")],
  itens: [{ descricao: "Site", quantidade: 1, precoUnitarioCents: 350000, descontoCents: 0, imagemUrl: null }],
  totalCents: 350000,
  moeda: "BRL",
  validUntil: "2026-10-16",
  condicoes: "50% no aceite",
  marca: { app_name: "Acme", accent_hex: null, logoUrl: null },
};

describe("blocosDoDocumento", () => {
  it("os itens entram logo depois da seção de investimento (§6.2 da spec de 21/09)", () => {
    expect(blocosDoDocumento(BASE.secoes).map((b) => (b.tipo === "itens" ? "itens" : b.secao.id))).toEqual([
      "summary",
      "investment",
      "itens",
      "terms",
    ]);
  });

  it("modelo sem seção de investimento: itens no fim", () => {
    expect(blocosDoDocumento([secao("a"), secao("b")]).map((b) => (b.tipo === "itens" ? "itens" : b.secao.id))).toEqual([
      "a",
      "b",
      "itens",
    ]);
  });

  it("zero seções: só os itens", () => {
    expect(blocosDoDocumento([])).toEqual([{ tipo: "itens" }]);
  });
});

describe("renderDocumentoPdf", () => {
  it("não imprime itens ou total quando o modelo oculta a tabela", async () => {
    const texto = await extractPdfText(await renderDocumentoPdf({ ...BASE, mostrarItens: false }));
    expect(texto).not.toContain("Site (x1)");
    expect(texto).not.toContain("Total:");
  });
  it("item sem preço imprime [a definir], e o total também — nunca R$ 0,00", async () => {
    const texto = await extractPdfText(
      await renderDocumentoPdf({
        ...BASE,
        itens: [
          ...BASE.itens,
          { descricao: "Item sem preço D", quantidade: 1, precoUnitarioCents: null, descontoCents: 0, imagemUrl: null },
        ],
      }),
    );
    expect(texto).toContain("Item sem preço D (x1)");
    expect(texto).toContain("[a definir]");
    expect(texto).toMatch(/Total:\s*\[a definir\]/);
    expect(texto).not.toContain("R$ 0,00");
  });
  it("caps an excessive discount at the item subtotal without reducing other items", async () => {
    const text = await extractPdfText(
      await renderDocumentoPdf({
        ...BASE,
        itens: [
          { descricao: "Setup", quantidade: 1, precoUnitarioCents: 1000, descontoCents: 1500 },
          { descricao: "Support", quantidade: 2, precoUnitarioCents: 2000, descontoCents: 500 },
        ],
        totalCents: 3500,
      }),
    );
    expect(text).toMatch(/Setup \(x1\)\s*R\$\s*0,00/);
    expect(text).toMatch(/Support \(x2\)\s*R\$\s*35,00/);
    expect(text).toMatch(/Total:\s*R\$\s*35,00/);
  });

  it("com todos os preços definidos o total sai em reais", async () => {
    const texto = await extractPdfText(await renderDocumentoPdf(BASE));
    expect(texto).not.toContain("[a definir]");
    expect(texto).toMatch(/Total:\s*R\$\s*3\.500,00/);
  });
  it("gera um PDF (buffer não vazio) com cabeçalho, seções e itens", async () => {
    const buf = await renderDocumentoPdf(BASE);
    expect(buf.byteLength).toBeGreaterThan(0);
  });

  it("gera mesmo com ZERO seções e sem número (rascunho), sem lançar", async () => {
    const buf = await renderDocumentoPdf({ ...BASE, secoes: [], numero: null, ano: null, condicoes: null, validUntil: null });
    expect(buf.byteLength).toBeGreaterThan(0);
  });

  // C2 da spec de 27/09 — a prévia ("Ver como o cliente recebe") não aloca
  // número, e o lugar que ele ocuparia no cabeçalho DIZ que não existe: um
  // lugar em branco ali se lê como "o PDF saiu incompleto".
  it("previa: onde entraria 'Proposta 0000/AAAA' aparece 'Prévia — sem número'", async () => {
    const buf = await renderDocumentoPdf({ ...BASE, numero: null, ano: null, previa: true });
    const texto = await extractPdfText(buf);
    expect(texto).toContain("Prévia — sem número");
    expect(texto).not.toContain("Proposta 0012/2026");
  });

  it("sem prévia e sem número, o cabeçalho não inventa número nem aviso", async () => {
    const buf = await renderDocumentoPdf({ ...BASE, numero: null, ano: null });
    const texto = await extractPdfText(buf);
    expect(texto).not.toContain("Prévia — sem número");
    expect(texto).not.toContain("Proposta 0000");
  });

  it("sem itens, o total zerado não aparece; com itens, aparece", async () => {
    const semItens = await extractPdfText(await renderDocumentoPdf({ ...BASE, itens: [], totalCents: 0 }));
    expect(semItens).not.toContain("Total:");
    expect(semItens).not.toContain("0,00");
    expect(await extractPdfText(await renderDocumentoPdf(BASE))).toContain("Total:");
  });

  it("o markdown da seção e das condições sai interpretado, sem os símbolos", async () => {
    const texto = await extractPdfText(
      await renderDocumentoPdf({
        ...BASE,
        secoes: [{ ...secao("a"), body: "**Condições**\n- primeira\n\nAssinatura: ____/____/______" }],
        condicoes: "Pague *hoje*",
      }),
    );
    expect(texto).toContain("Condições");
    expect(texto).toContain("primeira");
    expect(texto).toContain("____/____/______");
    expect(texto).not.toContain("*");
  });

  // O texto extraído não diz a fonte; o PDF, sim. Negrito+itálico é a única
  // combinação que nenhum estilo fixo do documento usa.
  it("negrito e itálico chegam à fonte do PDF", async () => {
    const fontes = async (condicoes: string) =>
      Buffer.from(await renderDocumentoPdf({ ...BASE, condicoes })).toString("latin1");
    expect(await fontes("Pague ***hoje***")).toContain("DocumentoSans-BoldItalic");
    expect(await fontes("Pague hoje")).not.toContain("DocumentoSans-BoldItalic");
  });

  it("em português, moeda e rótulos continuam os de sempre", async () => {
    const texto = await extractPdfText(await renderDocumentoPdf(BASE));
    expect(texto).toContain("Proposta 0012/2026");
    expect(texto).toContain("Para: Maria");
    expect(texto).toContain("Válida até 16/10/2026");
    expect(texto).toContain("Acme — página 1 de 1");
    expect(texto).not.toMatch(/Sem IVA|ПДВ|грн/);
  });

  it("os rótulos seguem o idioma do documento", async () => {
    const texto = await extractPdfText(await renderDocumentoPdf({ ...BASE, idioma: "en" }));
    expect(texto).toContain("Valid until");
    expect(texto).not.toMatch(/Válida até|página/);
  });
});

describe("documento em hryvnia", () => {
  const UCRANIANO: DocumentoPdfInput = {
    ...BASE,
    idioma: "uk",
    titulo: "Сайт для кав'ярні «Їжачок»",
    destinatario: { nome: "ТОВ «Ґанок»" },
    secoes: [{ id: "investment", title: "Вартість", body: "Оплата **після здачі**", faltantes: [] }],
    itens: [
      { descricao: "Дизайн і верстка", quantidade: 1, precoUnitarioCents: 6_000_000, descontoCents: 0 },
      { descricao: "Підтримка", quantidade: 1, precoUnitarioCents: 145_000, descontoCents: 0 },
    ],
    totalCents: 6_145_000,
    moeda: "UAH",
    condicoes: null,
  };
  const ler = async (d: DocumentoPdfInput) =>
    (await extractPdfText(await renderDocumentoPdf(d))).replace(/[\u00a0\u202f]/g, " ");

  it("o cirílico volta legível de dentro do PDF, em regular e em negrito", async () => {
    const texto = await ler(UCRANIANO);
    expect(texto).toContain("Сайт для кав'ярні «Їжачок»");
    expect(texto).toContain("ТОВ «Ґанок»");
    expect(texto).toContain("після здачі");
  });

  it("nenhum rótulo sobra em português", async () => {
    const texto = await ler(UCRANIANO);
    expect(texto).toContain("Пропозиція № 0012/2026");
    expect(texto).toContain("Дійсна до 16.10.2026");
    expect(texto).toContain("сторінка 1 з 1");
    expect(texto).not.toMatch(/Proposta|Para:|Total|Válida|página/);
  });

  it("valores sem moeda, 'Без ПДВ' sob o total, contagem e valor por extenso, nesta ordem", async () => {
    const texto = await ler(UCRANIANO);
    const ordem = [
      "60 000,00",
      "1 450,00",
      "Разом: 61 450,00",
      "Без ПДВ",
      "Всього найменувань 2, на суму 61 450,00 грн.",
      "Шістдесят одна тисяча чотириста п'ятдесят гривень 00 копійок",
    ].map((trecho) => texto.indexOf(trecho));
    expect(ordem.every((i) => i >= 0)).toBe(true);
    expect([...ordem].sort((a, b) => a - b)).toEqual(ordem);
    expect(texto).not.toMatch(/₴|UAH/);
  });

  it("com preço a definir não inventa valor por extenso", async () => {
    const texto = await ler({
      ...UCRANIANO,
      itens: [{ descricao: "Дизайн", quantidade: 1, precoUnitarioCents: null, descontoCents: 0 }],
      totalCents: 0,
    });
    expect(texto).toMatch(/Разом:\s*\[буде визначено\]/);
    expect(texto).not.toMatch(/гривень|Всього найменувань/);
  });

  it("modelo que oculta a tabela de itens oculta também o fecho", async () => {
    expect(await ler({ ...UCRANIANO, mostrarItens: false })).not.toMatch(/ПДВ|гривень|Всього/);
  });
});
