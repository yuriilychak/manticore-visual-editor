import conversionList from './fileTypes'

export { encode } from './fileTypes/mbfp'

function conversion(inputFile: unknown) {
  const converter = conversionList.find((item) => item.check(inputFile))
  if (!converter) {
    throw new Error('Unsupported bitmap font project. Expected MBFP version 3.')
  }
  return converter.decode(inputFile)
}

export default conversion
