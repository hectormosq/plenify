"use client";

import { getContrastRatio } from "@mui/material/styles";
import { Roles } from "./palettes";
import { CATEGORIES } from "./sampleData";
import classes from "./prototype.module.scss";

const TEXT = 4.5;
const SHAPE = 3;

const checks = (roles: Roles): [string, string, string, number][] => [
  ["Text on page", roles.text, roles.page, TEXT],
  ["Text on card", roles.text, roles.card, TEXT],
  ["Secondary text on card", roles.secondaryText, roles.card, TEXT],
  ["Secondary text on page", roles.secondaryText, roles.page, TEXT],
  ["Primary on card", roles.primary, roles.card, TEXT],
  ["Button text on primary", roles.onPrimary, roles.primary, TEXT],
  ["Income on card", roles.income, roles.card, TEXT],
  ["Expense on card", roles.expense, roles.card, TEXT],
  ["Error text on card", roles.error, roles.card, TEXT],
  ["Warning on card", roles.warning, roles.card, SHAPE],
  ["Info on card", roles.info, roles.card, SHAPE],
  ["Field border on card", roles.fieldBorder, roles.card, SHAPE],
  ...Object.entries(CATEGORIES).map(([name, color]): [string, string, string, number] => [
    `Category text: ${name}`,
    color,
    roles.card,
    TEXT,
  ]),
];

export default function ContrastTable({ roles }: { roles: Roles }) {
  return (
    <div className={classes.contrast}>
      <h2>Contrast (WCAG AA)</h2>
      <table>
        <tbody>
          {checks(roles).map(([role, foreground, background, minimum]) => {
            const ratio = getContrastRatio(foreground, background);
            const passes = ratio >= minimum;
            return (
              <tr key={role} data-passes={passes}>
                <td>
                  <span className={classes.swatch} style={{ color: foreground, backgroundColor: background }}>Aa</span>
                </td>
                <td>{role}</td>
                <td>{foreground}</td>
                <td>{(Math.floor(ratio * 10) / 10).toFixed(1)}:1</td>
                <td>{passes ? "Pass" : `Below ${minimum}:1`}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
