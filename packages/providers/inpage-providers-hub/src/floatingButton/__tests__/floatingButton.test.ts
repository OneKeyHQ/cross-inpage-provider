import { EHostSecurityLevel } from '../type';

type ISide = 'left' | 'right';

const widgetId = 'onekey-floating-widget';
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const getIcon = () => document.getElementById(widgetId);
const getBadge = () =>
  Array.from(getIcon()?.querySelectorAll('div') ?? []).find(
    ({ style }) => style.width === '18px' && style.height === '18px',
  );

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

// jsdom has no layout, so this adds up the styles. The box of the icon is wider than the
// part of it that is inside the window, and only that part can be seen.
function getMarkInWindow(side: ISide) {
  const box = getIcon()?.style;
  const badge = getBadge()?.style;
  if (!box || !badge) {
    throw new Error('The icon has no badge');
  }
  const boxWidth = parseFloat(box.width);
  const moved = parseFloat(/translateX\((-?[\d.]+)px\)/.exec(box.transform)?.[1] ?? '');
  const badgeWidth = parseFloat(badge.width);
  const markWidth = 16;
  const badgeLeft = badge.left
    ? parseFloat(badge.left)
    : boxWidth - parseFloat(badge.right) - badgeWidth;
  const markLeft =
    badge.justifyContent === 'flex-end' ? badgeLeft + badgeWidth - markWidth : badgeLeft;
  const visible = boxWidth - Math.abs(moved);
  return {
    visible,
    fromWindowEdge: side === 'left' ? markLeft + moved : visible - markLeft - markWidth,
  };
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
        await waitFor(getBadge);

        expect(getMarkInWindow(side)).toEqual({ visible: 40, fromWindowEdge: 0 });
      },
    );

    it('shows no badge for an unknown level', async () => {
      const { request } = await startIcon({ level: EHostSecurityLevel.Unknown, side });
      await waitFor(() =>
        request.mock.calls.some(([{ method }]) => method === 'wallet_detectRiskLevel'),
      );
      await wait(50);

      expect(getIcon()).not.toBeNull();
      expect(getBadge()).toBeUndefined();
    });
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
