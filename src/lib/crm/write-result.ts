export function requireWrittenRow<T extends { id: string }>(
  result: { data: T | null; error: { message: string } | null },
  failureMessage: string,
): T {
  if (result.error) throw new Error(failureMessage)
  if (!result.data?.id) throw new Error('No change was confirmed. Refresh the list and check the record.')
  return result.data
}
