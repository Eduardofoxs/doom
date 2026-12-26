/**
 * Cross-browser Fullscreen API helper + Discreet Non-Blocking Mobile Portrait Orientation Hint.
 */

interface WebkitFullscreenDocument extends Document {
  webkitFullscreenElement?: Element | null;
  webkitFullscreenEnabled?: boolean;
  webkitExitFullscreen?: () => Promise<void> | void;
}

interface WebkitFullscreenElement extends HTMLElement {
  webkitRequestFullscreen?: (options?: FullscreenOptions) => Promise<void> | void;
}

export function isFullscreenActive(): boolean {
  const doc = document as WebkitFullscreenDocument;
  return Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
}

export function isFullscreenSupported(): boolean {
  const doc = document as WebkitFullscreenDocument;
  const el = document.documentElement as WebkitFullscreenElement;
  return Boolean(
    doc.fullscreenEnabled ||
      doc.webkitFullscreenEnabled ||
      typeof el.requestFullscreen === 'function' ||
      typeof el.webkitRequestFullscreen === 'function'
  );
}

export async function toggleFullscreen(
  target: HTMLElement = document.documentElement
): Promise<{ active: boolean; supported: boolean }> {
  const doc = document as WebkitFullscreenDocument;
  const el = target as WebkitFullscreenElement;

  try {
    if (isFullscreenActive()) {
      if (typeof doc.exitFullscreen === 'function') {
        await doc.exitFullscreen();
      } else if (typeof doc.webkitExitFullscreen === 'function') {
        await doc.webkitExitFullscreen();
      }
      return { active: isFullscreenActive(), supported: true };
    }

    if (typeof el.requestFullscreen === 'function') {
      await el.requestFullscreen({ navigationUI: 'hide' });
    } else if (typeof el.webkitRequestFullscreen === 'function') {
      await el.webkitRequestFullscreen();
    } else {
      return { active: false, supported: false };
    }

    // Attempt soft landscape lock on mobile browsers that support Screen Orientation API in fullscreen
    const orientationApi = screen.orientation as ScreenOrientation & {
      lock?: (orientation: string) => Promise<void>;
    };
    if (orientationApi && typeof orientationApi.lock === 'function') {
      orientationApi.lock('landscape').catch(() => {});
    }

    return { active: isFullscreenActive(), supported: true };
  } catch {
    return { active: isFullscreenActive(), supported: isFullscreenSupported() };
  }
}

export function onFullscreenChange(listener: (active: boolean) => void): () => void {
  const handler = (): void => {
    listener(isFullscreenActive());
  };
  document.addEventListener('fullscreenchange', handler);
  document.addEventListener('webkitfullscreenchange', handler);
  return () => {
    document.removeEventListener('fullscreenchange', handler);
    document.removeEventListener('webkitfullscreenchange', handler);
  };
}

/**
 * Mounts a discreet, non-blocking floating banner when opened on a phone in vertical (portrait)
 * orientation, suggesting horizontal rotation for optimal tactical visibility without blocking gameplay or menus.
 */
export class OrientationHintBanner {
  private readonly rootEl: HTMLDivElement;
  private dismissedInPortrait = false;

  constructor(container: HTMLElement) {
    this.injectStyles();

    this.rootEl = document.createElement('div');
    this.rootEl.className = 'pb-orient-hint pb-orient-hidden';
    this.rootEl.setAttribute('role', 'status');
    this.rootEl.setAttribute('aria-live', 'polite');
    this.rootEl.innerHTML = `
      <span class="pb-orient-icon" aria-hidden="true">↻</span>
      <span class="pb-orient-txt">Gira tu teléfono a <b>horizontal</b> para jugar mejor</span>
      <button type="button" class="pb-orient-close pb-ui-btn" title="Ocultar aviso" aria-label="Ocultar aviso">✕</button>
    `;

    const closeBtn = this.rootEl.querySelector('.pb-orient-close') as HTMLButtonElement;
    const dismiss = (e: Event): void => {
      e.stopPropagation();
      if (e.cancelable) e.preventDefault();
      this.dismissedInPortrait = true;
      this.rootEl.classList.add('pb-orient-hidden');
    };
    closeBtn.addEventListener('click', dismiss);
    closeBtn.addEventListener('touchend', dismiss, { passive: false });

    container.appendChild(this.rootEl);

    const evaluate = (): void => this.syncVisibility();
    window.addEventListener('resize', evaluate);
    window.addEventListener('orientationchange', () => {
      window.setTimeout(evaluate, 80);
    });
    this.syncVisibility();
  }

