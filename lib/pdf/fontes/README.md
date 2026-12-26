# A fonte dos PDFs

Quatro arquivos (cerca de 108 KB somados) usados por `lib/pdf/fonte.ts` em todo
PDF que o produto gera. São um recorte da **Liberation Sans 2.1.5**
(<https://github.com/liberationfonts/liberation-fonts>), que tem as mesmas
larguras da Helvetica e, ao contrário da Helvetica padrão do PDF, tem cirílico.

O que muda em relação ao original:

- só as letras do latim (português, espanhol, francês, inglês, turco, polonês),
  do cirílico, os sinais de moeda e a pontuação usual;
- sem *hinting*, que não tem efeito em PDF;
- alturas iguais às que o react-pdf usa para a Helvetica, para o documento em
  português não mudar de lugar;
- outro nome (`Documento Sans`), porque "Liberation" é nome reservado pela
  licença e não pode ficar numa versão modificada. O nome também não leva marca:
  ele fica escrito dentro do PDF da LGPD.

Para gerar de novo (idioma que precise de outras letras entra em `LETRAS`):

```bash
pip install fonttools
python3 lib/pdf/fontes/gerar.py /usr/share/fonts/truetype/liberation
```

Licença: SIL Open Font License 1.1, em [`OFL.txt`](OFL.txt).
