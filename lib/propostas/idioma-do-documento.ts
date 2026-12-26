import { idiomaDoAviso } from "@/lib/i18n/idioma-do-aviso";
import type { Idioma } from "@/lib/i18n/idiomas";

/**
 * O idioma em que a proposta sai. Quem a lê é o CLIENTE: vale o idioma da
 * organização, não o de quem clicou em enviar. Em hryvnia é sempre ucraniano,
 * porque o fecho do documento (sem imposto, contagem, valor por extenso) só
 * existe nessa língua. Nunca lança: sem leitura, português.
 */
export async function idiomaDoDocumento(
  db: Parameters<typeof idiomaDoAviso>[0],
  organizationId: string,
  moeda: string,
): Promise<Idioma> {
  return moeda === "UAH" ? "uk" : idiomaDoAviso(db, organizationId);
}
