/** Warn when publishing a batch of glyph measurements takes over 100 ms. */
export const PERFORMANCE_THRESHOLDS = { BATCH_UPDATE_WARN: 100 }

export const DEBUG_CONFIG = { logBatchUpdates: import.meta.env.DEV }
