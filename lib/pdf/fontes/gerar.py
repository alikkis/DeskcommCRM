"""Gera os quatro .woff desta pasta a partir da Liberation Sans 2.1.5.

    pip install fonttools
    python3 lib/pdf/fontes/gerar.py <pasta com LiberationSans-*.ttf>

O que muda em relação ao original, e por quê, está no README ao lado.
"""
import os
import sys

from fontTools import subset
from fontTools.ttLib import TTFont

NOME = "Documento Sans"
SAIDA = os.path.dirname(os.path.abspath(__file__))

LETRAS = [
    *range(0x20, 0x180),  # latim: português, espanhol, francês, inglês, turco, polonês
    *range(0x218, 0x21C),  # romeno
    *range(0x2BB, 0x2BE),  # apóstrofo modificador (ʼ), usado em ucraniano
    *range(0x300, 0x324),  # acentos combinantes
    *range(0x400, 0x460),  # cirílico
    0x490, 0x491,  # Ґ ґ
    *range(0x2010, 0x2030),  # travessões, aspas e marcador de lista
    0x202F, 0x2032, 0x2033, 0x2039, 0x203A, 0x2044,
    *range(0x20A0, 0x20C1),  # moedas
    0x2116, 0x2122,  # № ™
    *range(0x2190, 0x2194),  # setas
    0x2212, 0x2248, 0x2260, 0x2264, 0x2265, 0x25A0, 0x25CB, 0x25CF,
]

for estilo, rotulo in (
    ("Regular", "Regular"),
    ("Bold", "Bold"),
    ("Italic", "Italic"),
    ("BoldItalic", "Bold Italic"),
):
    fonte = TTFont(os.path.join(sys.argv[1], f"LiberationSans-{estilo}.ttf"))
    opcoes = subset.Options()
    opcoes.layout_features = ["kern", "mark", "mkmk", "ccmp", "locl"]
    opcoes.hinting = False
    opcoes.drop_tables += ["FFTM"]
    recorte = subset.Subsetter(opcoes)
    recorte.populate(unicodes=LETRAS)
    recorte.subset(fonte)

    # As alturas que o react-pdf usa para a Helvetica padrão (900 / -200 / 0 em
    # 1000): com as larguras já iguais, o documento em português não muda de lugar.
    em = fonte["head"].unitsPerEm
    fonte["hhea"].ascent = round(0.9 * em)
    fonte["hhea"].descent = -round(0.2 * em)
    fonte["hhea"].lineGap = 0

    # "Liberation" é nome reservado pela licença: versão modificada leva outro.
    nomes = fonte["name"]
    postscript = f"{NOME.replace(' ', '')}-{estilo}"
    for registro in list(nomes.names):
        novo = {1: NOME, 2: rotulo, 3: postscript, 4: f"{NOME} {rotulo}", 6: postscript}.get(registro.nameID)
        if novo:
            nomes.setName(novo, registro.nameID, registro.platformID, registro.platEncID, registro.langID)
        elif registro.nameID not in (0, 5, 13, 14):
            nomes.names.remove(registro)

    fonte.flavor = "woff"
    destino = os.path.join(SAIDA, f"documento-{estilo.lower()}.woff")
    fonte.save(destino)
    print(destino, os.path.getsize(destino))
