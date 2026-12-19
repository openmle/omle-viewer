import type { SparseTensor, Tensor } from '@openmle/omle';

// Match the Debug output format, including typed arrays and non-finite numbers.
export function prettyJson(value: unknown): string {
  return JSON.stringify(value, (_, item) => {
    if (ArrayBuffer.isView(item) && !(item instanceof DataView)) {
      return Array.from(item as ArrayBufferView & ArrayLike<unknown>);
    }
    if (typeof item === 'bigint' || (typeof item === 'number' && !Number.isFinite(item))) return String(item);
    return item;
  }, 2);
}

export function tensorValuesJson(dense?: Tensor, sparse?: SparseTensor): string {
  // Preserve CSR indices and binary encoding when there is no plain values array.
  if (!dense) return prettyJson(sparse);
  return prettyJson(dense.float32_data ?? dense.float64_data ?? dense.int32_data ?? dense.int64_data
    ?? dense.bool_data ?? dense.string_data ?? dense.bytes_data ?? dense);
}
