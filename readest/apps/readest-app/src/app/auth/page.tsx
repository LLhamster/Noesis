'use client';

import clsx from 'clsx';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { IoArrowBack } from 'react-icons/io5';

import { useEnv } from '@/context/EnvContext';
import { useTheme } from '@/hooks/useTheme';
import { useThemeStore } from '@/store/themeStore';
import { useEnsureSettingsLoaded } from '@/hooks/useEnsureSettingsLoaded';
import { useTranslation } from '@/hooks/useTranslation';
import { useKeyDownActions } from '@/hooks/useKeyDownActions';
import { useTrafficLightStore } from '@/store/trafficLightStore';
import { getHorizontalInsetStyle } from '@/utils/insets';
import WindowButtons from '@/components/WindowButtons';
import AuthPanel from './components/AuthPanel';

export default function AuthPage() {
  const _ = useTranslation();
  const router = useRouter();
  const { appService } = useEnv();
  const { safeAreaInsets, isRoundedWindow, isIPhoneDuo } = useThemeStore();
  const { isTrafficLightVisible } = useTrafficLightStore();
  const [isMounted, setIsMounted] = useState(false);
  const headerRef = useRef<HTMLDivElement>(null);

  useTheme({ systemUIVisible: false });
  useEnsureSettingsLoaded();

  useEffect(() => {
    setIsMounted(true);
  }, []);

  const handleGoBack = () => {
    if (window.history.length > 1) {
      router.back();
    } else {
      router.push('/library');
    }
  };

  useKeyDownActions({
    onCancel: handleGoBack,
    enabled: !!appService?.isAndroidApp,
  });

  if (!isMounted) {
    return null;
  }

  return appService?.isDesktopApp || appService?.isMobileApp ? (
    <div className={clsx('bg-base-100 inset-0 flex h-screen w-full flex-col overflow-hidden')}>
      <div
        className={clsx(
          'bg-base-100 text-base-content relative flex h-full w-full flex-col items-center overflow-y-auto',
          appService?.isLinuxApp && 'window-border',
          isRoundedWindow && 'window-rounded',
        )}
        style={{
          paddingTop: `${safeAreaInsets?.top || 0}px`,
          ...getHorizontalInsetStyle(safeAreaInsets, isIPhoneDuo),
        }}
      >
        <div
          ref={headerRef}
          className={clsx(
            'fixed z-10 flex w-full items-center justify-between py-2 pe-6 ps-4',
            appService?.hasTrafficLight && 'pt-11',
          )}
          style={{
            top: `${safeAreaInsets?.top || 0}px`,
            ...(isIPhoneDuo
              ? {
                  left: 0,
                  paddingLeft: `${(safeAreaInsets?.left || 0) + 16}px`,
                  paddingRight: `${(safeAreaInsets?.right || 0) + 24}px`,
                }
              : {}),
          }}
        >
          <button
            aria-label={_('Go Back')}
            onClick={handleGoBack}
            className='btn btn-ghost h-12 min-h-12 w-12 p-0 sm:h-8 sm:min-h-8 sm:w-8'
          >
            <IoArrowBack className='text-base-content' />
          </button>

          {appService?.hasWindowBar && (
            <WindowButtons
              headerRef={headerRef}
              showMinimize={!isTrafficLightVisible}
              showMaximize={!isTrafficLightVisible}
              showClose={!isTrafficLightVisible}
              onClose={handleGoBack}
            />
          )}
        </div>
        <div
          className={clsx(
            'z-20 flex w-full flex-col items-center px-6 pb-12',
            appService?.hasTrafficLight ? 'mt-24' : 'mt-16',
          )}
        >
          <AuthPanel onSuccess={handleGoBack} />
        </div>
      </div>
    </div>
  ) : (
    <div className='bg-base-100 flex min-h-screen flex-col items-center overflow-y-auto px-6 pb-12 pt-20'>
      <button
        aria-label={_('Go Back')}
        onClick={handleGoBack}
        className='btn btn-ghost fixed start-6 top-6 h-8 min-h-8 w-8 p-0'
      >
        <IoArrowBack className='text-base-content' />
      </button>
      <AuthPanel onSuccess={handleGoBack} />
    </div>
  );
}
