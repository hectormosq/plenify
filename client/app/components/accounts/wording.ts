export const formatDate = (date: Date) => date.toLocaleDateString();

export const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? "" : "s"}`;

export const dateRange = ({ from, to }: { from?: Date; to?: Date }) =>
  from && to ? [`${formatDate(from)} – ${formatDate(to)}`] : [];
