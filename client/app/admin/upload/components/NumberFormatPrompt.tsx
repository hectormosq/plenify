import { useState } from "react";
import { Alert, Box, Button, ToggleButton, ToggleButtonGroup, Typography } from "@mui/material";
import { Formats } from "@/app/services/formats";
import { NumberFormat, NumberFormatDetection, parseAmount } from "../model/numberFormat";

const formatNames: Record<NumberFormat, string> = {
  decimalComma: "decimal comma (1.234,56)",
  decimalPoint: "decimal point (1,234.56)",
};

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
        <ToggleButton key={format} value={format} sx={{ fontSize: "1.1rem", textTransform: "none", px: 3 }}>
          {label}
        </ToggleButton>
      ))}
    </ToggleButtonGroup>
  );
}

export default function NumberFormatPrompt({ detection, value, onChange }: Props) {
  const [isChanging, setIsChanging] = useState(false);

  if (detection.kind === "nothingToDetect") return null;

  if (detection.kind === "detected") {
    return (
      <Alert
        severity="success"
        variant="outlined"
        action={
          !isChanging && (
            <Button color="inherit" size="small" onClick={() => setIsChanging(true)}>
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
      <Alert severity="warning" variant="outlined">
        <Typography>
          Your file says <code>{detection.sample}</code>. Which amount is it?
        </Typography>
        <ReadingChoice
          readings={allFormats.map((format) => ({
            format,
            label: Formats.amount(parseAmount(detection.sample, format) ?? NaN),
          }))}
          value={value}
          onChange={onChange}
        />
      </Alert>
    );
  }

  return (
    <Alert severity="error" variant="outlined">
      <Typography>
        This file writes amounts in two ways: <code>{detection.decimalCommaExample}</code> and{" "}
        <code>{detection.decimalPointExample}</code>. Choose how to read them; the rows written the other way will be
        marked invalid.
      </Typography>
      <ReadingChoice
        readings={[
          {
            format: "decimalComma",
            label: `Like ${detection.decimalCommaExample} → ${Formats.amount(parseAmount(detection.decimalCommaExample, "decimalComma") ?? NaN)}`,
          },
          {
            format: "decimalPoint",
            label: `Like ${detection.decimalPointExample} → ${Formats.amount(parseAmount(detection.decimalPointExample, "decimalPoint") ?? NaN)}`,
          },
        ]}
        value={value}
        onChange={onChange}
      />
    </Alert>
  );
}
