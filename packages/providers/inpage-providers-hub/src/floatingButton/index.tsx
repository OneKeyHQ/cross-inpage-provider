import { render } from 'preact';
import { useEffect, useMemo, useCallback, useRef, useState } from 'preact/hooks';
import { IHostSecurity, EHostSecurityLevel } from './type';
import { HighRisk, VerifiedIcon, Logo, MediumRisk, Image } from './images';
import { throttle } from 'lodash';

let isInjected = false;
interface i18nText {
  title: string;
  description: string;
  continueMessage: string;
  continueLink: string;
  addToWhiteListLink: string;
  sourceMessage: string;
  fetchingDAppInfo: string;
  dappListedBy: string;
  riskDetection: string;
  maliciousDappWarningSourceMessage: string;
  verifiedSite: string;
  unknown: string;
  maliciousSiteWarning: string;
  suspectedMaliciousBehavior: string;
  lastVerifiedAt: string;
  disable: string;
  hideOnThisSite: string;
  canBeReEnabledInSettings: string;
}

let i18n: i18nText = {} as i18nText;

export interface IFloatingIconSettings {
  position: {
    side: 'left' | 'right';
    bottom: string;
  };
}

let defaultSettings: IFloatingIconSettings = {
  position: {
    side: 'right',
    bottom: '30%',
  }
}

const logoStyle = {
  width: '24px',
  height: '24px',
};

const textStyle = {
  color: 'rgba(0, 0, 0, 0.61)',
  fontSize: '14px',
  marginLeft: '8px',
};

const containerId = 'onekey-floating-widget';

const riskIconStyle = { width: 16, height: 16, flexShrink: 0 };

const SECURITY_INFO: Record<Exclude<EHostSecurityLevel, EHostSecurityLevel.Unknown>, { titleId: string; icon: any }> = {
  [EHostSecurityLevel.Security]: {
    titleId: 'verifiedSite',
    icon: <VerifiedIcon style={riskIconStyle} />,
  },
  [EHostSecurityLevel.High]: {
    titleId: 'maliciousSiteWarning',
    icon: <HighRisk style={riskIconStyle} />,
  },
  [EHostSecurityLevel.Medium]: {
    titleId: 'suspectedMaliciousBehavior',
    icon: <MediumRisk style={riskIconStyle} />,
  },
};

const removeIcon = () => {
  document.getElementById(containerId)?.remove();
  isInjected = false;
}

