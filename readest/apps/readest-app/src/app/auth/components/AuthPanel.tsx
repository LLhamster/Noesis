'use client';

import Image from 'next/image';
import { FormEvent, useState } from 'react';
import { sessionToAuthUser, useAuth } from '@/context/AuthContext';
import { useTranslation } from '@/hooks/useTranslation';
import {
  getDefaultReadingAssistantServerUrl,
  loginReadingAssistant,
  ReadingAssistantError,
  registerReadingAssistant,
} from '@/services/readingAssistant/client';

interface AuthPanelProps {
  onSuccess?: () => void;
}

export default function AuthPanel({ onSuccess }: AuthPanelProps) {
  const _ = useTranslation();
  const { login } = useAuth();
  const [serverUrl, setServerUrl] = useState(getDefaultReadingAssistantServerUrl);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [isRegisterMode, setIsRegisterMode] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !password) {
      setError(_('Please enter your username and password.'));
      return;
    }
    setError('');
    setIsSubmitting(true);
    try {
      const session = isRegisterMode
        ? await registerReadingAssistant(serverUrl, username.trim(), password)
        : await loginReadingAssistant(serverUrl, username.trim(), password);
      login(session.token, sessionToAuthUser(session));
      onSuccess?.();
    } catch (err) {
      setError(
        err instanceof ReadingAssistantError
          ? err.message
          : _('Authentication failed. Please check your server URL and credentials.'),
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className='flex w-full max-w-sm flex-col items-center gap-6'>
      <div className='flex flex-col items-center gap-3 text-center'>
        <Image src='/icon.png' alt='' width={56} height={56} className='eink-bordered rounded-xl' />
        <div>
          <h1 className='text-xl font-semibold tracking-tight'>
            {isRegisterMode ? _('Create Reading Assistant Account') : _('Sign in to Readest')}
          </h1>
          <p className='text-base-content/70 mt-1.5 text-sm leading-relaxed'>
            {_('Sign in with your Reading Assistant account to sync progress, AI notes, and books.')}
          </p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className='flex w-full flex-col gap-3'>
        <label className='form-control w-full'>
          <span className='label-text mb-1 text-xs font-medium'>{_('Server URL')}</span>
          <input
            type='url'
            value={serverUrl}
            onChange={(e) => setServerUrl(e.target.value)}
            placeholder='http://localhost:8080'
            className='input input-bordered eink-bordered w-full'
            required
          />
        </label>

        <label className='form-control w-full'>
          <span className='label-text mb-1 text-xs font-medium'>{_('Username')}</span>
          <input
            type='text'
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder={_('Username')}
            autoComplete='username'
            className='input input-bordered eink-bordered w-full'
            required
          />
        </label>

        <label className='form-control w-full'>
          <span className='label-text mb-1 text-xs font-medium'>{_('Password')}</span>
          <input
            type='password'
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={_('Password')}
            autoComplete={isRegisterMode ? 'new-password' : 'current-password'}
            className='input input-bordered eink-bordered w-full'
            required
          />
        </label>

        {error && (
          <div className='alert alert-error py-2 text-sm' role='alert'>
            <span>{error}</span>
          </div>
        )}

        <button
          type='submit'
          disabled={isSubmitting}
          className='btn btn-primary eink-bordered mt-1 w-full'
        >
          {isSubmitting
            ? _('Signing in...')
            : isRegisterMode
              ? _('Register & Sign in')
              : _('Sign in')}
        </button>

        <button
          type='button'
          onClick={() => {
            setIsRegisterMode((prev) => !prev);
            setError('');
          }}
          className='btn btn-ghost btn-sm text-base-content/70 w-full'
        >
          {isRegisterMode ? _('Already have an account? Sign in') : _('No account? Register one')}
        </button>
      </form>
    </div>
  );
}
