'use client';

import clsx from 'clsx';
import React, { useEffect, useState } from 'react';
import {
  MdCheck,
  MdClose,
  MdCreateNewFolder,
  MdFolder,
  MdHome,
} from 'react-icons/md';
import { useKeyDownActions } from '@/hooks/useKeyDownActions';
import { usePersonalShelfStore } from '@/store/personalShelfStore';

interface PersonalFolderPickerModalProps {
  isOpen: boolean;
  title: string;
  subtitle?: string;
  currentFolderId: number | null;
  confirmLabel?: string;
  onSelect: (folderId: number | null) => Promise<void> | void;
  onClose: () => void;
}

export const PersonalFolderPickerModal: React.FC<PersonalFolderPickerModalProps> = ({
  isOpen,
  title,
  subtitle,
  currentFolderId,
  confirmLabel = '确定',
  onSelect,
  onClose,
}) => {
  const folders = usePersonalShelfStore((s) => s.folders);
  const createFolder = usePersonalShelfStore((s) => s.createFolder);

  const [selectedFolderId, setSelectedFolderId] = useState<number | null>(currentFolderId);
  const [creating, setCreating] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setSelectedFolderId(currentFolderId);
      setCreating(false);
      setNewFolderName('');
      setError(null);
      setSubmitting(false);
    }
  }, [isOpen, currentFolderId]);

  useKeyDownActions({
    onCancel: onClose,
    enabled: isOpen,
  });

  if (!isOpen) return null;

  const handleCreateFolder = async () => {
    const trimmed = newFolderName.trim();
    if (!trimmed) {
      setError('请输入文件夹名称');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const created = await createFolder(trimmed);
      setSelectedFolderId(created.id);
      setNewFolderName('');
      setCreating(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : '创建文件夹失败');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirm = async () => {
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await onSelect(selectedFolderId);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '操作失败，请稍后重试');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className='fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-3 sm:items-center [html[data-eink=true]_&]:bg-black/20'
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
      role='dialog'
      aria-modal='true'
      aria-label={title}
    >
      <div className='modal-box eink-bordered bg-base-100 text-base-content border-base-content/15 w-full max-w-md rounded-2xl border p-0 shadow-xl'>
        {/* Header */}
        <div className='border-base-content/10 flex items-center justify-between gap-2 border-b px-4 py-3'>
          <div className='min-w-0'>
            <h2 className='truncate text-sm font-semibold'>{title}</h2>
            {subtitle && (
              <p className='text-base-content/60 mt-0.5 truncate text-xs'>{subtitle}</p>
            )}
          </div>
          <button
            type='button'
            onClick={onClose}
            disabled={submitting}
            aria-label='关闭'
            className='btn btn-ghost btn-xs btn-circle shrink-0'
          >
            <MdClose size={16} />
          </button>
        </div>

        {/* Body */}
        <div className='max-h-[55vh] space-y-1.5 overflow-y-auto px-3 py-3'>
          {error && (
            <div className='bg-error/10 text-error rounded-lg px-3 py-2 text-xs'>{error}</div>
          )}

          {/* Root option */}
          <button
            type='button'
            onClick={() => setSelectedFolderId(null)}
            className={clsx(
              'eink-bordered flex w-full items-center justify-between rounded-xl border px-3 py-2.5 text-left text-sm transition-colors',
              selectedFolderId === null
                ? 'btn-contrast border-transparent'
                : 'border-base-content/10 hover:bg-base-200',
            )}
          >
            <span className='flex items-center gap-2.5 truncate'>
              <MdHome size={18} className='shrink-0' />
              <span className='truncate font-medium'>个人书架根目录（未归类）</span>
            </span>
            {selectedFolderId === null && <MdCheck size={16} className='shrink-0' />}
          </button>

          {/* User folders */}
          {folders.map((folder) => {
            const active = selectedFolderId === folder.id;
            return (
              <button
                key={folder.id}
                type='button'
                onClick={() => setSelectedFolderId(folder.id)}
                className={clsx(
                  'eink-bordered flex w-full items-center justify-between rounded-xl border px-3 py-2.5 text-left text-sm transition-colors',
                  active
                    ? 'btn-contrast border-transparent'
                    : 'border-base-content/10 hover:bg-base-200',
                )}
              >
                <span className='flex items-center gap-2.5 truncate'>
                  <MdFolder size={18} className='shrink-0' />
                  <span className='truncate font-medium'>{folder.name}</span>
                </span>
                {active && <MdCheck size={16} className='shrink-0' />}
              </button>
            );
          })}

          {/* Inline create new folder */}
          {creating ? (
            <div className='eink-bordered border-base-content/15 bg-base-200/50 mt-2 flex items-center gap-2 rounded-xl border p-2'>
              <input
                type='text'
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleCreateFolder();
                  }
                }}
                placeholder='输入新文件夹名称…'
                maxLength={64}
                autoFocus
                disabled={submitting}
                className='eink-bordered input input-xs bg-base-100 h-8 flex-1 rounded-lg px-2.5 text-xs focus:outline-none'
              />
              <button
                type='button'
                disabled={submitting || !newFolderName.trim()}
                onClick={() => void handleCreateFolder()}
                className='btn btn-contrast btn-xs h-8 px-3'
              >
                创建
              </button>
              <button
                type='button'
                disabled={submitting}
                onClick={() => {
                  setCreating(false);
                  setNewFolderName('');
                  setError(null);
                }}
                className='btn btn-ghost btn-xs h-8'
              >
                取消
              </button>
            </div>
          ) : (
            <button
              type='button'
              onClick={() => setCreating(true)}
              className='eink-bordered border-base-content/15 hover:bg-base-200 mt-1 flex w-full items-center gap-2 rounded-xl border border-dashed px-3 py-2.5 text-xs font-medium'
            >
              <MdCreateNewFolder size={17} />
              <span>新建文件夹</span>
            </button>
          )}
        </div>

        {/* Footer */}
        <div className='border-base-content/10 flex items-center justify-end gap-2 border-t px-4 py-2.5'>
          <button
            type='button'
            disabled={submitting}
            onClick={onClose}
            className='btn btn-ghost btn-sm'
          >
            取消
          </button>
          <button
            type='button'
            disabled={submitting}
            onClick={() => void handleConfirm()}
            className='btn btn-contrast btn-sm'
          >
            {submitting ? '保存中…' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};

export default PersonalFolderPickerModal;
