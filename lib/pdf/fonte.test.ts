// @vitest-environment node
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

import { Font } from "@react-pdf/renderer";
import { describe, expect, it } from "vitest";

import { ARQUIVOS_DA_FONTE, FONTE_DO_PDF } from "./fonte";

/** Todo módulo que desenha PDF, medido no repositório e não numa lista à mão. */
const RENDERIZADORES = execFileSync("git", ["grep", "-l", "--untracked", "StyleSheet.create(", "--", "lib", "app", "workers"], {
  encoding: "utf8",
})
  .trim()
  .split("\n")
  .filter((f) => !/\.test\.tsx?$/.test(f));

describe("a fonte dos PDFs", () => {
  it("há renderizadores para vigiar", () => {
    expect(RENDERIZADORES.length).toBeGreaterThanOrEqual(5);
  });

  // A Helvetica padrão do PDF não tem cirílico: o texto sai como "!09B 4;O".
  it.each(RENDERIZADORES)("%s usa a fonte do produto, não a Helvetica padrão", (arquivo) => {
    const fonte = readFileSync(arquivo, "utf8");
    expect(fonte).toMatch(/page: \{[^}]*fontFamily: FONTE_DO_PDF/);
    expect(fonte).not.toMatch(/["']Helvetica/);
  });

  it.each([
    { fontWeight: 400, fontStyle: "normal" },
    { fontWeight: 700, fontStyle: "normal" },
    { fontWeight: 400, fontStyle: "italic" },
    { fontWeight: 700, fontStyle: "italic" },
  ] as const)("$fontWeight $fontStyle escreve ucraniano, português, polonês e turco", async (estilo) => {
    const descritor = { fontFamily: FONTE_DO_PDF, ...estilo };
    await Font.load(descritor);
    const fonte = Font.getFont(descritor)?.data as { hasGlyphForCodePoint(c: number): boolean };
    const faltando = [..."абвгґдеєжзиіїйклмнопрстуфхцчшщьюяҐЄІЇ₴№«»—•’ʼãçõéñłśżğışİ€R$"].filter(
      (letra) => !fonte.hasGlyphForCodePoint(letra.codePointAt(0)!),
    );
    expect(faltando).toEqual([]);
  });

  it("os quatro arquivos existem", () => {
    expect(ARQUIVOS_DA_FONTE.map((a) => existsSync(a.src))).toEqual([true, true, true, true]);
  });

  it("os arquivos vão para a imagem do app", () => {
    expect(readFileSync("next.config.ts", "utf8")).toContain('"./lib/pdf/fontes/*.woff"');
  });

  it("o nome da família não leva marca: ele fica escrito dentro do PDF da LGPD", () => {
    expect(FONTE_DO_PDF).toBe("Documento Sans");
  });
});
