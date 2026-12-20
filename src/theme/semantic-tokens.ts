import { defineSemanticTokens } from "@chakra-ui/react";

// Chakra's own tokens are written as { _light, _dark } and the configs are
// deep-merged, so ours must use the same keys to replace both values.
const mode = (light: string, dark: string) => ({
  value: { _light: `{colors.${light}}`, _dark: `{colors.${dark}}` },
});

// Chakra's own semantic token names (bg, fg, border, fg.error, ...) mapped to
// our palette, so every built-in component picks up the brand in both modes.
export const semanticTokens = defineSemanticTokens({
  colors: {
    bg: {
      DEFAULT: mode("paper.light", "paper.dark"),
      subtle: mode("surface.light", "surface.dark"),
      muted: mode("surface.deepLight", "surface.deepDark"),
      panel: mode("paper.light", "paper.dark"),
      success: mode("status.successBgLight", "status.successBgDark"),
      warning: mode("status.warningBgLight", "status.warningBgDark"),
      error: mode("status.dangerBgLight", "status.dangerBgDark"),
    },
    fg: {
      DEFAULT: mode("ink.light", "ink.dark"),
      muted: mode("muted.light", "muted.dark"),
      success: mode("status.successFgLight", "status.successFgDark"),
      warning: mode("status.warningFgLight", "status.warningFgDark"),
      error: mode("status.dangerFgLight", "status.dangerFgDark"),
    },
    border: {
      DEFAULT: mode("line.light", "line.dark"),
      muted: mode("line.light", "line.dark"),
      emphasized: mode("line.strongLight", "line.strongDark"),
      error: mode("status.dangerFgLight", "status.dangerFgDark"),
    },
    // A full colour palette, so `colorPalette="brand"` works on any component.
    brand: {
      solid: mode("bronze.light", "bronze.dark"),
      emphasized: mode("bronze.lightHover", "bronze.darkHover"),
      contrast: mode("bronze.inkLight", "bronze.inkDark"),
      fg: mode("bronze.light", "bronze.dark"),
      muted: mode("bronze.softLight", "bronze.softDark"),
      subtle: mode("bronze.softLight", "bronze.softDark"),
      focusRing: mode("bronze.light", "bronze.dark"),
      border: mode("bronze.light", "bronze.dark"),
    },
    // For the one final, destructive step of a flow ("Yes, cancel
    // registration"). Text on the solid fill is the page colour: 6.3:1 light,
    // 7.3:1 dark.
    danger: {
      solid: mode("status.dangerFgLight", "status.dangerFgDark"),
      emphasized: mode("status.dangerFgLight", "status.dangerFgDark"),
      contrast: mode("paper.light", "paper.dark"),
      fg: mode("status.dangerFgLight", "status.dangerFgDark"),
      muted: mode("status.dangerBgLight", "status.dangerBgDark"),
      subtle: mode("status.dangerBgLight", "status.dangerBgDark"),
      focusRing: mode("status.dangerFgLight", "status.dangerFgDark"),
      border: mode("status.dangerFgLight", "status.dangerFgDark"),
    },
  },
});
