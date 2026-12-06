// Cores, texto, raio e espaço vêm dos tokens (replica/design). Componentes usam
// bg-surface, text-muted etc., nunca hex.
module.exports = {
  presets: [require('./styles/tailwind.preset.cjs')],
  content: ['./src/**/*.{ts,tsx}'],
};
