#!/usr/bin/env python3
"""Gera tokens.css e tailwind.preset.cjs a partir de tokens.json (claro) e tokens.dark.json (escuro).
Uso: python3 build_tokens.py     (rode de dentro de replica/design/)
O rebrand muda os VALORES nos JSON e roda isto de novo; os nomes dos papéis não mudam."""
import json

light = json.load(open("tokens.json", encoding="utf-8"))
dark = json.load(open("tokens.dark.json", encoding="utf-8"))

def color_vars(c, indent="  "):
    return "\n".join(f"{indent}--color-{k}: {v};" for k, v in c.items())

css = ["/* GERADO por build_tokens.py. Não edite à mão. */", ":root {", color_vars(light["color"])]
css.append(f'  --font-sans: {light["font"]["sans"]};')
css.append(f'  --font-mono: {light["font"]["mono"]};')
css.append(f'  --font-display: {light["font"]["display"]};')
css.append(f'  --gradient-brand: {light["gradient"]["brand"]};')
for k, t in light["type"].items():
    css.append(f'  --text-{k}-size: {t["size"]}px; --text-{k}-line: {t["line"]}px; --text-{k}-weight: {t["weight"]};')
for i, v in enumerate(light["space"]):
    css.append(f"  --space-{i}: {v}px;")
for k, v in light["radius"].items():
    css.append(f"  --radius-{k}: {v}px;")
for k, v in light["shadow"].items():
    css.append(f"  --shadow-{k}: {v};")
for k, v in light["layout"].items():
    css.append(f"  --layout-{k}: {v}px;")
for k, v in light["motion"].items():
    css.append(f"  --motion-{k}: {v};")
css.append("  color-scheme: light;\n}")
css.append("@media (prefers-color-scheme: dark) {\n  :root:not([data-theme=\"light\"]) {\n" + color_vars(dark["color"], "    ") + "\n    color-scheme: dark;\n  }\n}")
css.append("[data-theme=\"dark\"] {\n" + color_vars(dark["color"]) + "\n  color-scheme: dark;\n}")
css.append("""
/* Base */
html { font-family: var(--font-sans); font-size: 16px; color: var(--color-text); background: var(--color-bg); }
body { margin: 0; line-height: var(--text-base-line); }
:focus-visible { outline: 2px solid var(--color-focus-ring); outline-offset: 2px; }
.tnum { font-variant-numeric: tabular-nums; }
/* Títulos e destaques da marca: Montserrat ExtraBold itálico, caixa alta (Manual de Identidade, seção 05) */
.font-display { font-family: var(--font-display); font-style: italic; font-weight: 800; text-transform: uppercase; letter-spacing: 0.01em; }
/* Barra de destaque com o gradiente oficial. Só como faixa/ícone: nunca atrás de texto (o vermelho não passa AA). */
.brand-bar { background-image: var(--gradient-brand); }
.code { font-family: var(--font-mono); font-variant-numeric: tabular-nums; }
@media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation-duration: 0.01ms !important; transition-duration: 0.01ms !important; } }
""")
open("tokens.css", "w", encoding="utf-8").write("\n".join(css))

names = list(light["color"].keys())
preset = {
  "theme": {
    "extend": {
      "colors": {n: f"var(--color-{n})" for n in names},
      "fontFamily": {"sans": ["var(--font-sans)"], "mono": ["var(--font-mono)"], "display": ["var(--font-display)"]},
      "backgroundImage": {"brand": "var(--gradient-brand)"},
      "fontSize": {k: [f"var(--text-{k}-size)", {"lineHeight": f"var(--text-{k}-line)", "fontWeight": f"var(--text-{k}-weight)"}] for k in light["type"]},
      "borderRadius": {k: f"var(--radius-{k})" for k in light["radius"]},
      "boxShadow": {k: f"var(--shadow-{k})" for k in light["shadow"]},
      "spacing": {str(i): f"var(--space-{i})" for i in range(len(light["space"]))},
      "maxWidth": {"content": "var(--layout-content-max)"},
      "minHeight": {"touch": "var(--layout-touch-min)"},
      "minWidth": {"touch": "var(--layout-touch-min)"},
      "screens": {"sm": "640px", "md": "768px", "lg": "1024px", "xl": "1280px"},
      "transitionDuration": {"fast": "var(--motion-fast)", "base": "var(--motion-base)"},
      "transitionTimingFunction": {"hob": "var(--motion-ease)"},
    }
  }
}
js = "// GERADO por build_tokens.py. Uso: presets: [require('./replica/design/tailwind.preset.cjs')]\n" \
     "// Componentes usam bg-surface, text-muted, border-border-input... nunca hex.\n" \
     "module.exports = " + json.dumps(preset, indent=2) + ";\n"
open("tailwind.preset.cjs", "w", encoding="utf-8").write(js)
print("tokens.css e tailwind.preset.cjs gerados:", len(names), "papéis de cor")