const useOutsideClick = (ref: { current?: HTMLDivElement | null }, callback: () => void) => {
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as HTMLElement)) {
        callback();
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [callback, ref]);
};
function CloseDialog({ onClose, side }: { onClose: () => void; side: 'left' | 'right' }) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useOutsideClick(dialogRef, onClose);
  const handleDisable = useCallback(() => {
    void (
      window.$onekey as {
        $private: {
          request: (arg: { method: string }) => Promise<void>;
        };
      }
    ).$private.request({
      method: 'wallet_disableFloatingButton',
    });
    removeIcon();
  }, [])
  const handleHideOnSite = useCallback(() => {
    void (
      window.$onekey as {
        $private: {
          request: (arg: { method: string; params: { url: string } }) => Promise<void>;
        };
      }
    ).$private.request({
      method: 'wallet_hideFloatingButtonOnSite',
      params: { url: window.location.origin },
    });
    removeIcon();
  }, [])
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '8px',
        padding: '12px',
        position: 'absolute',
        [side]: '100%',
        background: '#fff',
        top: '40px',
        width: '196px',
        borderRadius: '12px',
        boxShadow:
          '0px 0px 0px 1px rgba(0, 0, 0, 0.05),0 20px 25px -5px rgb(0 0 0 / 0.1), 0 8px 10px -6px rgb(0 0 0 / 0.1)',
        color: 'rgba(0, 0, 0, 1)',
        fontSize: '12px',
        lineHeight: '16px',
      }}
      ref={dialogRef}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          cursor: 'pointer',
          gap: '8px',
        }}
        onClick={handleHideOnSite}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
          <path
            fill-rule="evenodd"
            clip-rule="evenodd"
            d="M2.29312 2.2929C2.68364 1.90237 3.31681 1.90237 3.70734 2.29289L7.35069 5.9362L21.7073 20.2929C22.0979 20.6834 22.0979 21.3166 21.7073 21.7071C21.3168 22.0976 20.6836 22.0976 20.2931 21.7071L17.2031 18.617C14.684 20.0216 11.8704 20.363 9.19337 19.6107C6.27083 18.7893 3.59188 16.6894 1.6441 13.4178C1.12514 12.5461 1.12292 11.4579 1.64298 10.5841C2.63083 8.92441 3.8063 7.56606 5.10844 6.52239L2.29313 3.70711C1.9026 3.31659 1.9026 2.68342 2.29312 2.2929ZM6.53283 7.94678L7.41812 8.8321L8.5542 9.96818C8.20253 10.5636 8.00023 11.2586 8.00023 12C8.00023 14.2091 9.79109 16 12.0002 16C12.7416 16 13.4366 15.7977 14.0321 15.446L15.7203 17.1343C13.7862 18.0642 11.7083 18.24 9.73447 17.6852C7.37839 17.0231 5.08952 15.2953 3.36259 12.3947C3.21773 12.1514 3.21796 11.8483 3.36159 11.607C4.28389 10.0575 5.36713 8.84257 6.53283 7.94678ZM12.5184 13.9324L10.0678 11.4818C10.0237 11.647 10.0002 11.8207 10.0002 12C10.0002 13.1046 10.8957 14 12.0002 14C12.1796 14 12.3532 13.9765 12.5184 13.9324ZM20.6388 11.6068C18.1001 7.34166 14.3527 5.6013 10.8782 6.07652C10.331 6.15137 9.82679 5.76845 9.75195 5.22126C9.67711 4.67407 10.06 4.16981 10.6072 4.09497C15.0162 3.49193 19.4849 5.75792 22.3574 10.5838C22.8767 11.4564 22.8771 12.5429 22.3576 13.4157C21.9613 14.0815 21.535 14.6987 21.0823 15.2666C20.738 15.6985 20.1088 15.7695 19.677 15.4253C19.2451 15.081 19.1741 14.4519 19.5183 14.02C19.9123 13.5257 20.2873 12.9836 20.6389 12.3928C20.7831 12.1507 20.7831 11.8493 20.6388 11.6068Z"
            fill="rgba(0, 0, 0, 0.61)"
          />
        </svg>
        <div>{i18n.hideOnThisSite}</div>
      </div>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          cursor: 'pointer',
          gap: '8px',
        }}
        onClick={handleDisable}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
          <path
            fill-rule="evenodd"
            clip-rule="evenodd"
            d="M12 4C7.58172 4 4 7.58172 4 12C4 13.8491 4.62644 15.5506 5.68009 16.9057L16.9057 5.68009C15.5506 4.62644 13.8491 4 12 4ZM18.3199 7.0943L7.0943 18.3199C8.44939 19.3736 10.1509 20 12 20C16.4183 20 20 16.4183 20 12C20 10.1509 19.3736 8.44939 18.3199 7.0943ZM2 12C2 6.47715 6.47715 2 12 2C14.7611 2 17.2625 3.12038 19.0711 4.92893C20.8796 6.73748 22 9.23885 22 12C22 17.5228 17.5228 22 12 22C9.23885 22 6.73748 20.8796 4.92893 19.0711C3.12038 17.2625 2 14.7611 2 12Z"
            fill="rgba(0, 0, 0, 0.61)"
          />
        </svg>

        <div>
          <div>{i18n.disable}</div>
          <div
            style={{
              color: 'rgba(0, 0, 0, 0.61)',
              fontSize: '12px',
              lineHeight: '16px',
            }}
          >
            {i18n.canBeReEnabledInSettings}
          </div>
        </div>
      </div>
    </div>
  );
}

