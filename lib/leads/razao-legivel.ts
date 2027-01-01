import { CANONICAL_LOST_REASONS, ROTULO_DO_MOTIVO_CANONICO } from "@/lib/schemas/leads";
import { FRASE_DO_MOTIVO } from "@/lib/escalacao/passagem";
import { preencher } from "@/lib/i18n/idioma-do-aviso";
import { ACTIVITY_LABELS } from "@/lib/leads/activity-vocabulary";

type T = (texto: string) => string;

/**
 * O MOTIVO DA ATIVIDADE, NO IDIOMA DE QUEM LÊ.
 *
 * `crm_lead_activities.reason` é gravado em português e traduzido na leitura. O
 * `t(reason)` sozinho só alcança a frase fixa: «Classificado como não comercial:
 * golpe» leva dado dentro, nunca é chave do dicionário e ficava em português em
 * todo idioma. Aqui a frase é reconhecida pelo molde, o molde é traduzido e o dado
 * volta para o lugar. Por ser na leitura, vale também para o que já está gravado.
 *
 * Quem passar a gravar um `reason` com dado dentro acrescenta o molde aqui e a
 * tradução em `lib/i18n/linha-do-tempo.ts` e nos catálogos. Sem molde, a linha
 * aparece como foi gravada, nunca quebrada.
 *
 * `{x}` no molde é dado e volta como veio. Os marcadores de `FRASES` guardam
 * texto que também é do produto (o motivo de uma lista) e passam pela tradução.
 * A ordem importa: o molde mais específico vem antes do mais geral.
 */
export const MOLDES_DA_RAZAO = [
  "Classificado como não comercial: {motivo}",
  "Voltou a ser comercial: {motivo}",
  "Movido de {de} para {para} (a etapa «{etapa}» foi arquivada)",
  "Movido de {de} para {para} — {motivo}",
  "Movido de {de} para {para}",
  "Movido para {para} — {motivo}",
  "Movido para {para}",
  "Veio do funil {funil}",
  "Levado para o funil {funil}",
  "Perdido — {motivo}",
  "Alterou {campos}",
  "Adicionou a etiqueta «{etiqueta}»: o assistente apresentou este produto com as fotos do catálogo",
  "Aprovou: {acao}",
  "Descartou: {acao}",
  "Documento anexado ao campo {campo}",
  "Rascunho de proposta criado: {titulo}",
  "Rascunho de proposta criado pela IA: {titulo}",
  "Proposta recusada: {motivo}",
  "Proposta ajustada pelo assistente ({n} mudança(s))",
  "Proposta {numero} enviada ao cliente. O valor do negócio não mudou: ele está em {moeda} e a proposta em {outra}",
  "Proposta {numero} enviada ao cliente",
  "Valor do negócio atualizado de {de} para {para} centavos (proposta enviada)",
  "Follow-up automático não agendado: {motivo}.",
  "Desqualificado na triagem inicial: {motivo}.",
  "Revisão humana pedida na triagem inicial: {motivo}.",
  "O retorno combinado para {dia} às {hora} não será enviado: o atendimento mudou antes do disparo.",
  "O retorno combinado não será enviado: o atendimento mudou antes do disparo.",
  "Atendimento devolvido ao agente automaticamente após {n} min sem resposta da equipe",
  "Retorno agendado — {motivo}",
  "Reserva {reserva} de {hotel}: {datas}",
  "O cliente voltou a demonstrar interesse em {referencia}",
  "negócio perdido reaberto pela mensagem do contato (dentro da janela de {dias} dias)",
  "Número aplicado na ficha pelo assistente: {telefone}",
  "Nome aplicado na ficha pelo assistente: {nome}",
  "Transferiu a conversa: {motivo}",
  "Transferiu a conversa para outro atendente",
  "Continua pelo número de {nome}",
  "Cliente voltou a escrever",
  "última venda {quando} ({detalhe})",
  "última venda {quando}",
  "há {n} dias",
  "há {n} dia",
  "Cobrança de {valor} criada com o Pix da empresa",
  "Cobrança de {valor} criada no {provedor}",
  "Cobrança de {valor} marcada como paga pela equipe",
  "Cobrança de {valor} venceu sem pagamento",
  "Cobrança de {valor} cancelada",
  "Pagamento conferido no {provedor} — {valor}",
  "Pagamento confirmado pelo aviso da {provedor} — {valor}",
  "Recebido {pago} de uma cobrança de {valor}: alguém precisa conferir",
  "Pagamento de {valor} devolvido ao cliente",
  "{valor} devolvidos ao cliente",
  "negócio marcado como ganho",
  "negócio não movido: {detalhe}",
  'Não enviei: a mensagem tocava em valores ou negociação, que são só com a equipe (o texto tinha "{trecho}")',
  'Não enviei: bloqueado pela regra "{regra}" ({codigo})',
  "Plano «{nome}» aplicado ({n} tarefas); {m} passo(s) sem prazo: {passos}",
  "Plano «{nome}» aplicado ({n} tarefas)",
  "Nova objeção: {texto}",
  "{n} novas objeções: {texto}",
  "Novo compromisso: {texto}",
  "{n} novos compromissos: {texto}",
  "Próxima ação: {texto}",
  "Chamada de voz perdida — {motivo}",
  "Chamada de voz sem resposta — {motivo}",
] as const;

