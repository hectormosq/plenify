# One MUI theme owns the colors and publishes them as `--pl-*` variables; SCSS modules own the layout

The client styled components in five ways at once (Emotion `styled()`, SCSS modules, global SCSS, `sx` or inline styles, and Tailwind) and MUI had no app-wide theme, so each MUI component rendered its light defaults until someone overrode its internal classes. In the light color scheme the cards stayed dark under dark text. We decided that one MUI theme defines every color and the default look of MUI components, and that it publishes its values as CSS variables, prefixed `--pl-`, for everything that is not MUI.

Colors go through three levels, and each level knows only the one before it:

1. **Value**: a literal such as `#1a1f25`, written only in the theme, once per color scheme.
2. **Role**: what the color is for, such as the card background, secondary text, a field's border, income or expense. Income and the primary color are separate roles even while they share a value.
3. **Use**: a component or an SCSS module asks for the role, never for the value.

Each styling method has one job:

| Method | Job |
|---|---|
| MUI theme | Colors, and how every button, field or tab looks |
| SCSS modules | Layout of a screen or component, and the look of what is not MUI |
| Global SCSS | Reset, typography and base elements |
| `sx` and `style` | Only values computed at run time, such as a Category's color |
| Emotion `styled()` in our code, Tailwind | Removed; MUI still uses Emotion inside |

Lint rejects `styled()`, `:global(.Mui…)` and literal colors outside the theme. Files not migrated yet are in a baseline list that only shrinks, as with `plenify/no-comments`.

The Color scheme is System by default, and the user can pick Light or Dark. The choice belongs to the device and stays out of the Backup, so it can also be applied before the user's data loads.

Text meets WCAG AA in both color schemes: 4.5:1, or 3:1 for large text, icons and field borders. A Category keeps its own color for its name and border on a transparent background, and is shown lighter or darker when that color falls below 4.5:1 on the card; the stored color does not change.

## Considered Options

- **CSS variables in `_main.scss` as the source, read by MUI**: rejected because MUI computes hover, disabled and contrast shades from its palette and throws on a `var(--x)`.
- **Keep `styled()` for layout**: rejected because SCSS modules already do it, and most of our `styled()` overrode MUI's internal classes, which is what the theme replaces.
- **Keep the cards dark in the light color scheme**: rejected because every card would be a dark area inside a light page and need its own exceptions.
- **Offer only Category colors that are legible in both color schemes**: impossible. The cards are white and `#1a1f25`, and no color reaches 4.5:1 on both; the best one reaches 4.1:1.
- **A colored dot beside the Category's name in the text color**: always legible, but rejected in favor of keeping how Categories look today.

## Consequences

- MUI's styles must load before the SCSS modules, also in the HTML rendered by the server; otherwise MUI wins at equal specificity and `!important` comes back.
- Removing Tailwind also removes its CSS reset, so the global SCSS needs its own.
- The palettes were chosen on the branch `prototype/174-color-palettes`.
