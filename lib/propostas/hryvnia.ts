/**
 * O valor em hryvnia como os documentos ucranianos o escrevem: só o número na
 * tabela e, no fecho, o total por extenso.
 */
const NUMERO = new Intl.NumberFormat("uk-UA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** `6145000` → `61 450,00` — sem símbolo e sem código de moeda. */
export function valorEmHryvnia(cents: number): string {
  return NUMERO.format(cents / 100);
}

/** As três formas do substantivo: 1 гривня, 2–4 гривні, 5+ (e 11–14) гривень. */
type Formas = readonly [um: string, poucos: string, muitos: string];

function forma(n: number, [um, poucos, muitos]: Formas): string {
  const dezena = n % 100;
  const unidade = n % 10;
  if (dezena >= 11 && dezena <= 14) return muitos;
  if (unidade === 1) return um;
  if (unidade >= 2 && unidade <= 4) return poucos;
  return muitos;
}

const HRYVNIA: Formas = ["гривня", "гривні", "гривень"];
const KOPIIKA: Formas = ["копійка", "копійки", "копійок"];

const CENTENAS = ["", "сто", "двісті", "триста", "чотириста", "п'ятсот", "шістсот", "сімсот", "вісімсот", "дев'ятсот"];
const DEZENAS = ["", "", "двадцять", "тридцять", "сорок", "п'ятдесят", "шістдесят", "сімдесят", "вісімдесят", "дев'яносто"];
const ATE_DEZENOVE = [
  "", "один", "два", "три", "чотири", "п'ять", "шість", "сім", "вісім", "дев'ять", "десять", "одинадцять",
  "дванадцять", "тринадцять", "чотирнадцять", "п'ятнадцять", "шістнадцять", "сімнадцять", "вісімнадцять", "дев'ятнадцять",
];

/** `гривня` e `тисяча` são femininas: одна/дві, e não один/два. */
const CLASSES: ReadonlyArray<{ formas: Formas | null; feminina: boolean }> = [
  { formas: null, feminina: true },
  { formas: ["тисяча", "тисячі", "тисяч"], feminina: true },
  { formas: ["мільйон", "мільйони", "мільйонів"], feminina: false },
  { formas: ["мільярд", "мільярди", "мільярдів"], feminina: false },
  { formas: ["трильйон", "трильйони", "трильйонів"], feminina: false },
];

function ateNovecentosENoventaENove(n: number, feminina: boolean): string[] {
  const resto = n % 100;
  const unidade = resto < 20 ? resto : resto % 10;
  const palavraDaUnidade =
    feminina && unidade === 1 ? "одна" : feminina && unidade === 2 ? "дві" : ATE_DEZENOVE[unidade]!;
  return [CENTENAS[Math.floor(n / 100)]!, resto < 20 ? "" : DEZENAS[Math.floor(resto / 10)]!, palavraDaUnidade].filter(
    Boolean,
  );
}

/** `6145000` → `Шістдесят одна тисяча чотириста п'ятдесят гривень 00 копійок`. */
export function hryvniaPorExtenso(cents: number): string {
  const inteiro = Math.floor(cents / 100);
  const kopiiky = cents % 100;

  const palavras: string[] = [];
  let resto = inteiro;
  for (const { formas, feminina } of CLASSES) {
    const grupo = resto % 1000;
    if (grupo > 0) {
      palavras.unshift(...ateNovecentosENoventaENove(grupo, feminina), ...(formas ? [forma(grupo, formas)] : []));
    }
    resto = Math.floor(resto / 1000);
  }
  const numero = palavras.length > 0 ? palavras.join(" ") : "нуль";

  return (
    `${numero.charAt(0).toUpperCase()}${numero.slice(1)} ${forma(inteiro, HRYVNIA)} ` +
    `${String(kopiiky).padStart(2, "0")} ${forma(kopiiky, KOPIIKA)}`
  );
}
