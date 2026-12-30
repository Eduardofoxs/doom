/**
 * Hardware-composited subtle horror 35mm/PS1 film grain & peripheral vignette (always active over #game-canvas
 * at 0 ms CPU cost via GPU transform steps), plus optional toggleable CRT / Scanlines overlay.
 * Strictly pointer-events: none so mouse & multi-touch input pass straight through.
 */
export class CrtOverlay {
  private readonly grainWrapEl: HTMLDivElement;
  private readonly vignetteEl: HTMLDivElement;
  private readonly el: HTMLDivElement;

  constructor(container: HTMLElement, initialEnabled: boolean) {
    const grainDataUrl = buildProceduralFilmGrainUrl();
    this.injectStyles(grainDataUrl);

    // Subtle analog film grain + oppressive horror peripheral vignette right above #game-canvas (z-index: 2)
    this.grainWrapEl = document.createElement('div');
    this.grainWrapEl.className = 'pb-horror-grain-wrap';
    const grainSheet = document.createElement('div');
    grainSheet.className = 'pb-horror-grain-sheet';
    this.grainWrapEl.appendChild(grainSheet);
    container.appendChild(this.grainWrapEl);

    this.vignetteEl = document.createElement('div');
    this.vignetteEl.className = 'pb-horror-vignette';
    container.appendChild(this.vignetteEl);

    this.el = document.createElement('div');
    this.el.className = 'pb-crt-overlay';
    container.appendChild(this.el);
    this.setEnabled(initialEnabled);
  }

  setEnabled(enabled: boolean): void {
    this.el.classList.toggle('pb-crt-on', enabled);
  }

  private injectStyles(grainDataUrl: string): void {
    if (document.getElementById('pb-crt-styles')) return;
    const style = document.createElement('style');
    style.id = 'pb-crt-styles';
    style.textContent = `
      @keyframes pbFilmGrainShift {
        0% { transform: translate3d(0px, 0px, 0); }
        12.5% { transform: translate3d(-37px, -53px, 0); }
        25% { transform: translate3d(-89px, -19px, 0); }
        37.5% { transform: translate3d(-23px, -97px, 0); }
        50% { transform: translate3d(-113px, -67px, 0); }
        62.5% { transform: translate3d(-61px, -121px, 0); }
        75% { transform: translate3d(-131px, -31px, 0); }
        87.5% { transform: translate3d(-43px, -83px, 0); }
        100% { transform: translate3d(0px, 0px, 0); }
      }
      .pb-horror-grain-wrap {
        position: absolute;
        inset: 0;
        z-index: 2;
        overflow: hidden;
        pointer-events: none;
        mix-blend-mode: overlay;
        opacity: 0.24;
      }
      .pb-horror-grain-sheet {
        position: absolute;
        top: 0;
        left: 0;
        width: calc(100% + 160px);
        height: calc(100% + 160px);
        background-image: url("${grainDataUrl}");
        background-repeat: repeat;
        background-size: 160px 160px;
        image-rendering: pixelated;
        will-change: transform;
        animation: pbFilmGrainShift 0.55s steps(1, end) infinite;
      }
      .pb-horror-vignette {
        position: absolute;
        inset: 0;
        z-index: 2;
        pointer-events: none;
        background: radial-gradient(
          ellipse at center,
          rgba(0, 0, 0, 0) 52%,
          rgba(3, 2, 4, 0.26) 78%,
          rgba(2, 1, 3, 0.56) 100%
        );
      }
      .pb-crt-overlay {
        position: absolute;
        inset: 0;
        z-index: 65;
        display: none;
        pointer-events: none;
        background:
          repeating-linear-gradient(
            to bottom,
            rgba(0, 0, 0, 0) 0px,
            rgba(0, 0, 0, 0) 2px,
            rgba(0, 0, 0, 0.24) 2px,
            rgba(0, 0, 0, 0.24) 4px
          ),
          radial-gradient(
            circle at center,
            rgba(0, 0, 0, 0) 58%,
            rgba(0, 0, 0, 0.42) 100%
          );
      }
      .pb-crt-overlay.pb-crt-on {
        display: block;
      }
    `;
    document.head.appendChild(style);
  }
}

/**
 * Generates a 160x160 neutral-centered (rgb 128) monochrome silver-halide grain tile once at startup.
 * Centered on 128 so CSS mix-blend-mode: overlay preserves pitch blacks (0) while texturing midtones & metal highlights.
 */
function buildProceduralFilmGrainUrl(): string {
  const size = 160;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx) return '';

  const img = ctx.createImageData(size, size);
  const d = img.data;
  let seed = 0x517cc1b7;

  for (let i = 0; i < d.length; i += 4) {
    // Triangular distribution (sum of two uniforms) for natural Gaussian-like analog 35mm grain
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
    const u1 = ((seed >>> 16) & 0xff) / 255;
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
    const u2 = ((seed >>> 16) & 0xff) / 255;
    const v = Math.max(82, Math.min(174, Math.round(128 + (u1 + u2 - 1) * 44)));
    d[i] = v;
    d[i + 1] = v;
    d[i + 2] = v;
    d[i + 3] = 255;
  }

  ctx.putImageData(img, 0, 0);
  return c.toDataURL('image/png');
}
