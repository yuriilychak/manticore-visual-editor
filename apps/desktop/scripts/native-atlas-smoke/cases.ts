export const CASES = {
  Small: { count: 1, size: 28, side: 32 },
  Dense: { count: 64, size: 124, side: 1024 },
  Large: { count: 4, size: 2044, side: 4096 }
};

export type BenchmarkName = keyof typeof CASES;