function IconButton({
  isExpanded,
  onClick,
  dataLoaded,
  isShowCloseDialog,
  isDragging,
  showCloseDialog,
  side,
  riskLevel,
}: {
  isExpanded: boolean;
  isShowCloseDialog: boolean;
  onClick: () => void;
  dataLoaded: boolean;
  showCloseDialog: () => void;
  isDragging: boolean;
  side: 'left' | 'right';
  riskLevel?: EHostSecurityLevel;
}) {
  const [showCloseButton, setIsShowCloseButton] = useState(false);
  const hasBadge = riskLevel && riskLevel !== EHostSecurityLevel.Unknown;
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        position: 'relative',
        cursor: 'pointer',
        flexDirection: side === 'left' ? 'row-reverse' : 'row',
      }}
      onMouseEnter={() => {
        if (isDragging || isExpanded || isShowCloseDialog) {
          return;
        }
        setIsShowCloseButton(true);
      }}
      onMouseLeave={() => setIsShowCloseButton(false)}
      onClick={() => {
        if (isDragging || isShowCloseDialog) {
          return;
        }
        setIsShowCloseButton(false);
        onClick();
      }}
    >
      {/* Anchor the badge to the visible button, even when the rest of the row is offscreen. */}
      <div
        style={{
          position: 'relative',
          display: 'flex',
          flexShrink: 0,
          alignItems: 'center',
          justifyContent: 'center',
          width: '40px',
          height: '40px',
        }}
      >
        <Logo
          style={
            hasBadge
              ? { position: 'relative', width: '26px', height: '26px', [side]: '2px', bottom: '2px' }
              : logoStyle
          }
        />
        {hasBadge ? (
          <div
            style={{
              position: 'absolute',
              display: 'flex',
              [side]: '2px',
              bottom: '2px',
              background: '#fff',
              borderRadius: '50%',
              boxShadow: '0 0 0 2px #fff',
            }}
          >
            {SECURITY_INFO[riskLevel].icon}
          </div>
        ) : null}
      </div>
      {!dataLoaded && <span style={textStyle}>{isExpanded ? i18n.fetchingDAppInfo : ''}</span>}
      {
        isDragging ? null : (
          <div
            style={{
              display: 'flex',
              padding: 0,
              position: 'absolute',
              [side === 'left' ? 'right' : 'left']: '-6px',
              bottom: '-10px',
              transition: 'all 150ms cubic-bezier(0.4, 0, 0.2, 1)',
              opacity: showCloseButton ? 1 : 0,
              borderRadius: '9999px',
              backgroundColor: '#fff',
              border: '1px solid rgba(0, 0, 0, 0.1)',
            }}
            onClick={(event) => {
              event.stopPropagation();
              setIsShowCloseButton(false);
              showCloseDialog();
            }}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
              <path
                fill-rule="evenodd"
                clip-rule="evenodd"
                d="M7.29289 7.29289C7.68342 6.90237 8.31658 6.90237 8.70711 7.29289L12 10.5858L15.2929 7.29289C15.6834 6.90237 16.3166 6.90237 16.7071 7.29289C17.0976 7.68342 17.0976 8.31658 16.7071 8.70711L13.4142 12L16.7071 15.2929C17.0976 15.6834 17.0976 16.3166 16.7071 16.7071C16.3166 17.0976 15.6834 17.0976 15.2929 16.7071L12 13.4142L8.70711 16.7071C8.31658 17.0976 7.68342 17.0976 7.29289 16.7071C6.90237 16.3166 6.90237 15.6834 7.29289 15.2929L10.5858 12L7.29289 8.70711C6.90237 8.31658 6.90237 7.68342 7.29289 7.29289Z"
                fill="rgba(0, 0, 0, 0.61)"
              />
            </svg>
          </div>
        )
      }
    </div>
  );
}

function SecurityInfoRow({ title, children }: { title: string; children: any }) {
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
      }}
    >
      <span
        style={{
          color: 'rgba(0, 0, 0, 0.61)',
          fontSize: '12px',
          lineHeight: '16px',
        }}
      >
        {title}
      </span>
      {children}
    </div>
  );
}

