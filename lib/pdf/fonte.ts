/**
 * A fonte de TODO PDF que o produto gera.
 *
 * As fontes padrão do PDF (Helvetica, Times, Courier) só têm letras do latim
 * ocidental: um texto em ucraniano saía como "!09B 4;O :02'O@=V". Esta família
 * tem as mesmas larguras e alturas da Helvetica, então o documento em português
 * não muda de lugar. Origem, licença e recorte: `lib/pdf/fontes/README.md`.
 *
 * Importar `FONTE_DO_PDF` já registra a família. Os arquivos chegam ao app pelo
 * `outputFileTracingIncludes` (`next.config.ts`) e ao worker pelo `COPY . .`.
 */
import path from "node:path";

import { Font } from "@react-pdf/renderer";

export const FONTE_DO_PDF = "Documento Sans";

const arquivo = (nome: string) => path.join(process.cwd(), "lib", "pdf", "fontes", nome);

export const ARQUIVOS_DA_FONTE = [
  { src: arquivo("documento-regular.woff"), fontWeight: 400, fontStyle: "normal" },
  { src: arquivo("documento-bold.woff"), fontWeight: 700, fontStyle: "normal" },
  { src: arquivo("documento-italic.woff"), fontWeight: 400, fontStyle: "italic" },
  { src: arquivo("documento-bolditalic.woff"), fontWeight: 700, fontStyle: "italic" },
] as const;

Font.register({ family: FONTE_DO_PDF, fonts: ARQUIVOS_DA_FONTE.map((a) => ({ ...a })) });
