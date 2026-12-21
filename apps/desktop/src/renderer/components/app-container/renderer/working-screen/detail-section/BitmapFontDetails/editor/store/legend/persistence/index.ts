/**
 * Legend State Persistence Module
 *
 * Provides serialization and deserialization utilities for
 * converting Legend State store data to/from project files.
 *
 * Usage:
 * - Use serializeProject() to capture the current project state
 * - Use deserializeProject() to load saved data into Legend State stores
 */

// Serialization
export {
  serializeProject,
  serializeProjectById,
  getProjectMeta,
  validateSerializedProject,
  type SerializableProject,
} from './serialize'

// Deserialization
export {
  deserializeProject,
  initializeImageGlyphSources,
  validateDecodedProject,
  type DecodedProject,
} from './deserialize'
