// GERADO por build_tokens.py. Uso: presets: [require('./replica/design/tailwind.preset.cjs')]
// Componentes usam bg-surface, text-muted, border-border-input... nunca hex.
module.exports = {
  "theme": {
    "extend": {
      "colors": {
        "bg": "var(--color-bg)",
        "surface": "var(--color-surface)",
        "surface-raised": "var(--color-surface-raised)",
        "border": "var(--color-border)",
        "border-input": "var(--color-border-input)",
        "text": "var(--color-text)",
        "text-muted": "var(--color-text-muted)",
        "accent": "var(--color-accent)",
        "accent-hover": "var(--color-accent-hover)",
        "on-accent": "var(--color-on-accent)",
        "accent-text": "var(--color-accent-text)",
        "accent-subtle": "var(--color-accent-subtle)",
        "on-accent-subtle": "var(--color-on-accent-subtle)",
        "danger": "var(--color-danger)",
        "on-danger": "var(--color-on-danger)",
        "danger-subtle": "var(--color-danger-subtle)",
        "on-danger-subtle": "var(--color-on-danger-subtle)",
        "success": "var(--color-success)",
        "success-subtle": "var(--color-success-subtle)",
        "on-success-subtle": "var(--color-on-success-subtle)",
        "warning": "var(--color-warning)",
        "warning-subtle": "var(--color-warning-subtle)",
        "on-warning-subtle": "var(--color-on-warning-subtle)",
        "focus-ring": "var(--color-focus-ring)",
        "map-route": "var(--color-map-route)",
        "map-stop": "var(--color-map-stop)",
        "map-support": "var(--color-map-support)",
        "map-invalid": "var(--color-map-invalid)",
        "on-map-marker": "var(--color-on-map-marker)",
        "hero-bg": "var(--color-hero-bg)",
        "on-hero": "var(--color-on-hero)"
      },
      "fontFamily": {
        "sans": [
          "var(--font-sans)"
        ],
        "mono": [
          "var(--font-mono)"
        ],
        "display": [
          "var(--font-display)"
        ]
      },
      "backgroundImage": {
        "brand": "var(--gradient-brand)"
      },
      "fontSize": {
        "xs": [
          "var(--text-xs-size)",
          {
            "lineHeight": "var(--text-xs-line)",
            "fontWeight": "var(--text-xs-weight)"
          }
        ],
        "sm": [
          "var(--text-sm-size)",
          {
            "lineHeight": "var(--text-sm-line)",
            "fontWeight": "var(--text-sm-weight)"
          }
        ],
        "base": [
          "var(--text-base-size)",
          {
            "lineHeight": "var(--text-base-line)",
            "fontWeight": "var(--text-base-weight)"
          }
        ],
        "lg": [
          "var(--text-lg-size)",
          {
            "lineHeight": "var(--text-lg-line)",
            "fontWeight": "var(--text-lg-weight)"
          }
        ],
        "xl": [
          "var(--text-xl-size)",
          {
            "lineHeight": "var(--text-xl-line)",
            "fontWeight": "var(--text-xl-weight)"
          }
        ],
        "display": [
          "var(--text-display-size)",
          {
            "lineHeight": "var(--text-display-line)",
            "fontWeight": "var(--text-display-weight)"
          }
        ]
      },
      "borderRadius": {
        "sm": "var(--radius-sm)",
        "md": "var(--radius-md)",
        "lg": "var(--radius-lg)",
        "pill": "var(--radius-pill)",
        "xl": "var(--radius-xl)"
      },
      "boxShadow": {
        "card": "var(--shadow-card)",
        "pop": "var(--shadow-pop)",
        "soft": "var(--shadow-soft)"
      },
      "spacing": {
        "0": "var(--space-0)",
        "1": "var(--space-1)",
        "2": "var(--space-2)",
        "3": "var(--space-3)",
        "4": "var(--space-4)",
        "5": "var(--space-5)",
        "6": "var(--space-6)",
        "7": "var(--space-7)",
        "8": "var(--space-8)"
      },
      "maxWidth": {
        "content": "var(--layout-content-max)"
      },
      "minHeight": {
        "touch": "var(--layout-touch-min)"
      },
      "minWidth": {
        "touch": "var(--layout-touch-min)"
      },
      "screens": {
        "sm": "640px",
        "md": "768px",
        "lg": "1024px",
        "xl": "1280px"
      },
      "transitionDuration": {
        "fast": "var(--motion-fast)",
        "base": "var(--motion-base)"
      },
      "transitionTimingFunction": {
        "hob": "var(--motion-ease)"
      }
    }
  }
};
