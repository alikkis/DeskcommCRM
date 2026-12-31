// lib/propostas/documento/pdf-do-documento.tsx
import { Document, Image, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import React from "react";

import { tagDeIdioma, diaMesAno } from "@/lib/i18n/datas";
import { traduzir } from "@/lib/i18n/dicionario";
import { preencher } from "@/lib/i18n/idioma-do-aviso";
import { IDIOMA_PADRAO, type Idioma } from "@/lib/i18n/idiomas";
import { FONTE_DO_PDF } from "@/lib/pdf/fonte";

import { hryvniaPorExtenso, valorEmHryvnia } from "../hryvnia";
import { formatarMoeda } from "../moeda";
import { calcularSubtotal } from "../total";
import { linhasDoTexto } from "./markdown-simples";
import type { SecaoRenderizada } from "./renderer";
import { A_DEFINIR } from "./variaveis";

const styles = StyleSheet.create({
  page: { fontFamily: FONTE_DO_PDF, padding: 32, paddingBottom: 48, fontSize: 10 },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 12 },
  logo: { width: 96, height: 40, objectFit: "contain" },
  titulo: { fontSize: 16, fontWeight: 700 },
  secaoTitulo: { fontSize: 12, fontWeight: 700, marginTop: 12, marginBottom: 4 },
  secaoBody: { fontSize: 10, lineHeight: 1.4 },
  itemDaLista: { flexDirection: "row", paddingLeft: 8 },
  marcadorDaLista: { width: 16 },
  textoDaLista: { flex: 1 },
  linhaItem: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 4, borderBottomWidth: 0.5 },
  itemImagem: { width: 32, height: 32, objectFit: "cover", marginRight: 8 },
  itemTexto: { flexDirection: "row", alignItems: "center" },
  total: { marginTop: 8, fontSize: 12, fontWeight: 700, textAlign: "right" },
  fecho: { marginTop: 8 },
  porExtenso: { fontWeight: 700, marginTop: 2 },
  footer: { position: "absolute", bottom: 24, left: 32, right: 32, fontSize: 8, color: "#666" },
});

export interface ItemDoPdf {
  descricao: string;
  quantidade: number;
  /** null = preço "a definir" (§5.2): o PDF escreve a pendência, nunca R$ 0,00. */
  precoUnitarioCents: number | null;
  descontoCents: number;
  imagemUrl?: string | null;
}

export interface DocumentoPdfInput {
  titulo: string;
  numero: number | null;
  ano: number | null;
  versao: number;
  destinatario: { nome: string };
  secoes: SecaoRenderizada[];
  itens: ItemDoPdf[];
  mostrarItens?: boolean;
  totalCents: number;
  moeda: string;
  validUntil: string | null;
  condicoes: string | null;
  /** O idioma de quem RECEBE o documento; ausente = português. */
  idioma?: Idioma;
  /** SÓ a organização (D6 da spec-mãe) — quem monta é `marcaDaOrganizacaoParaPdf`. */
  marca: { app_name: string | null; accent_hex: string | null; logoUrl: string | null };
  /**
   * PRÉVIA DE TELA ("Ver como o cliente recebe"): o arquivo é o mesmo que o
   * envio faria, mas o número ainda não existe — e o lugar dele diz isso, em vez
   * de ficar em branco (quem lê não pode confundir "sem número" com "faltou
   * alguma coisa no PDF").
   */
  previa?: boolean;
}

export type BlocoDoPdf = { tipo: "secao"; secao: SecaoRenderizada } | { tipo: "itens" };

const ID_DA_SECAO_DE_INVESTIMENTO = "investment";

/** Em hryvnia a tabela traz só o número; a moeda vem escrita no fecho. */
function valorDoDocumento(cents: number, moeda: string): string {
  return moeda === "UAH" ? valorEmHryvnia(cents) : formatarMoeda(cents, moeda);
}

/** A ordem de leitura da §6.2 da spec de 21/09: a tabela de itens mora dentro do investimento. */
export function blocosDoDocumento(secoes: SecaoRenderizada[]): BlocoDoPdf[] {
  const blocos: BlocoDoPdf[] = [];
  let itensColocados = false;
  for (const secao of secoes) {
    blocos.push({ tipo: "secao", secao });
    if (secao.id === ID_DA_SECAO_DE_INVESTIMENTO && !itensColocados) {
      blocos.push({ tipo: "itens" });
      itensColocados = true;
    }
  }
  if (!itensColocados) blocos.push({ tipo: "itens" });
  return blocos;
}

/** Texto escrito pela organização, com o markdown simples já interpretado. */
function TextoDoDocumento({ texto }: { texto: string }): React.ReactElement {
  return (
    <View style={styles.secaoBody}>
      {linhasDoTexto(texto).map((linha, i) => {
        const trechos = linha.trechos.map((trecho, j) => (
          <Text
            key={j}
            style={{
              ...(trecho.negrito ? { fontWeight: 700 as const } : {}),
              ...(trecho.italico ? { fontStyle: "italic" as const } : {}),
            }}
          >
            {trecho.texto}
          </Text>
        ));
        if (linha.tipo === "item") {
          return (
            <View key={i} style={styles.itemDaLista}>
              <Text style={styles.marcadorDaLista}>{linha.marcador}</Text>
              <Text style={styles.textoDaLista}>{trechos}</Text>
            </View>
          );
        }
        // Linha vazia precisa de conteúdo para ocupar altura.
        return <Text key={i}>{trechos.length > 0 ? trechos : " "}</Text>;
      })}
    </View>
  );
}

