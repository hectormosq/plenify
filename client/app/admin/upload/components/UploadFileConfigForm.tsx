import { Controller, FormState, useForm, useWatch } from "react-hook-form";
import classes from "./UploadFileConfigForm.module.scss";
import {
  Checkbox,
  debounce,
  SelectChangeEvent,
  TextField,
} from "@mui/material";
import { useEffect, useState, useCallback, useMemo } from "react";
import { ErrorMessage } from "@hookform/error-message";
import StyledSelect from "@/app/components/inputs/StyledSelect";
import {
  columnOptions,
  isFromIndex,
  UploadFileConfigFormProps,
  UploadFileConfigFormState,
  UploadFileConfigFormValues,
  UploadFileConfigOptions,
  FromIndex,
  dateColumnCells,
} from "../model/UploadFile";
import { browserNumberFormat, detectNumberFormat } from "../model/numberFormat";
import { DateFormat, dateFormatOptions, detectDateFormat, parseDate } from "../model/dateFormat";
import { Formats } from "@/app/services/formats";
import NumberFormatPrompt from "./NumberFormatPrompt";

export default function UploadFileConfigForm(props: UploadFileConfigFormProps) {
  const { maxLength, onFormChange, rows } = props;
  const [selectedRow, setSelectedRow] = useState<number | "">("");



  const { control, formState, subscribe, setValue, getValues } =
    useForm<UploadFileConfigFormValues>({
      defaultValues: {
        selectedRow: "",
        calculatedTransactionType: true,
        dateFormat: "DDMMYYYY",
        numberFormat: "",
      },
    });

  const watchedData = useWatch({
    control,
  });

  const amountColumn = isFromIndex(watchedData.amount) ? watchedData.amount.fromIndex : undefined;
  const firstDataRow = watchedData.selectedRow;

  const numberFormatDetection = useMemo(
    () =>
      amountColumn === undefined || firstDataRow === "" || firstDataRow === undefined
        ? detectNumberFormat([])
        : detectNumberFormat(rows.slice(firstDataRow).map((row) => row[amountColumn])),
    [rows, amountColumn, firstDataRow]
  );

  useEffect(() => {
    const format =
      numberFormatDetection.kind === "detected"
        ? numberFormatDetection.format
        : numberFormatDetection.kind === "nothingToDetect"
          ? browserNumberFormat()
          : "";
    setValue("numberFormat", format, { shouldValidate: true });
  }, [numberFormatDetection, setValue]);

  const dateColumn = isFromIndex(watchedData.date) ? watchedData.date.fromIndex : undefined;
  const dateFormat: DateFormat = watchedData.dateFormat || "DDMMYYYY";
  const dateCells = useMemo(
    () => dateColumnCells(rows, { date: watchedData.date, selectedRow: firstDataRow }),
    [rows, watchedData.date, firstDataRow]
  );
  const detectedDateFormat = useMemo(() => detectDateFormat(dateCells), [dateCells]);

  useEffect(() => {
    if (detectedDateFormat) setValue("dateFormat", detectedDateFormat, { shouldValidate: true });
  }, [detectedDateFormat, setValue]);

  const isDataRow = useCallback(
    (index: number) => firstDataRow !== "" && firstDataRow !== undefined && index >= firstDataRow,
    [firstDataRow]
  );

  const readDateCount = dateCells.filter((cell) => parseDate(cell, dateFormat) !== null).length;

  const toggleSelectedRow = (index: number) => {
    let selection: "" | number;
    if (selectedRow === index) {
      selection = "";
    } else {
      selection = index;
    }

    setSelectedRow(selection);
    setValue("selectedRow", selection, {
      shouldValidate: true,
      shouldDirty: true,
      shouldTouch: true,
    });
  };



  const handleUploadPageConfig = useCallback(
    (
      data: Partial<FormState<UploadFileConfigFormValues>> & {
        values: UploadFileConfigFormValues;
      }
    ) => {
      onFormChange(data);
    },
    [onFormChange]
  );

  useEffect(() => {
    const callback = subscribe({
      formState: { values: true, isValid: true },
      callback: (formState: UploadFileConfigFormState) => {
        const debounceTime = formState.name === "selectedRow" ? 0 : 500;
        debounce(() => handleUploadPageConfig(formState), debounceTime)();
      },
    });

    return () => callback();
  }, [subscribe, handleUploadPageConfig]);

  const formFields = useMemo(() => {
    const data = watchedData as UploadFileConfigFormValues;
    const selectedColumns = columnOptions
      .filter(({ key }) =>
        isFromIndex(data[key as keyof UploadFileConfigFormValues])
      )
      .map(({ key }) => {
        const value = data[key as keyof UploadFileConfigFormValues];
        return isFromIndex(value)
          ? { key: key, col: value.fromIndex }
          : { key: key, col: undefined };
      });

    // For each form field, create an options list excluding those selected by other columns
    const updatedFormFields: Record<
      string,
      { key: string; label: string }[]
    > = {};
    for (let i = 0; i < maxLength; i++) {
      updatedFormFields[`column-${i}`] = columnOptions
        .filter(({ key }) => {
          if (!selectedColumns.length) {
            return true;
          }
          // Only filter out keys that are selected in other columns (col !== i)
          return !selectedColumns.some(
            (col) => col.key === key && col.col !== i
          );
        })
        .map(({ key, label }) => ({ key, label }));
    }
    return updatedFormFields;
  }, [watchedData, maxLength]);

  const ConfigTableHeader = useMemo(() => {
    return (
      <thead>
        <tr className={`${classes.row}`}>
          {Array.from({ length: maxLength }, (_, i) => (
            <th className={classes.column} key={i}>
              <label>Parse as </label>
              <div className={classes.form__headerSelect}>
                <StyledSelect
                  name={`column-${i}`}
                  options={formFields?.[`column-${i}`] || []}
                  emptyLabel="Ignore"
                  onChange={(event: SelectChangeEvent<unknown>) => {
                    const selectedValue = event.target
                      .value as UploadFileConfigOptions;
                    // Remove any previous selection that had { fromIndex: i }
                    const currentFormValue: UploadFileConfigFormValues =
                      getValues();
                    Object.keys(currentFormValue).forEach((key) => {
                      const currentValue =
                        currentFormValue[
                        key as keyof UploadFileConfigFormValues
                        ];
                      if (
                        isFromIndex(currentValue) &&
                        currentValue.fromIndex === i
                      ) {
                        setValue(
                          key as keyof UploadFileConfigFormValues,
                          ""
                        );
                      }
                    });
                    if (selectedValue) {
                      setValue(selectedValue, { fromIndex: i });
                    }
                  }}
                />
                {isFromIndex(getValues("date")) &&
                  (getValues("date") as FromIndex).fromIndex === i && (
                    <Controller
                      name="dateFormat"
                      control={control}
                      render={({ field }) => (
                        <StyledSelect
                          {...field}
                          options={dateFormatOptions}
                          displayNone={false}
                        />
                      )}
                    />
                  )}
              </div>
              {dateColumn === i && dateCells.length > 0 && (
                <div className={readDateCount === 0 ? "form__error" : classes.dateSummary}>
                  {readDateCount} of {dateCells.length} rows read as {dateFormat}
                </div>
              )}
            </th>
          ))}
        </tr>
      </thead>
    );
  }, [maxLength, formFields, getValues, setValue, control, dateColumn, dateCells.length, readDateCount, dateFormat]);

  const ConfigTableRow = useCallback(
    ({
      row,
      index,
      isSelected,
    }: {
      row: string[];
      index: number;
      isSelected: boolean;
    }) => {
      return (
        <tr
          className={`${classes.row} ${isSelected ? classes.selectedRow : ""}`}
        >
          {row.map((cell: string, cellIndex: number) => (
            <td key={cellIndex} className={classes.column}>
              <div className={classes.cell} onClick={() => toggleSelectedRow(index)}>
                {cell}
                {cellIndex === dateColumn && isDataRow(index) && (
                  <DateReading cell={cell} format={dateFormat} />
                )}
              </div>
            </td>
          ))}
        </tr>
      );
    },
    [toggleSelectedRow, dateColumn, dateFormat, isDataRow]
  );

  return (
    <div className={classes.form}>
      <form className={classes.form__container}>
        <div className={classes.form__row}>
          <div className={classes.form__item}>
            <label>Parse Starting Row</label>
            <Controller
              name="selectedRow"
              control={control}
              rules={{
                required: "You have to select starting row from table",
              }}
              render={({ field }) => (
                <TextField
                  className={classes.form__input}
                  disabled={true}
                  {...field}
                />
              )}
            />
            <ErrorMessage
              errors={formState.errors}
              name="selectedRow"
              render={(error) => (
                <div className="form__error">{error.message}</div>
              )}
            />
          </div>
          <div className={classes.form__item}>
            <label htmlFor="calculatedTransactionType">
              Transaction type from amount sign
            </label>
            <Controller
              name="calculatedTransactionType"
              control={control}
              render={({ field }) => (
                <Checkbox {...field} checked={field.value} disabled />
              )}
            />
          </div>
        </div>
        <Controller
          name="numberFormat"
          control={control}
          rules={{ required: true }}
          render={({ field }) => (
            <NumberFormatPrompt
              detection={numberFormatDetection}
              value={field.value}
              onChange={field.onChange}
            />
          )}
        />
        <div>
          <div className={classes.previewContainer}>
            <table className={classes.table}>
              <caption>
                Select the starting row to parse the uploaded file and choose
                how columns should be parsed
              </caption>
              {ConfigTableHeader}
              <tbody>
                {rows &&
                  rows.map((row, index) => (
                    <ConfigTableRow
                      key={index}
                      row={row}
                      index={index}
                      isSelected={selectedRow === index}
                    />
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      </form>
    </div>
  );
}

function DateReading({ cell, format }: { cell: unknown; format: DateFormat }) {
  const date = parseDate(cell, format);
  return date ? (
    <span className={classes.dateReading}>✓ {Formats.date(date)}</span>
  ) : (
    <span className={`${classes.dateReading} ${classes["dateReading--unread"]}`}>✕ not {format}</span>
  );
}
