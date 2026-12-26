export const LIGHT_CHECKERBOARD = {
  backgroundColor: '#ffffff',
  backgroundImage: `
    linear-gradient(45deg, #e0e0e0 25%, transparent 25%),
    linear-gradient(-45deg, #e0e0e0 25%, transparent 25%),
    linear-gradient(45deg, transparent 75%, #e0e0e0 75%),
    linear-gradient(-45deg, transparent 75%, #e0e0e0 75%)
  `,
  backgroundSize: '20px 20px',
  backgroundPosition: '0 0, 0 10px, 10px -10px, -10px 0px'
};

export const DARK_CHECKERBOARD = {
  backgroundColor: '#2a2a2a',
  backgroundImage: `
    linear-gradient(45deg, #505050 25%, transparent 25%),
    linear-gradient(-45deg, #505050 25%, transparent 25%),
    linear-gradient(45deg, transparent 75%, #505050 75%),
    linear-gradient(-45deg, transparent 75%, #505050 75%)
  `,
  backgroundSize: '20px 20px',
  backgroundPosition: '0 0, 0 10px, 10px -10px, -10px 0px'
};

export const SWATCH_CHECKERBOARD = {
  backgroundColor: '#fff',
  backgroundImage: 'repeating-conic-gradient(#ccc 0 25%, transparent 0 50%)',
  backgroundSize: '8px 8px'
};