function SecurityRiskDetectionRow({ securityInfo }: { securityInfo: IHostSecurity }) {
  const { securityElement, securityStatus } = useMemo(() => {
    if (securityInfo.level === EHostSecurityLevel.Unknown) {
      return {
        securityStatus: EHostSecurityLevel.Unknown,
        securityElement: (
          <span
            style={{
              color: 'rgba(0, 0, 0, 0.88)',
              fontWeight: '500',
              fontSize: '12px',
              lineHeight: '16px',
            }}
          >
            {i18n.unknown}
          </span>
        ),
      }
    }

    const securityInfoItem = securityInfo?.level ? SECURITY_INFO[securityInfo.level] as unknown as {
      titleId: string;
      icon: string;
    } : undefined
    return {
      securityStatus: securityInfo.level,
      securityElement: (
        <>
          <span
            style={{
              color: 'rgba(0, 0, 0, 0.88)',
              fontWeight: '500',
              fontSize: '12px',
              lineHeight: '16px',
            }}
          >
            {securityInfoItem ? i18n[securityInfoItem.titleId as keyof typeof i18n] : i18n.unknown}
          </span>
          {securityInfoItem ? securityInfoItem.icon : null}
        </>
      )
    }
  }, [securityInfo]);
  return (
    <SecurityInfoRow title={i18n.riskDetection}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '3.2px',
        }}
      >
        {securityElement}
      </div>
    </SecurityInfoRow>
  );
}

