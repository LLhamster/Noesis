'use client';

import clsx from 'clsx';
import { useState, useEffect } from 'react';
import { useSearchParams } from 'next/navigation';
import { useAppRouter } from '@/hooks/useAppRouter';
import { useEnv } from '@/context/EnvContext';
import { useAuth } from '@/context/AuthContext';
import { getReadingAssistantSession } from '@/services/readingAssistant/client';
import { useTheme } from '@/hooks/useTheme';
import { useThemeStore } from '@/store/themeStore';
import { useTranslation } from '@/hooks/useTranslation';
import { navigateBackFromProfile } from '@/utils/nav';
import { Toast } from '@/components/Toast';
import ProfileHeader from './components/Header';
import { SyncPassphraseSection } from './components/SyncPassphraseSection';
import { SyncCategoriesSection } from './components/SyncCategoriesSection';

const ProfilePage = () => {
  const _ = useTranslation();
  const router = useAppRouter();
  const { appService } = useEnv();
  const { token, user, isAdmin, logout } = useAuth();
  const raSession = getReadingAssistantSession();
  const { safeAreaInsets, isRoundedWindow } = useThemeStore();

  const searchParams = useSearchParams();
  const [showSyncManager, setShowSyncManager] = useState(
    () => searchParams?.get('section') === 'sync',
  );
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (!mounted) return;
    if (user && token && appService) return;

    const timer = setTimeout(() => {
      const redirect = searchParams?.get('redirect') || '/library';
      router.push(`/auth?redirect=${encodeURIComponent(redirect)}`);
    }, 1000);

    return () => clearTimeout(timer);
  }, [mounted, user, token, appService, router, searchParams]);

  useTheme({ systemUIVisible: false });

  const handleGoBack = () => {
    if (showSyncManager) {
      setShowSyncManager(false);
    } else {
      navigateBackFromProfile(router, searchParams?.get('redirect'));
    }
  };

  if (!mounted) {
    return null;
  }

  if (!user || !token || !appService) {
    return (
      <div className='mx-auto max-w-4xl px-4 py-8'>
        <div className='overflow-hidden rounded-lg shadow-md'>
          <div className='flex min-h-[300px] items-center justify-center p-6'>
            <div className='text-base-content animate-pulse'>{_('Loading profile...')}</div>
          </div>
        </div>
      </div>
    );
  }

  const userFullName = user?.user_metadata?.['full_name'] || '-';

  return (
    <div
      className={clsx(
        'bg-base-100 full-height inset-0 select-none overflow-hidden',
        appService?.hasRoundedWindow && isRoundedWindow && 'window-border rounded-window',
      )}
    >
      <div
        className={clsx('flex h-full w-full flex-col items-center overflow-y-auto')}
        style={{
          paddingTop: `${safeAreaInsets?.top || 0}px`,
        }}
      >
        <ProfileHeader onGoBack={handleGoBack} />
        <div className='w-full min-w-60 max-w-4xl py-10'>
          <div className='sm:bg-base-200 overflow-hidden rounded-lg sm:p-6 sm:shadow-md'>
            <div className='flex flex-col gap-y-6 px-6'>
              <div className='flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between'>
                <div>
                  <div className='flex items-center gap-2'>
                    <h2 className='text-xl font-semibold'>{raSession?.username || userFullName}</h2>
                    <span className='badge badge-outline eink-bordered text-xs'>
                      {isAdmin ? _('Admin') : _('User')}
                    </span>
                  </div>
                  {raSession?.serverUrl && (
                    <p className='text-base-content/70 mt-1 text-sm'>
                      {_('Server URL')}: {raSession.serverUrl}
                    </p>
                  )}
                </div>
                <button
                  type='button'
                  onClick={() => {
                    logout();
                    router.push('/library');
                  }}
                  className='btn btn-outline btn-sm eink-bordered'
                >
                  {_('Sign Out')}
                </button>
              </div>

              {showSyncManager && (
                <div className='flex flex-col gap-y-8'>
                  <SyncCategoriesSection />
                  <SyncPassphraseSection />
                </div>
              )}
            </div>
          </div>
        </div>
        <Toast />
      </div>
    </div>
  );
};

export default ProfilePage;
