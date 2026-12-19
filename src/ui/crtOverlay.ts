/**
 * Hardware-composited optional CRT / Scanlines & subtle phosphor vignette overlay.
 * Strictly pointer-events: none so mouse & multi-touch input pass straight through.
 */
export class CrtOverlay {
  private readonly el: HTMLDivElement;

  constructor(container: HTMLElement, initialEnabled: boolean) {
    this.injectStyles();
    this.el = document.createElement('div');
    this.el.className = 'pb-crt-overlay';
    container.appendChild(this.el);
    this.setEnabled(initialEnabled);
  }

  setEnabled(enabled: boolean): void {
    this.el.classList.toggle('pb-crt-on', enabled);
  }

  private injectStyles(): void {
    if (document.getElementById('pb-crt-styles')) return;
    const style = document.createElement('style');
    style.id = 'pb-crt-styles';
    style.textContent = `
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
