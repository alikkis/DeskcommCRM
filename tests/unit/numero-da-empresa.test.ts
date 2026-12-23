/**
 * O número da empresa segue o país e o tipo. Na Ucrânia o campo é um só
 * («Код ЄДРПОУ»), mas pessoa jurídica confere ЄДРПОУ, e FOP e pessoa física
 * conferem РНОКПП. Nos outros países, a régua do CNPJ de antes.
 */
import { describe, expect, it } from "vitest";

import { conferirNumeroDaEmpresa } from "@/lib/crm-b2b/numero-da-empresa";
import { paisesOferecidos, perfilDoPais } from "@/lib/legal/perfil-do-pais";

const UA = perfilDoPais("UA");
const BR = perfilDoPais("BR");
const EDRPOU = "32855961";
const RNOKPP = "1759013776";

describe("perfil UA", () => {
  it("é oferecido no seletor, com o rótulo do número", () => {
    expect(paisesOferecidos().map((p) => p.codigo)).toContain("UA");
    expect(UA.empresa.rotuloNumero).toBe("Код ЄДРПОУ");
  });
});

describe("conferirNumeroDaEmpresa", () => {
  it("pessoa jurídica: ЄДРПОУ sim, РНОКПП não", () => {
    expect(conferirNumeroDaEmpresa(UA, "legal_entity", EDRPOU)).toEqual({
      ok: true,
      normalizado: EDRPOU,
      exibicao: EDRPOU,
    });
    expect(conferirNumeroDaEmpresa(UA, "legal_entity", RNOKPP).ok).toBe(false);
  });

  it.each(["sole_proprietor", "individual"] as const)("%s: РНОКПП sim, ЄДРПОУ não", (tipo) => {
    expect(conferirNumeroDaEmpresa(UA, tipo, RNOKPP).ok).toBe(true);
    expect(conferirNumeroDaEmpresa(UA, tipo, EDRPOU).ok).toBe(false);
  });

  it("sem tipo (importação), vale qualquer um dos dois que feche o dígito", () => {
    expect(conferirNumeroDaEmpresa(UA, null, EDRPOU).ok).toBe(true);
    expect(conferirNumeroDaEmpresa(UA, null, RNOKPP).ok).toBe(true);
    expect(conferirNumeroDaEmpresa(UA, null, "12345678901234").ok).toBe(false);
  });

  it("a recusa diz qual documento era esperado", () => {
    const juridica = conferirNumeroDaEmpresa(UA, "legal_entity", "1");
    const fop = conferirNumeroDaEmpresa(UA, "sole_proprietor", "1");
    expect(juridica.ok === false && juridica.mensagem).toContain("ЄДРПОУ");
    expect(fop.ok === false && fop.mensagem).toContain("РНОКПП");
  });

  it("no Brasil continua sendo CNPJ, com máscara, e o tipo não muda nada", () => {
    expect(conferirNumeroDaEmpresa(BR, null, "11222333000181")).toEqual({
      ok: true,
      normalizado: "11222333000181",
      exibicao: "11.222.333/0001-81",
    });
    expect(conferirNumeroDaEmpresa(BR, "legal_entity", EDRPOU).ok).toBe(false);
  });
});
