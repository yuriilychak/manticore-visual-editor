import assert from 'node:assert/strict'

import validate from '../src/littera/schema/validator.js'

assert.equal(validate({}), false)
assert.ok(validate.errors?.length)
