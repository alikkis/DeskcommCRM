import { describe, expect, it } from "vitest";

import { extrairVariaveis } from "../documento/variaveis";
import { MODELOS_BASE } from "./catalogo-base";
import { CATALOGO_EM_UCRANIANO } from "./catalogo-em-ucraniano";
import { modeloDaPlataforma, rotuloDoModelo } from "./no-idioma";
import { ROTULO_DO_MODELO } from "./rotulos";

const SLUGS = Object.keys(MODELOS_BASE);

describe("os modelos da plataforma em ucraniano", () => {
  it.each(SLUGS)("%s: todo título e todo texto têm tradução, com as mesmas variáveis", (slug) => {
    const pt = MODELOS_BASE[slug]!;
    const uk = modeloDaPlataforma(slug, "uk")!;
    expect(uk.sections.map((s) => s.id)).toEqual(pt.sections.map((s) => s.id));
    pt.sections.forEach((secao, i) => {
      for (const [original, traduzido] of [
        [secao.title, uk.sections[i]!.title],
        [secao.body, uk.sections[i]!.body],
      ] as const) {
        expect(Object.hasOwn(CATALOGO_EM_UCRANIANO, original), original).toBe(true);
        expect(extrairVariaveis(traduzido).sort()).toEqual(extrairVariaveis(original).sort());
        // Fora das variáveis e das siglas, nada de letra latina: sobra em português aparece aqui.
        const semVariaveis = traduzido.replace(/\{\{[^}]*\}\}/g, "").replace(/\b(SEO|WhatsApp|CRM|API)\b/g, "");
        expect(semVariaveis).not.toMatch(/[A-Za-zÀ-ÿ]/);
      }
    });
  });

  it("nenhuma tradução ficou sem dono no catálogo", () => {
    const usados = new Set([
      ...Object.values(ROTULO_DO_MODELO),
      ...SLUGS.flatMap((slug) => MODELOS_BASE[slug]!.sections.flatMap((s) => [s.title, s.body])),
      // A seção com que nasce um modelo novo da empresa.
      "Esta proposta apresenta {{project.name}} para {{client.company_or_name}}.",
    ]);
    expect(Object.keys(CATALOGO_EM_UCRANIANO).filter((k) => !usados.has(k))).toEqual([]);
  });

  it("a seção de pagamento se chama Умови оплати", () => {
    for (const slug of SLUGS) {
      expect(modeloDaPlataforma(slug, "uk")!.sections.find((s) => s.id === "investment")!.title).toBe("Умови оплати");
    }
  });

  it("os nomes dos modelos também", () => {
    expect(rotuloDoModelo("ecommerce", "uk")).toBe("Інтернет-магазин");
    for (const slug of SLUGS) expect(rotuloDoModelo(slug, "uk")).toMatch(/[а-яіїєґ]/i);
  });

  it("os outros idiomas seguem com o catálogo em português, sem mistura", () => {
    for (const idioma of ["pt-BR", "es", "en"] as const) {
      expect(modeloDaPlataforma("ecommerce", idioma)).toEqual(MODELOS_BASE.ecommerce);
      expect(rotuloDoModelo("catalogo_imobiliario", idioma)).toBe("Catálogo imobiliário");
    }
  });

  it("slug desconhecido ou herdado de Object.prototype devolve null", () => {
    expect(modeloDaPlataforma("nao_existe", "uk")).toBeNull();
    expect(modeloDaPlataforma("constructor", "uk")).toBeNull();
  });
});
