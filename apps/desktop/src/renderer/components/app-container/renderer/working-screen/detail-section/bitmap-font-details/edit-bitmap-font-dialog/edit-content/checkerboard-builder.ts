const TILE_SIZE = 20;

export class CheckerboardBuilder {
  static readonly light = new CheckerboardBuilder('#ffffff', '#e0e0e0');
  static readonly dark = new CheckerboardBuilder('#2a2a2a', '#505050');

  readonly #base: string;
  readonly #square: string;
  #tile?: OffscreenCanvas;

  constructor(base: string, square: string) {
    this.#base = base;
    this.#square = square;
  }

  build(context: Pick<CanvasRenderingContext2D, 'createPattern'>) {
    this.#tile ??= this.#createTile();
    return context.createPattern(this.#tile, 'repeat') ?? this.#base;
  }

  #createTile() {
    const tile = new OffscreenCanvas(TILE_SIZE, TILE_SIZE);
    const paint = tile.getContext('2d')!;
    const half = TILE_SIZE / 2;
    paint.fillStyle = this.#base;
    paint.fillRect(0, 0, TILE_SIZE, TILE_SIZE);
    paint.fillStyle = this.#square;
    paint.fillRect(0, 0, half, half);
    paint.fillRect(half, half, half, half);
    return tile;
  }
}