  private syncVisibility(): void {
    const vw = window.innerWidth || document.documentElement.clientWidth || 360;
    const vh = window.innerHeight || document.documentElement.clientHeight || 640;
    const isPortrait = vh > vw * 1.05;

    if (!isPortrait) {
      // Reset dismiss flag once rotated to landscape so future portrait rotations still inform cleanly
      this.dismissedInPortrait = false;
      this.rootEl.classList.add('pb-orient-hidden');
      return;
    }

    const isMobileOrTouch =
      window.matchMedia('(hover: none) and (pointer: coarse)').matches ||
      (navigator.maxTouchPoints > 0 && vw <= 820) ||
      vw <= 600;

    const shouldShow = isMobileOrTouch && !this.dismissedInPortrait;
    this.rootEl.classList.toggle('pb-orient-hidden', !shouldShow);
  }

  private injectStyles(): void {
    if (document.getElementById('pb-orient-hint-styles')) return;
    const style = document.createElement('style');
    style.id = 'pb-orient-hint-styles';
    style.textContent = `
      .pb-orient-hint {
        position: absolute;
        left: 50%;
        bottom: calc(env(safe-area-inset-bottom, 0px) + 8px);
        transform: translateX(-50%);
        z-index: 62;
        display: inline-flex;
        align-items: center;
        gap: 7px;
        max-width: min(94vw, 380px);
        padding: 5px 9px 5px 11px;
        background: rgba(12, 10, 18, 0.88);
        border: 1px solid rgba(240, 178, 84, 0.65);
        border-radius: 999px;
        box-shadow: 0 6px 18px rgba(0, 0, 0, 0.72);
        color: #efe5d6;
        font-size: 10.5px;
        line-height: 1.25;
        pointer-events: none;
        backdrop-filter: blur(3px);
        -webkit-backdrop-filter: blur(3px);
        transition: opacity 0.2s ease, transform 0.2s ease;
      }
      .pb-orient-hidden {
        opacity: 0 !important;
        transform: translateX(-50%) translateY(8px) !important;
        pointer-events: none !important;
      }
      .pb-orient-icon {
        color: #f0b254;
        font-size: 13px;
        font-weight: 800;
        flex-shrink: 0;
        animation: pbOrientSpinHint 2.6s ease-in-out infinite;
      }
      @keyframes pbOrientSpinHint {
        0%, 65%, 100% { transform: rotate(0deg); }
        85% { transform: rotate(90deg); }
      }
      .pb-orient-txt {
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .pb-orient-txt b {
        color: #ffd166;
      }
      .pb-orient-close {
        pointer-events: auto;
        font-family: inherit;
        font-size: 10px;
        font-weight: 800;
        line-height: 1;
        width: 20px;
        height: 20px;
        border-radius: 50%;
        border: 1px solid rgba(220, 200, 175, 0.35);
        background: rgba(34, 28, 46, 0.92);
        color: #dfd4c3;
        cursor: pointer;
        flex-shrink: 0;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        touch-action: manipulation;
      }
      .pb-orient-close:hover,
      .pb-orient-close:active {
        border-color: #f0b254;
        color: #fff;
      }
    `;
    document.head.appendChild(style);
  }
}
