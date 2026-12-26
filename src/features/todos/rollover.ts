/** YYYY-MM-DD dates roll over only when the local day moves forward. */
export function shouldRollover(currentTodoDate: string, today: string) {
  return today > currentTodoDate;
}
