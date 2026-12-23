import { DatePicker } from "@mui/x-date-pickers/DatePicker";
import dayjs from "dayjs";

export default function StyledDate({
  value: date,
  onChange: onChangeDate,
}: {
  value: Date;
  onChange: (date: Date | undefined) => void;
}) {
  return (
    <DatePicker
      value={dayjs(date)}
      onChange={(e) => {
        onChangeDate(e?.toDate());
      }}
      slotProps={{ textField: { fullWidth: true } }}
    />
  );
}
