# KiCad schematic fixtures

Small schematics written for the tests; no real project is in them.

| File | Format | What it holds |
|---|---|---|
| `mixer.kicad_sch` | KiCad 10 | An LM358 in three units; the same value written in several ways; a part marked "Do not populate" (R6) and one excluded from the bill of materials (R7); notes with a single bracket; a transistor drawn with the symbol of another; four sheets |
| `channel.kicad_sch` | KiCad 9 | A sheet that `mixer` uses twice, with its own numbers each time |
| `power.kicad_sch` | KiCad 9 | The supply unit of an amplifier that stands on another sheet |
| `option.kicad_sch` | KiCad 9 | A sheet marked "Do not populate" as a whole |
| `draft.kicad_sch` | KiCad 9 | Symbols without a number ("R?") and numbers that are used twice |
| `six.kicad_sch`, `six-channel.kicad_sch` | KiCad 6 | The first file lists the numbers of both uses of the sheet |

`mixer.bom.csv` and `six.bom.csv` are KiCad's own lists of these files, the expected result:
`kicad-cli sch export bom --exclude-dnp --fields 'Reference,Value,${QUANTITY}' --labels 'Refs,Value,Qty' --group-by Value --ref-range-delimiter ''`
(KiCad 10.0.1). The tests read the stored lists and need no KiCad.
