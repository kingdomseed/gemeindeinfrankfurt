import { defineRecipe, defineSlotRecipe } from "@chakra-ui/react";
import { checkboxAnatomy, nativeSelectAnatomy, radioGroupAnatomy } from "@chakra-ui/react/anatomy";

import { cardRecipe, noticeRecipe, panelRecipe, statusTagRecipe } from "./box-recipes";

// Project defaults layered over Chakra's own recipes (the configs are merged):
// 44px controls for touch, and control borders that keep 3:1 contrast
// against the page (WCAG 1.4.11). Text fields are filled with the page colour
// so they stay visible on tinted panels.
const strong = { borderColor: "border.emphasized" };
const field = { ...strong, bg: "bg", _invalid: { borderColor: "border.error" } };
// Declares the existing `lg` size so it can be the default; Chakra's styles for
// it stay as they are.
const lg = { lg: {} };

export const recipes = {
  button: defineRecipe({
    base: {
      transition:
        "transform 120ms {easings.ui-out}, background-color 150ms ease, border-color 150ms ease, color 150ms ease",
      _active: { transform: "scale(0.97)" },
      _disabled: { _active: { transform: "none" } },
      _motionReduce: {
        transition: "background-color 150ms ease, border-color 150ms ease, color 150ms ease",
        _active: { transform: "none" },
      },
    },
    variants: {
      variant: {
        outline: strong,
        plain: { _active: { transform: "none" } },
      },
      size: lg,
    },
    defaultVariants: { size: "lg" },
  }),
  input: defineRecipe({
    variants: { variant: { outline: field }, size: lg },
    defaultVariants: { size: "lg" },
  }),
  textarea: defineRecipe({ variants: { variant: { outline: field } } }),
  panel: panelRecipe,
  card: cardRecipe,
  notice: noticeRecipe,
  statusTag: statusTagRecipe,
  container: defineRecipe({
    base: { px: { base: "5", md: "8", lg: "12" } },
  }),
};

export const slotRecipes = {
  nativeSelect: defineSlotRecipe({
    slots: nativeSelectAnatomy.keys(),
    variants: { variant: { outline: { field } }, size: lg },
    defaultVariants: { size: "lg" },
  }),
  checkbox: defineSlotRecipe({
    slots: checkboxAnatomy.keys(),
    variants: {
      variant: { outline: { control: { ...strong, _invalid: { borderColor: "border.error" } } } },
      size: lg,
    },
    defaultVariants: { size: "lg" },
  }),
  radioGroup: defineSlotRecipe({
    slots: radioGroupAnatomy.keys(),
    variants: { variant: { outline: { itemControl: strong } }, size: lg },
    defaultVariants: { size: "lg" },
  }),
};
