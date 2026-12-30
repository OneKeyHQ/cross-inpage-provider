import { EHostSecurityLevel } from '../type';

type ISide = 'left' | 'right';

const widgetId = 'onekey-floating-widget';
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const getIcon = () => document.getElementById(widgetId);
const getLogo = () => getIcon()?.querySelector<HTMLImageElement>('img[alt="OneKey Logo"]');
const getBadge = () => getIcon()?.querySelector<HTMLDivElement>('img[alt="OneKey Logo"] + div');

async function waitFor<T>(find: () => T | null | undefined): Promise<T> {
  for (let i = 0; i < 100; i += 1) {
    const found = find();
    if (found) {
      return found;
    }
    await wait(10);
  }
  throw new Error('It did not appear');
}

// Starts the icon the way the page script does, with the given answers of the wallet.
async function startIcon({
  level = EHostSecurityLevel.Security,
  side = 'right',
}: { level?: EHostSecurityLevel; side?: ISide } = {}) {
  const wallet = { isShow: true };
  const request = jest.fn(({ method }: { method: string }) =>
    Promise.resolve(
      method === 'wallet_isShowFloatingButton'
        ? { ...wallet, i18n: {}, settings: { position: { side, bottom: '30%' } } }
        : { securityInfo: { host: 'example.com', level } },
    ),
  );
  let notify: (params: { showFloatingIcon: boolean }) => void = () => undefined;
  Object.assign(window, {
    $onekey: {
      $private: {
        request,
        onNotifyFloatingIconChanged: (callback: typeof notify) => {
          notify = callback;
        },
      },
    },
  });
  // The module remembers that the icon is on the page, so every page needs its own copy.
  jest.resetModules();
  const { injectFloatingButton } = await import('../index');
  injectFloatingButton();
  const switchIcon = (showFloatingIcon: boolean) => {
    wallet.isShow = showFloatingIcon;
    notify({ showFloatingIcon });
  };
  return { request, switchIcon };
}

describe('floating button', () => {
  beforeEach(() => {
    document.documentElement.removeAttribute('dir');
    document.body.innerHTML = '';
  });

  describe.each<ISide>(['left', 'right'])('at the %s edge of the window', (side) => {
    it.each([EHostSecurityLevel.High, EHostSecurityLevel.Medium, EHostSecurityLevel.Security])(
      'shows the badge for the level "%s" inside the window',
      async (level) => {
        await startIcon({ level, side });
        const badge = await waitFor(getBadge);
        const frame = badge.parentElement;
        const box = getIcon()?.style;

        // jsdom has no layout. Check the visible end of the translated row and
        // the containing block used by the badge, including its outer edge.
        expect(box?.width).toBe('256px');
        expect(box?.transform).toBe(side === 'left' ? 'translateX(-216px)' : 'translateX(216px)');
        expect(frame?.parentElement?.style.flexDirection).toBe(
          side === 'left' ? 'row-reverse' : 'row',
        );
        expect(frame?.style.position).toBe('relative');
        expect(frame?.style.width).toBe('40px');
        expect(frame?.style.height).toBe('40px');
        expect(badge.style.position).toBe('absolute');
        expect(badge.style[side]).toBe('2px');
        expect(badge.style.bottom).toBe('2px');
        expect(badge.querySelector('svg')?.style.width).toBe('16px');
        expect(getLogo()?.style.width).toBe('26px');
        expect(getLogo()?.style[side]).toBe('2px');
      },
    );

    it('shows no badge for an unknown level', async () => {
      const { request } = await startIcon({ level: EHostSecurityLevel.Unknown, side });
      await waitFor(() =>
        request.mock.calls.some(([{ method }]) => method === 'wallet_detectRiskLevel'),
      );
      await wait(50);

      expect(getIcon()).not.toBeNull();
      expect(getLogo()?.style.width).toBe('24px');
      expect(getLogo()?.style[side]).toBe('');
      expect(getBadge()).toBeNull();
    });
  });

  it.each([
    { level: EHostSecurityLevel.High, color: '#DA333B' },
    { level: EHostSecurityLevel.Medium, color: '#BE6900' },
    { level: EHostSecurityLevel.Security, color: '#006B3B' },
  ])('keeps the $level icon legible under page-wide SVG rules', async ({ level, color }) => {
    const style = document.createElement('style');
    style.textContent = `
      svg circle { fill: currentColor; stroke: currentColor; }
      svg path { fill: currentColor; stroke: none; stroke-width: 0; }
    `;
    document.head.appendChild(style);

    const checkIcon = (icon: SVGSVGElement) => {
      const path = getComputedStyle(icon.querySelectorAll('path')[0]);
      if (level === EHostSecurityLevel.Security) {
        expect(path.fill).toBe(color);
        expect(path.stroke).toBe('none');
        return;
      }
      const [background, dot] = icon.querySelectorAll('circle');
      expect(getComputedStyle(background).fill).toBe(color);
      expect(getComputedStyle(background).stroke).toBe('none');
      expect(getComputedStyle(dot).fill).toBe('#fff');
      expect(getComputedStyle(dot).stroke).toBe('none');
      expect(path.fill).toBe('none');
      expect(path.stroke).toBe('#fff');
      expect(parseFloat(path.strokeWidth)).toBe(2);
    };

    try {
      await startIcon({ level });
      const badge = await waitFor(getBadge);
      checkIcon(await waitFor(() => badge.querySelector('svg')));
      badge.click();
      checkIcon(await waitFor(() => getIcon()?.querySelector<SVGSVGElement>('span + svg')));
    } finally {
      style.remove();
    }
  });

  it('keeps its own direction on a page that reads from right to left', async () => {
    document.documentElement.setAttribute('dir', 'rtl');

    await startIcon();

    expect((await waitFor(getIcon)).style.direction).toBe('ltr');
  });

  describe('on a page whose body starts late', () => {
    let body: HTMLElement;

    beforeEach(() => {
      body = document.body;
      body.remove();
    });

    const finishParsing = () => {
      document.documentElement.appendChild(body);
      document.dispatchEvent(new Event('readystatechange'));
    };

    it('appears once the page is parsed', async () => {
      await startIcon();
      await wait(50);
      expect(getIcon()).toBeNull();

      finishParsing();

      expect(await waitFor(getIcon)).toBeTruthy();
      expect(await waitFor(getBadge)).toBeTruthy();
    });

    it('appears only once when it is switched on again meanwhile', async () => {
      const { switchIcon } = await startIcon();
      switchIcon(true);

      finishParsing();

      await waitFor(getIcon);
      await wait(50);
      expect(document.querySelectorAll(`#${widgetId}`)).toHaveLength(1);
    });

    it('stays away when it is switched off meanwhile', async () => {
      const { switchIcon } = await startIcon();
      switchIcon(false);

      finishParsing();

      await wait(100);
      expect(getIcon()).toBeNull();
    });
  });
});
