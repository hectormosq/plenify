import { useState } from "react";
import { Alert, Box, Button, ToggleButton, ToggleButtonGroup, Typography } from "@mui/material";
import { useAmountFormat } from "@/app/hooks/useDisplayFormat";
import { NumberFormat, NumberFormatDetection, parseAmount } from "../model/numberFormat";

const formatNames: Record<NumberFormat, string> = {
  decimalComma: "decimal comma (1.234,56)",
  decimalPoint: "decimal point (1,234.56)",
};

const textOnDarkCard = "#ddd6cb";

const readableAlert = { color: textOnDarkCard, textTransform: "none" };

const allFormats: NumberFormat[] = ["decimalComma", "decimalPoint"];

type Props = {
  detection: NumberFormatDetection;
  value: NumberFormat | "" | undefined;
  onChange: (format: NumberFormat) => void;
};

function ReadingChoice({
  readings,
  value,
  onChange,
}: {
  readings: { format: NumberFormat; label: string }[];
  value: Props["value"];
  onChange: Props["onChange"];
}) {
  return (
    <ToggleButtonGroup
      exclusive
      value={value || null}
      onChange={(_, format: NumberFormat | null) => format && onChange(format)}
      sx={{ mt: 1 }}
    >
      {readings.map(({ format, label }) => (
        <ToggleButton
          key={format}
          value={format}
          sx={{
            fontSize: "1.1rem",
            textTransform: "none",
            px: 3,
            color: textOnDarkCard,
            borderColor: "rgba(221, 214, 203, 0.5)",
            "&.Mui-selected, &.Mui-selected:hover": { color: "#fff", backgroundColor: "rgba(255, 255, 255, 0.2)" },
          }}
        >
          {label}
        </ToggleButton>
      ))}
    </ToggleButtonGroup>
  );
}

export default function NumberFormatPrompt({ detection, value, onChange }: Props) {
  const [isChanging, setIsChanging] = useState(false);
  const formatAmount = useAmountFormat();

  if (detection.kind === "nothingToDetect") return null;

  if (detection.kind === "detected") {
    return (
      <Alert
        severity="success"
        variant="outlined"
        sx={readableAlert}
        action={
          !isChanging && (
            <Button color="inherit" size="small" sx={{ textTransform: "none" }} onClick={() => setIsChanging(true)}>
              Change
            </Button>
          )
        }
      >
        {!value || value === detection.format ? (
          <>
            Amounts use a {formatNames[detection.format]}, seen in <code>{detection.evidence}</code>.
          </>
        ) : (
          <>
            Reading amounts with a {formatNames[value]}, although <code>{detection.evidence}</code> looked like a{" "}
            {formatNames[detection.format]}.
          </>
        )}
        {isChanging && (
          <Box>
            <ReadingChoice
              readings={allFormats.map((format) => ({ format, label: formatNames[format] }))}
              value={value}
              onChange={onChange}
            />
          </Box>
        )}
      </Alert>
    );
  }

  if (detection.kind === "ambiguous") {
    return (
      <Alert severity="warning" variant="outlined"
        sx={readableAlert}>
        <Typography component="div">
          Your file says <code>{detection.sample}</code>. Which amount is it?
        </Typography>
        <ReadingChoice
          readings={allFormats.map((format) => ({
            format,
            label: formatAmount(parseAmount(detection.sample, format) ?? NaN, { allDecimals: true }),
          }))}
          value={value}
          onChange={onChange}
        />
      </Alert>
    );
  }

  return (
    <Alert severity="error" variant="outlined"
        sx={readableAlert}>
      <Typography component="div">
        This file writes amounts in two ways: <code>{detection.decimalCommaExample}</code> and{" "}
        <code>{detection.decimalPointExample}</code>. Choose how to read them; the rows written the other way will be
        marked invalid.
      </Typography>
      <ReadingChoice
        readings={[
          {
            format: "decimalComma",
            label: `Like ${detection.decimalCommaExample} → ${formatAmount(parseAmount(detection.decimalCommaExample, "decimalComma") ?? NaN, { allDecimals: true })}`,
          },
          {
            format: "decimalPoint",
            label: `Like ${detection.decimalPointExample} → ${formatAmount(parseAmount(detection.decimalPointExample, "decimalPoint") ?? NaN, { allDecimals: true })}`,
          },
        ]}
        value={value}
        onChange={onChange}
      />
    </Alert>
  );
}
