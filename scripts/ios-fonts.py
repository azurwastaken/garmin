#!/usr/bin/env python3
"""Cut the iPhone app's typefaces (ios/Fonts) from the site's two variable ones (public/fonts).

iOS takes no .woff2, and a weight only by its file's name: each one here is a single weight of the
site's, Newsreader at the optical size of a title. Their licences are the site's own
(public/fonts/*-OFL.txt), which the app carries too.

Usage, with fontTools and brotli:
  python3 scripts/ios-fonts.py
"""

from pathlib import Path

from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

FONTS = Path(__file__).parent.parent / 'public/fonts'
OUT = Path(__file__).parent.parent / 'ios/Fonts'

# The site's file, the family, the axes held still, the style's name
CUTS = [
    ('newsreader', 'Newsreader', {'wght': 420, 'opsz': 28}, 'Regular'),
    ('newsreader', 'Newsreader', {'wght': 560, 'opsz': 28}, 'Medium'),
    ('archivo', 'Archivo', {'wght': 450}, 'Regular'),
    ('archivo', 'Archivo', {'wght': 620}, 'SemiBold'),
]
# The names an app finds a font by; the variable font's own, its axes' among them, go
OLD_NAMES = (1, 2, 3, 4, 6, 16, 17, 21, 22, 25)


def named(font, family, style):
    full, postscript = f'{family} {style}', f'{family}-{style}'
    names = font['name']
    for name_id in OLD_NAMES:
        names.removeNames(nameID=name_id)
    new = {1: full, 2: 'Regular', 3: f'Health {postscript}', 4: full, 6: postscript, 16: family, 17: style}
    for platform in ((3, 1, 0x409), (1, 0, 0)):
        for name_id, value in new.items():
            names.setName(value, name_id, *platform)
    return postscript


for source, family, axes, style in CUTS:
    # The same file from the same source, whatever the day
    font = TTFont(FONTS / f'{source}.woff2', recalcTimestamp=False)
    still = instancer.instantiateVariableFont(font, axes)
    still.flavor = None
    still['OS/2'].usWeightClass = axes['wght']
    still.save(OUT / f'{named(still, family, style)}.ttf')
