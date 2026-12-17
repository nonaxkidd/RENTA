/** ₱ amount with Philippine digit grouping, e.g. ₱6,800. */
export function peso(value: number) {
  return `₱${value.toLocaleString("en-PH")}`;
}