function SecurityInfo({
  securityInfo,
  onClose,
}: {
  securityInfo: IHostSecurity;
  onClose: () => void;
}) {
  const viewRef = useRef<HTMLDivElement | null>(null);
  useOutsideClick(viewRef, onClose);
  return (
    <div
      ref={viewRef}
      style={{
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        <div
          style={{
            padding: '8px',
            display: 'flex',
            alignItems: 'center',
            flexDirection: 'row',
            justifyContent: 'space-between',
            borderBottom: '1px solid rgba(0, 0, 0, 0.05)',
          }}
        >
          <div
            style={{
              display: 'flex',
              flexDirection: 'row',
              alignItems: 'center',
              gap: '8px',
              color: 'rgba(0, 0, 0, 0.88)',
              fontSize: '14px',
              fontWeight: '500',
              overflow: 'hidden',
            }}
          >
            {securityInfo?.dapp?.logo ? (
              <Image
                src={securityInfo?.dapp?.logo}
                style={{
                  height: '24px',
                  width: '24px',
                  borderRadius: '8px',
                }}
              />
            ) : (
              <div
                style={{
                  height: '16px',
                  width: '16px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center'
                }}
              >
                <svg width="16" height="16" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg">
                  <path fill-rule="evenodd" clip-rule="evenodd" d="M10 2C5.58172 2 2 5.58172 2 10C2 14.4183 5.58172 18 10 18C14.4183 18 18 14.4183 18 10C18 5.58172 14.4183 2 10 2ZM0 10C0 4.47715 4.47715 0 10 0C15.5228 0 20 4.47715 20 10C20 15.5228 15.5228 20 10 20C4.47715 20 0 15.5228 0 10Z" fill="black" fill-opacity="0.447" />
                  <path fill-rule="evenodd" clip-rule="evenodd" d="M10 7C9.62267 7 9.29263 7.2086 9.12147 7.52152C8.85645 8.00606 8.24881 8.18401 7.76426 7.91899C7.27972 7.65396 7.10177 7.04632 7.36679 6.56178C7.87463 5.63331 8.86263 5 10 5C11.5147 5 12.5669 6.00643 12.8664 7.189C13.1676 8.37786 12.7101 9.76299 11.3416 10.4472C11.1323 10.5519 11 10.7659 11 11C11 11.5523 10.5523 12 10 12C9.44772 12 9 11.5523 9 11C9 10.0084 9.56027 9.10183 10.4472 8.65836C10.902 8.43099 11.0188 8.03973 10.9277 7.6801C10.835 7.31417 10.5283 7 10 7Z" fill="black" fill-opacity="0.447" />
                  <path d="M11 14C11 14.5523 10.5523 15 10 15C9.44772 15 9 14.5523 9 14C9 13.4477 9.44772 13 10 13C10.5523 13 11 13.4477 11 14Z" fill="black" fill-opacity="0.447" />
                </svg>
              </div>
            )}
            <span
              style={{
                width: '100%',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                color: 'rgba(0, 0, 0, 0.88)',
              }}
            >
              {securityInfo?.dapp?.name || securityInfo?.host}
            </span>
          </div>
          <div
            style={{
              display: 'flex',
              width: '24',
              height: '24',
              cursor: 'pointer',
            }}
            onClick={onClose}
          >
            <svg width="24" height="24" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
              <path
                fillRule="evenodd"
                clipRule="evenodd"
                d="M7.29289 7.29289C7.68342 6.90237 8.31658 6.90237 8.70711 7.29289L12 10.5858L15.2929 7.29289C15.6834 6.90237 16.3166 6.90237 16.7071 7.29289C17.0976 7.68342 17.0976 8.31658 16.7071 8.70711L13.4142 12L16.7071 15.2929C17.0976 15.6834 17.0976 16.3166 16.7071 16.7071C16.3166 17.0976 15.6834 17.0976 15.2929 16.7071L12 13.4142L8.70711 16.7071C8.31658 17.0976 7.68342 17.0976 7.29289 16.7071C6.90237 16.3166 6.90237 15.6834 7.29289 15.2929L10.5858 12L7.29289 8.70711C6.90237 8.31658 6.90237 7.68342 7.29289 7.29289Z"
                fill="rgba(0, 0, 0, 0.61)"
              />
            </svg>
          </div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', padding: '12px 8px', gap: '12px' }}>
          {securityInfo?.dapp?.origins.length ? (
            <SecurityInfoRow title={i18n.dappListedBy}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '2px',
                }}
              >
                {securityInfo?.dapp?.origins.map((item) => (
                  <Image
                    src={item.logo}
                    style={{
                      border: '1px solid rgba(0, 0, 0, 0.1)',
                      borderRadius: '9999px',
                      width: '16px',
                      height: '16px',
                    }}
                  />
                ))}
              </div>
            </SecurityInfoRow>
          ) : null}
          <SecurityRiskDetectionRow securityInfo={securityInfo} />
          {securityInfo?.dapp?.origins.length ? (
            <SecurityInfoRow title={i18n.lastVerifiedAt}>
              <span
                style={{
                  fontWeight: '500',
                  fontSize: '12px',
                  lineHeight: '16px',
                  color: 'rgba(0, 0, 0, 0.88)',
                }}
              >
                {securityInfo.updatedAt}
              </span>
            </SecurityInfoRow>
          ) : null}
        </div>
      </div>
      <div
        style={{
          display: 'flex',
          gap: '8px',
          padding: '12px 8px',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: '#F9F9F9',
          borderBottomLeftRadius: '12px',
          borderBottomRightRadius: '12px',
          borderTop: '1px solid rgba(0, 0, 0, 0.05)',
        }}
      >
        <span
          style={{
            flex: 1,
            color: 'rgba(0, 0, 0, 0.61)',
            fontWeight: '400',
            fontSize: '12px',
            lineHeight: '16px',
          }}
        >
          {i18n.maliciousDappWarningSourceMessage}
        </span>
        <Logo
          style={{
            width: '14px',
            height: '14px',
          }}
        />
        <span
          style={{
            color: 'rgba(0, 0, 0, 0.88)',
            fontWeight: '500',
            fontSize: '12px',
            lineHeight: '16px',
          }}
        >
          OneKey
        </span>
      </div>
    </div>
  );
}

const savePosition = (params: {
  side: 'left' | 'right';
  bottom: string;
}) => {
  void (
    window.$onekey as {
      $private: {
        request: (
          arg: { method: string; params: IFloatingIconSettings }
        ) => Promise<void>
      }
    }
  ).$private.request({
    method: 'wallet_saveFloatingIconSettings',
    params: {
      position: params
    },
  });
};

