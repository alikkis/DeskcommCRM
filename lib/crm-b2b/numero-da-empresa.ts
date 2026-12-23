/**
 * O número da empresa do cliente, conferido pela régua do PAÍS da organização.
 *
 * A coluna continua `cnpj` / `normalized_cnpj` em todos os países: muda o que
 * se confere e o que se lê na tela, não o schema.
 */
import { formatCnpj, MENSAGEM_DE_CNPJ_INVALIDO, normalizeCnpj } from "@/lib/crm-b2b/normalize";
import type { PerfilDoPais, TipoDeEmpresa } from "@/lib/legal/perfil-do-pais";

export type NumeroConferido =
  { ok: true; normalizado: string; exibicao: string } | { ok: false; mensagem: string };

export function conferirNumeroDaEmpresa(
  perfil: PerfilDoPais,
  tipo: TipoDeEmpresa | null,
  valor: string,
): NumeroConferido {
  const registro = perfil.empresa.registro;
  if (registro) {
    if (!registro.valida(valor, tipo))
      return { ok: false, mensagem: registro.mensagemInvalido(tipo) };
    const normalizado = registro.normaliza(valor);
    return { ok: true, normalizado, exibicao: normalizado };
  }
  const normalizado = normalizeCnpj(valor);
  if (!normalizado) return { ok: false, mensagem: MENSAGEM_DE_CNPJ_INVALIDO };
  return { ok: true, normalizado, exibicao: formatCnpj(normalizado) };
}
