export class CheckerboardBuilder {
  static readonly TILE_SIZE = 20;
  static readonly light = new this('#ffffff', '#e0e0e0');
  static readonly dark = new this('#2a2a2a', '#505050');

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
    const size = CheckerboardBuilder.TILE_SIZE;
    const tile = new OffscreenCanvas(size, size);
    const paint = tile.getContext('2d')!;
    const half = size / 2;
    paint.fillStyle = this.#base;
    paint.fillRect(0, 0, size, size);
    paint.fillStyle = this.#square;
    paint.fillRect(0, 0, half, half);
    paint.fillRect(half, half, half, half);
    return tile;
  }
}
