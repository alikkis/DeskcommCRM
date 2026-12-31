import type { Idioma } from "@/lib/i18n/idiomas";

import { MODELOS_BASE } from "./catalogo-base";
import { CATALOGO_EM_UCRANIANO } from "./catalogo-em-ucraniano";
import { ROTULO_DO_MODELO } from "./rotulos";
import type { ModeloBase } from "./tipos";

/**
 * Só entra aqui idioma com o catálogo INTEIRO traduzido: o modelo é um documento
 * que o cliente lê, e metade em cada língua é pior que tudo em português.
 */
const CATALOGOS: Partial<Record<Idioma, Readonly<Record<string, string>>>> = {
  uk: CATALOGO_EM_UCRANIANO,
};

/** Um texto do catálogo da plataforma no idioma pedido; sem tradução, o próprio texto. */
export function textoDoCatalogo(texto: string, idioma: Idioma): string {
  const catalogo = CATALOGOS[idioma];
  return catalogo && Object.hasOwn(catalogo, texto) ? catalogo[texto]! : texto;
}

/**
 * O modelo da plataforma no idioma da organização. `null` para slug que não é do
 * catálogo — `Object.hasOwn` porque "constructor" e "toString" existem em todo objeto.
 */
export function modeloDaPlataforma(slug: string, idioma: Idioma): ModeloBase | null {
  if (!Object.hasOwn(MODELOS_BASE, slug)) return null;
  const base = MODELOS_BASE[slug]!;
  return {
    ...base,
    sections: base.sections.map((s) => ({
      ...s,
      title: textoDoCatalogo(s.title, idioma),
      body: textoDoCatalogo(s.body, idioma),
    })),
  };
}

/** O nome do modelo da plataforma; `undefined` para slug que não é dela. */
export function rotuloDoModelo(slug: string, idioma: Idioma): string | undefined {
  return Object.hasOwn(ROTULO_DO_MODELO, slug) ? textoDoCatalogo(ROTULO_DO_MODELO[slug]!, idioma) : undefined;
}