/** Marcadores cujo valor também pode ser frase do produto. */
const FRASES: ReadonlySet<string> = new Set(["motivo", "quando", "nome"]);

/** Códigos que chegavam crus à tela: o da triagem do formulário, o da passagem e o da perda. */
const FRASE_DO_CODIGO: Readonly<Record<string, string>> = {
  contato_invalido: "telefone ausente ou inválido",
  sem_consentimento: "sem consentimento de contato",
  conflito_de_identidade: "conflito de identidade",
  spam_suspeito: "suspeita de spam",
  incoerencia_investimento: "investimento incoerente",
  ...FRASE_DO_MOTIVO,
  ...Object.fromEntries(CANONICAL_LOST_REASONS.map((c) => [c, ROTULO_DO_MOTIVO_CANONICO[c]])),
};
export const FRASES_DOS_CODIGOS = Object.values(FRASE_DO_CODIGO);

const COMPILADOS = MOLDES_DA_RAZAO.map((molde) => {
  const nomes: string[] = [];
  const fonte = molde
    .split(/(\{[a-z]+\})/)
    .map((p) => {
      if (/^\{[a-z]+\}$/.test(p)) {
        nomes.push(p.slice(1, -1));
        return "([^]+?)";
      }
      return p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    })
    .join("");
  return { molde, nomes, re: new RegExp(`^${fonte}$`) };
});

/** O que uma PESSOA escreveu: nunca é casado com molde, só com frase idêntica. */
const TEXTO_DE_GENTE: ReadonlySet<string> = new Set([
  "note",
  "task_created",
  "task_completed",
  "task_attached",
]);

const TESTE = "[Teste] ";
const SEPARADOR = " · ";

function porMolde(texto: string, t: T): string | null {
  for (const { molde, nomes, re } of COMPILADOS) {
    const m = re.exec(texto);
    if (!m) continue;
    const valores: Record<string, string> = {};
    nomes.forEach((nome, i) => {
      const cru = m[i + 1] ?? "";
      if (nome === "campos") valores[nome] = listaDeCampos(cru, t);
      else if (nome === "passos") {
        valores[nome] = cru
          .replace(/» vazio(?=, «|$)/g, () => `» ${t("vazio")}`)
          .replace(/» com valor que não é data(?=, «|$)/g, () => `» ${t("com valor que não é data")}`);
      } else valores[nome] = FRASES.has(nome) ? frase(cru, t) : cru;
    });
    return preencher(t(molde), valores);
  }
  return null;
}

/** "o título, o valor e as tags": a lista que `listaLegivel` monta, campo a campo. */
function listaDeCampos(lista: string, t: T): string {
  const nomes = lista.split(/, | e /).map((n) => t(n));
  if (nomes.length < 2) return nomes.join("");
  return preencher(t("{lista} e {ultimo}"), {
    lista: nomes.slice(0, -1).join(", "),
    ultimo: nomes[nomes.length - 1]!,
  });
}

function frase(texto: string, t: T): string {
  if (Object.hasOwn(FRASE_DO_CODIGO, texto)) return t(FRASE_DO_CODIGO[texto]!);
  const exata = t(texto);
  return exata !== texto ? exata : (porMolde(texto, t) ?? texto);
}

export function razaoLegivel(tipo: string, razao: string, t: T): string {
  const texto = razao.trim();
  const exata = t(texto);
  if (exata !== texto) return exata;
  if (TEXTO_DE_GENTE.has(tipo)) return razao;

  // «Consulta — appointment_scheduled»: o código repetia o rótulo, que já está na linha de cima.
  const agenda = /^([^]+) — (appointment_[a-z_]+)$/.exec(texto);
  if (agenda && Object.hasOwn(ACTIVITY_LABELS, agenda[2]!)) return t(agenda[1]!);
  if (tipo === "cold_call_result") {
    const corte = texto.indexOf(": ");
    return corte < 0 ? texto : `${t(texto.slice(0, corte))}${texto.slice(corte)}`;
  }
  if (tipo === "hotelaria_status_mudou") return texto.split(" → ").map((s) => t(s)).join(" → ");

  if (texto.startsWith(TESTE)) return `${t("[Teste]")} ${razaoLegivel(tipo, texto.slice(TESTE.length), t)}`;

  // «Pagamento conferido… · negócio marcado como ganho»: cada pedaço tem o seu molde.
  // Só quando o PRIMEIRO é do produto; senão o texto inteiro é de outra pessoa.
  const partes = texto.split(SEPARADOR);
  if (partes.length > 1 && porMolde(partes[0]!, t) !== null) {
    return partes.map((p) => porMolde(p, t) ?? p).join(SEPARADOR);
  }
  return frase(texto, t);
}
