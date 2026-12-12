const PAGE_SIZE = 500

// Dashboard links show the full filtered population. Use a stable ID cursor so
// PostgREST's per-request row limit cannot truncate the destination.
export async function readFilteredRows<T extends { id: string }>(
  read: (after: string | null, limit: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
): Promise<T[]> {
  const rows: T[] = []
  let after: string | null = null
  for (;;) {
    const { data, error } = await read(after, PAGE_SIZE)
    if (error) throw error
    if (!data?.length) return rows
    rows.push(...data)
    after = data[data.length - 1].id
  }
}