/** O fecho que o documento ucraniano leva sob o total: imposto, contagem e valor por extenso. */
function FechoEmHryvnia({
  d,
  semPreco,
  t,
}: {
  d: DocumentoPdfInput;
  semPreco: boolean;
  t: (texto: string) => string;
}): React.ReactElement {
  return (
    <View>
      <Text style={{ marginTop: 2, textAlign: "right" }}>{t("Sem IVA")}</Text>
      {semPreco ? null : (
        <View style={styles.fecho}>
          <Text>
            {preencher(t("Total de itens: {n}, no valor de {valor} UAH."), {
              n: d.itens.length,
              valor: valorEmHryvnia(d.totalCents),
            })}
          </Text>
          <Text style={styles.porExtenso}>{hryvniaPorExtenso(d.totalCents)}</Text>
        </View>
      )}
    </View>
  );
}

function Itens({ d, accent }: { d: DocumentoPdfInput; accent: string | undefined }): React.ReactElement | null {
  // Sem itens não há total a mostrar: "Total: R$ 0,00" se lê como preço.
  if (d.mostrarItens === false || d.itens.length === 0) return null;
  const t = (texto: string) => traduzir(texto, d.idioma ?? IDIOMA_PADRAO);
  // Com um item sem preço, `totalCents` soma só os outros: imprimi-lo seria um total falso.
  const semPreco = d.itens.some((it) => it.precoUnitarioCents === null);
  return (
    <View style={{ marginTop: 8 }}>
      {d.itens.map((it, i) => (
        <View key={i} style={styles.linhaItem}>
          <View style={styles.itemTexto}>
            {it.imagemUrl ? <Image src={it.imagemUrl} style={styles.itemImagem} /> : null}
            <Text>
              {it.descricao} (x{it.quantidade})
            </Text>
          </View>
          <Text>
            {it.precoUnitarioCents === null
              ? t(A_DEFINIR)
              : valorDoDocumento(calcularSubtotal(it.quantidade, it.precoUnitarioCents, it.descontoCents), d.moeda)}
          </Text>
        </View>
      ))}
      <Text style={[styles.total, accent ? { color: accent } : {}]}>
        {t("Total")}: {semPreco ? t(A_DEFINIR) : valorDoDocumento(d.totalCents, d.moeda)}
      </Text>
      {d.moeda === "UAH" ? <FechoEmHryvnia d={d} semPreco={semPreco} t={t} /> : null}
    </View>
  );
}

function DocumentoPdfDoc({ d }: { d: DocumentoPdfInput }): React.ReactElement {
  const accent = d.marca.accent_hex ?? undefined;
  const idioma = d.idioma ?? IDIOMA_PADRAO;
  const t = (texto: string) => traduzir(texto, idioma);
  return (
    <Document>
      <Page size="A4" style={styles.page}>
        <View style={styles.header}>
          <View>
            <Text style={[styles.titulo, accent ? { color: accent } : {}]}>{d.titulo}</Text>
            {d.previa ? (
              <Text>{t("Prévia — sem número")}</Text>
            ) : d.numero !== null && d.ano !== null ? (
              <Text>
                {preencher(t("Proposta {numero}"), { numero: `${String(d.numero).padStart(4, "0")}/${d.ano}` })}
                {d.versao > 1 ? ` — v${d.versao}` : ""}
              </Text>
            ) : null}
          </View>
          {d.marca.logoUrl ? (
            <Image src={d.marca.logoUrl} style={styles.logo} />
          ) : d.marca.app_name ? (
            <Text>{d.marca.app_name}</Text>
          ) : null}
        </View>

        <Text>{preencher(t("Para: {nome}"), { nome: d.destinatario.nome })}</Text>

        {blocosDoDocumento(d.secoes).map((bloco, i) =>
          bloco.tipo === "itens" ? (
            <Itens key={`itens-${i}`} d={d} accent={accent} />
          ) : (
            <View key={bloco.secao.id} wrap>
              <Text style={styles.secaoTitulo}>{bloco.secao.title}</Text>
              <TextoDoDocumento texto={bloco.secao.body} />
            </View>
          ),
        )}

        {d.validUntil ? (
          <Text style={{ marginTop: 12 }}>
            {preencher(t("Válida até {data}"), {
              data: diaMesAno(d.validUntil, tagDeIdioma(idioma)) ?? d.validUntil,
            })}
          </Text>
        ) : null}
        {d.condicoes ? (
          <View style={{ marginTop: 8 }}>
            <TextoDoDocumento texto={d.condicoes} />
          </View>
        ) : null}

        <Text
          style={styles.footer}
          fixed
          render={({ pageNumber, totalPages }) =>
            `${d.marca.app_name ?? t("Proposta comercial")} — ${preencher(t("página {atual} de {total}"), {
              atual: pageNumber,
              total: totalPages,
            })}`
          }
        />
      </Page>
    </Document>
  );
}

export async function renderDocumentoPdf(input: DocumentoPdfInput): Promise<Buffer> {
  const buf = await renderToBuffer(<DocumentoPdfDoc d={input} />);
  return buf as Buffer;
}
