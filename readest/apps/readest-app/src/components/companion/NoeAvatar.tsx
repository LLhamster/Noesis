'use client';

import clsx from 'clsx';
import React from 'react';
import type { NoeMood } from './types';

interface NoeAvatarProps {
  mood?: NoeMood;
  size?: number;
  animated?: boolean;
  className?: string;
}

/**
 * Minimalist orb companion mascot ("Noe") — pure SVG line art with a dark visor face,
 * subtle warm amber accents, and lightweight CSS micro-animations (auto-disabled on e-ink).
 */
export const NoeAvatar: React.FC<NoeAvatarProps> = ({
  mood = 'reading',
  size = 44,
  animated = true,
  className,
}) => {
  return (
    <svg
      width={size}
      height={size}
      viewBox='0 0 64 64'
      fill='none'
      xmlns='http://www.w3.org/2000/svg'
      className={clsx('shrink-0 select-none overflow-visible', className)}
      aria-hidden='true'
    >
      <g className={clsx(animated && 'noe-anim-float')}>
        {/* Celebrate arms (behind body) */}
        {mood === 'celebrate' && (
          <g stroke='currentColor' strokeWidth='2.4' strokeLinecap='round' strokeLinejoin='round'>
            <path
              d='M16 34 C10 30, 8 25, 11 22'
              className={clsx(animated && 'noe-anim-arm-left')}
            />
            <path
              d='M48 34 C54 30, 56 25, 53 22'
              className={clsx(animated && 'noe-anim-arm-right')}
            />
          </g>
        )}

        {/* Main pebble/orb body */}
        <path
          d='M32 10 C45.5 10, 52 19.5, 52 34 C52 46.5, 44.5 52, 32 52 C19.5 52, 12 46.5, 12 34 C12 19.5, 18.5 10, 32 10 Z'
          className='fill-base-100'
          stroke='currentColor'
          strokeWidth='2.4'
          strokeLinejoin='round'
        />

        {/* Little feet */}
        <path
          d='M23 51.5 C22.5 55.5, 25.5 56, 27 52.5 M41 51.5 C41.5 55.5, 38.5 56, 37 52.5'
          stroke='currentColor'
          strokeWidth='2.4'
          strokeLinecap='round'
          strokeLinejoin='round'
        />

        {/* Dark visor */}
        <rect x='19' y='21' width='26' height='15' rx='7.5' fill='currentColor' />

        {/* Visor expressions */}
        {mood === 'reading' && (
          <g className='fill-base-100 stroke-base-100'>
            <g className={clsx(animated && 'noe-anim-blink')}>
              <circle cx='26.5' cy='28.5' r='1.9' stroke='none' />
              <circle cx='37.5' cy='28.5' r='1.9' stroke='none' />
            </g>
            <path
              d='M30 31.8 Q32 33.2 34 31.8'
              fill='none'
              strokeWidth='1.7'
              strokeLinecap='round'
            />
          </g>
        )}

        {mood === 'witty' && (
          <g className='fill-base-100 stroke-base-100'>
            <g className={clsx(animated && 'noe-anim-blink')}>
              <path d='M24 27.5 H29' fill='none' strokeWidth='1.8' strokeLinecap='round' />
              <circle cx='27.2' cy='29.2' r='1.4' stroke='none' />
              <path d='M35 27.5 H40' fill='none' strokeWidth='1.8' strokeLinecap='round' />
              <circle cx='38.2' cy='29.2' r='1.4' stroke='none' />
            </g>
            <path
              d='M29.5 32.2 Q32.5 33.8 35.5 31.2'
              fill='none'
              strokeWidth='1.7'
              strokeLinecap='round'
            />
          </g>
        )}

        {mood === 'celebrate' && (
          <g className='fill-base-100 stroke-base-100'>
            <path
              d='M24.2 29 Q26.5 26 28.8 29'
              fill='none'
              strokeWidth='1.9'
              strokeLinecap='round'
            />
            <path
              d='M35.2 29 Q37.5 26 39.8 29'
              fill='none'
              strokeWidth='1.9'
              strokeLinecap='round'
            />
            <path d='M29.5 31.5 Q32 34.4 34.5 31.5 Z' strokeWidth='1.2' strokeLinejoin='round' />
          </g>
        )}

        {mood === 'rest' && (
          <g className='stroke-base-100'>
            <path
              d='M24.2 28.5 Q26.5 30.8 28.8 28.5'
              fill='none'
              strokeWidth='1.8'
              strokeLinecap='round'
            />
            <path
              d='M35.2 28.5 Q37.5 30.8 39.8 28.5'
              fill='none'
              strokeWidth='1.8'
              strokeLinecap='round'
            />
            <path
              d='M30.2 32.2 Q32 33.2 33.8 32.2'
              fill='none'
              strokeWidth='1.6'
              strokeLinecap='round'
            />
          </g>
        )}

        {/* Props by mood */}
        {mood === 'reading' && (
          <g
            className={clsx(animated && 'noe-anim-book')}
            stroke='currentColor'
            strokeWidth='2'
            strokeLinecap='round'
            strokeLinejoin='round'
          >
            <path
              d='M22 40 L32 42.5 L42 40 L42 49.5 L32 51.5 L22 49.5 Z'
              className='fill-base-100'
            />
            <path d='M32 42.5 V51.5' />
            <path d='M37.5 41.2 V46.2' stroke='#d97706' strokeWidth='2.2' />
          </g>
        )}

        {mood === 'witty' && (
          <g
            className={clsx(animated && 'noe-anim-magnifier')}
            stroke='currentColor'
            strokeWidth='2'
            strokeLinecap='round'
            strokeLinejoin='round'
          >
            <circle cx='10.5' cy='31.5' r='5.2' className='fill-base-100' stroke='#d97706' />
            <path d='M13.5 36 L16.2 40.5' />
          </g>
        )}

        {mood === 'celebrate' && (
          <path
            d='M54 11 L55.4 14.6 L59 16 L55.4 17.4 L54 21 L52.6 17.4 L49 16 L52.6 14.6 Z'
            fill='#d97706'
            className={clsx(animated && 'noe-anim-sparkle')}
          />
        )}

        {mood === 'rest' && (
          <g stroke='currentColor' strokeWidth='2' strokeLinecap='round' strokeLinejoin='round'>
            <path
              d='M26 42 H38 V46 C38 49, 35.5 50.5, 32 50.5 C28.5 50.5, 26 49, 26 46 Z'
              className='fill-base-100'
            />
            <path d='M38 43.2 C40.8 43.2, 40.8 47.2, 38 47.2' fill='none' />
            <path d='M28.5 43.5 H35.5' stroke='#d97706' strokeWidth='2' />
            <g className={clsx(animated && 'noe-anim-steam')}>
              <path d='M30.5 38.5 Q29.5 37 30.8 35.8' strokeWidth='1.5' />
              <path d='M33.8 38.5 Q34.8 37 33.5 35.8' strokeWidth='1.5' />
            </g>
          </g>
        )}
      </g>
    </svg>
  );
};

export default NoeAvatar;
