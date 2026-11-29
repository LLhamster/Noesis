import { lazy, Suspense, useEffect, useState } from 'react';
import { useEnv } from '@/context/EnvContext';
import { useTranslation } from '@/hooks/useTranslation';
import { isWebAppPlatform } from '@/services/environment';
import { useSettingsStore } from '@/store/settingsStore';
import {
  MigrateDataWindow,
  setMigrateDataDirDialogVisible,
} from '@/app/library/components/MigrateDataWindow';
import type { BookStorageTarget } from '@/services/readingAssistant/library';
import GoogleDriveForm from './GoogleDriveForm';
import { SettingsRow } from '../primitives';

const CloudBookTransfers = lazy(() => import('./CloudBookTransfers'));

export default function ReadingAssistantStorage({
  target,
  disabled = false,
}: {
  target: BookStorageTarget;
  disabled?: boolean;
}) {
  const _ = useTranslation();
  const { appService } = useEnv();
  const { settings } = useSettingsStore();
  const [path, setPath] = useState('');
  const [pathError, setPathError] = useState(false);
  const [manageTransfers, setManageTransfers] = useState(false);
  const [manageDrive, setManageDrive] = useState(false);
  const [mountMigration, setMountMigration] = useState(false);

  useEffect(() => {
    let active = true;
    setPath('');
    setPathError(false);
    if (target === 'local' && appService) {
      void appService.resolveFilePath('', 'Books').then(
        (value) => {
          if (active) setPath(value);
        },
        () => {
          if (active) setPathError(true);
        },
      );
    }
    return () => {
      active = false;
    };
  }, [target, appService, settings.customRootDir]);

  useEffect(() => {
    if (mountMigration) setMigrateDataDirDialogVisible(true);
  }, [mountMigration]);

  const changeFolder = () => {
    // The library already hosts this dialog; reader settings need their own host.
    if (document.getElementById('migrate_data_dir_window')) {
      setMigrateDataDirDialogVisible(true);
    } else {
      setMountMigration(true);
    }
  };

  return (
    <fieldset disabled={disabled} className='min-w-0'>
      {target === 'local' ? (
        <SettingsRow label={_('Local book folder')} align='start'>
          <div className='flex min-w-0 max-w-[70%] flex-col items-end gap-2 py-3'>
            <span className='text-base-content/65 break-all text-end text-sm' dir='auto'>
              {isWebAppPlatform()
                ? _('Browser storage')
                : pathError
                  ? _('Could not read the book folder.')
                  : path || _('Loading...')}
            </span>
            {appService?.canCustomizeRootDir && (
              <button
                type='button'
                className='btn btn-outline btn-sm shrink-0'
                onClick={changeFolder}
              >
                {_('Change folder')}
              </button>
            )}
          </div>
        </SettingsRow>
      ) : (
        <>
          <SettingsRow label={_('Google Drive account')}>
            <div className='flex min-w-0 max-w-[70%] flex-col items-end gap-2 py-3'>
              <span className='text-base-content/65 break-all text-end text-sm' dir='auto'>
                {settings.googleDrive?.accountLabel || _('Not connected')}
              </span>
              <button
                type='button'
                className='btn btn-outline btn-sm shrink-0'
                aria-expanded={manageDrive}
                onClick={() => setManageDrive((value) => !value)}
              >
                {_('Manage Google Drive')}
              </button>
            </div>
          </SettingsRow>
          <SettingsRow label={_('Google Drive book folder')} description='/Readest/books' />
          {manageDrive && (
            <div className='px-4 py-3'>
              <p className='mb-3 text-sm'>
                {_(
                  'Google Drive stores book files. Reading progress and annotations are saved to your backend account. Disconnect and reconnect to change the Google account.',
                )}
              </p>
              <GoogleDriveForm accountOnly />
            </div>
          )}
        </>
      )}
      <SettingsRow label={_('Book transfers')}>
        <button
          type='button'
          className='btn btn-outline btn-sm'
          aria-expanded={manageTransfers}
          onClick={() => setManageTransfers((value) => !value)}
        >
          {_('Manage transfers')}
        </button>
      </SettingsRow>
      {manageTransfers && (
        <Suspense fallback={<p className='px-4 py-2 text-sm'>{_('Loading...')}</p>}>
          <CloudBookTransfers key={target} target={target} />
        </Suspense>
      )}
      {mountMigration && <MigrateDataWindow />}
    </fieldset>
  );
}