function App() {
  const [isExpanded, setIsExpanded] = useState(false);
  const [showSecurityInfo, setIsShowSecurityInfo] = useState(false);
  const [securityInfo, setSecurityInfo] = useState<IHostSecurity | null>(null);
  const [showCloseDialog, setIsShowCloseDialog] = useState(false);
  const [settings, setSettings] = useState<IFloatingIconSettings>(defaultSettings);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const containerPositionRef = useRef({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const isDraggingRef = useRef(isDragging)
  isDraggingRef.current = isDragging
  const isDraggingTimerIdRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleShowCloseDialog = useCallback(() => {
    setIsShowCloseDialog(true);
  }, []);


  const fetchSecurityInfo = useCallback(async () => {
    if (!securityInfo) {
      const result = await (window.$onekey as {
        $private: {
          request: (arg: {
            method: string;
            params: { url: string };
          }) => Promise<{ securityInfo: IHostSecurity }>;
        };
      }).$private.request({
        method: 'wallet_detectRiskLevel',
        params: { url: window.location.origin },
      });
      setSecurityInfo(result.securityInfo);
    }
  }, [securityInfo]);

  useEffect(() => {
    void fetchSecurityInfo()
  }, [fetchSecurityInfo]);

  const handleClick = useCallback(async () => {
    if (!isDraggingRef.current) {
      setIsExpanded((prev) => !prev);
      setIsShowSecurityInfo(true);
      await fetchSecurityInfo()
    }
  }, [fetchSecurityInfo]);

  const handleMouseDown = useCallback((e: MouseEvent) => {
    if (isExpanded) {
      return;
    }
    isDraggingTimerIdRef.current = setTimeout(() => {
      setIsDragging(true);
      isDraggingRef.current = true;
      const newX = e.clientX - 20;
      const newY = e.clientY - 20;
      if (containerRef.current) {
        containerRef.current.style.left = `${newX}px`;
        containerRef.current.style.top = `${newY}px`;
        containerRef.current.style.right = 'auto';
        containerRef.current.style.bottom = 'auto';
        containerPositionRef.current = {
          x: newX,
          y: newY,
        }
      }
    }, 200)
  }, [isExpanded]);

  const handleMouseMove = useCallback(
    throttle((e: MouseEvent) => {
      if (isDraggingRef.current) {
        const newX = Math.min(Math.max(e.clientX - 20, 0), window.innerWidth - 40);
        const newY = Math.min(Math.max(e.clientY - 20, 60), window.innerHeight - 60);
        containerPositionRef.current = {
          x: newX,
          y: newY,
        }
        if (containerRef.current) {
          containerRef.current.style.left = `${newX}px`;
          containerRef.current.style.top = `${newY}px`;
          containerRef.current.style.right = 'auto';
          containerRef.current.style.bottom = 'auto';
        }
      }
    }, 16),
    []
  );

  const handleMouseUp = useCallback(() => {
    if (isDraggingTimerIdRef.current) {
      clearTimeout(isDraggingTimerIdRef.current)
    }
    if (isDraggingRef.current) {
      isDraggingRef.current = false
      setTimeout(() => {
        setIsDragging(false);
      }, 50)
      const {
        x, y
      } = containerPositionRef.current
      const halfWidth = window.innerWidth / 2;
      const side = x < halfWidth ? 'left' : 'right';
      const bottomNumber = 100 - y / window.innerHeight * 100
      const bottom = `${(bottomNumber).toFixed(4)}%`;

      const resetPosition = () => {
        if (containerRef.current) {
          containerRef.current.style.left = side === 'left' ? '0px' : 'auto';
          containerRef.current.style.right = side === 'right' ? '0px' : 'auto';
          containerRef.current.style.top = bottomNumber > 50 ? `${100 - bottomNumber}%` : 'auto';
          containerRef.current.style.bottom = bottomNumber > 50 ? 'auto' : bottom;
        }
      }

      setTimeout(() => {
        resetPosition()
      }, 20)
      setSettings(prev => ({
        ...prev,
        position: {
          bottom,
          side,
        },
      }))
      savePosition({
        side,
        bottom,
      })

      // Provide a fallback correction for the misalignment of the floating icon.
      setTimeout(() => {
        resetPosition()
      }, 800)
    }
  }, []);

  useEffect(() => {
    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };
  }, [handleMouseMove, handleMouseUp]);

  const { side, bottom } = settings.position
  const bottomNumber = Number.parseFloat(bottom)
  return (
    <div
      id={containerId}
      ref={containerRef}
      style={{
        position: 'fixed',
        // On a page that reads from right to left the logo would be at the end outside the window.
        direction: 'ltr',
        zIndex: 999_999,
        top: bottomNumber > 50 ? `${100 - bottomNumber}%` : 'auto',
        bottom: bottomNumber > 50 ? 'auto' : bottom,
        userSelect: 'none',
        left: isDragging ? "auto" : side === 'left' ? '0px' : 'auto',
        right: isDragging ? "auto" : side === 'right' ? '0px' : 'auto',
        width: isDragging ? '40px' : '256px',
        background: '#fff',
        borderRadius: isDragging ? '100%' : isExpanded ? '12px' : '18px',
        transition: isDragging ? 'none' : 'all 150ms cubic-bezier(0.4, 0, 0.2, 1)',
        boxShadow: isExpanded
          ? '0px 0px 0px 1px rgba(0, 0, 0, 0.05), 0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1)'
          : '0 0 0 1px rgba(0, 0, 0, 0.08), 0 2px 4px rgba(0, 0, 0, 0.06), 0 6px 16px rgba(0, 0, 0, 0.09)',
        transform: isDragging ? "unset" : (isExpanded ?
          `translateX(${side === 'right' ? '-20px' : '20px'})` :
          `translateX(${side === 'right' ? '216px' : '-216px'})`),
        fontFamily:
          '-apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif, "Apple Color Emoji", "Segoe UI Emoji", "Segoe UI Symbol", "Noto Color Emoji"',
        WebkitTextSizeAdjust: '100%',
        fontSmooth: 'antialiased',
        cursor: isDragging ? 'grabbing' : (isExpanded ? 'default' : 'grab'),
      }}
      onMouseDown={handleMouseDown}
    >
      {showSecurityInfo && securityInfo ? (
        <SecurityInfo
          securityInfo={securityInfo}
          onClose={() => {
            setIsExpanded(false);
            setIsShowSecurityInfo(false);
          }}
        />
      ) : (
        <IconButton
          onClick={handleClick}
          side={side}
          isExpanded={isExpanded}
          isShowCloseDialog={showCloseDialog}
          isDragging={isDragging}
          showCloseDialog={handleShowCloseDialog}
          dataLoaded={!!securityInfo}
          riskLevel={securityInfo?.level}
        />
      )}
      {!isExpanded && showCloseDialog && (
        <CloseDialog
          side={side}
          onClose={() => {
            setIsShowCloseDialog(false);
          }}
        />
      )}
    </div>
  );
}

// The body can start later than this script, for example behind a slow script in the head.
// The document changes its state when all of it is parsed, so the icon goes to the end of the body.
const waitForBody = () =>
  new Promise<void>((resolve) => {
    if (document.body) {
      resolve();
      return;
    }
    document.addEventListener('readystatechange', () => resolve(), { once: true });
  });

async function injectIcon() {
  await waitForBody();
  const { isShow, i18n: i18nResponse, settings } = await (
    window.$onekey as {
      $private: {
        request: (
          arg: { method: string; params: { url: string } }
        ) => Promise<{
          isShow: boolean,
          settings: IFloatingIconSettings,
          i18n: i18nText
        }>
      }
    }
  ).$private.request({
    method: 'wallet_isShowFloatingButton',
    params: { url: window.location.origin },
  });
  i18n = i18nResponse;
  if (!isShow) {
    return;
  }

  if (isInjected) {
    return;
  }

  if (!document.body) {
    return;
  }
  if (settings) {
    defaultSettings = {
      ...defaultSettings,
      ...settings,
    };
  }
  isInjected = true;
  const div = document.createElement('div');
  document.body.appendChild(div);
  render(<App />, document.body, div);
}

export function injectFloatingButton() {
  // Check if the current window is an iframe
  if (window.top !== window.self) {
    return
  }
  (window.$onekey as {
    $private: {
      onNotifyFloatingIconChanged: (
        arg: ((params: { showFloatingIcon: boolean }) => void)
      ) => void
    }
  }).$private.onNotifyFloatingIconChanged(({ showFloatingIcon }: { showFloatingIcon: boolean }) => {
    if (showFloatingIcon) {
      void injectIcon();
    } else {
      removeIcon();
    }
  });
  void injectIcon();
}
