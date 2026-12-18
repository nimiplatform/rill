import React from 'react';

interface RillLogoProps {
  readonly size?: number;
  readonly className?: string;
}

/**
 * Authentic upstream Rill cobalt-indigo square emblem preserving exact SVG geometry.
 */
export const RillLogoBadge: React.FC<RillLogoProps> = ({ size = 28, className = '' }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 84 84"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={`shrink-0 ${className}`}
    aria-hidden="true"
  >
    <defs>
      <linearGradient id="rill-brand-grad" x1="10" y1="0" x2="74" y2="84" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#4f46e5" />
        <stop offset="100%" stopColor="#3524c7" />
      </linearGradient>
    </defs>
    <rect width="84" height="84" rx="16" fill="url(#rill-brand-grad)" />
    <path d="M50.3316 23.5693H42.8533V30.456H50.3316V23.5693Z" fill="white" />
    <path d="M63.3208 23.5693L63.3475 60.4324H70.8558V23.5693H63.3208Z" fill="white" />
    <path d="M53.0846 60.4324H60.5945V23.5693H53.0596L53.0846 60.4324Z" fill="white" />
    <path
      d="M37.6095 43.4543C39.4212 41.2843 40.3278 38.746 40.3278 35.8393C40.3278 32.1793 39.1795 29.221 36.8845 26.9593C34.5879 24.6993 31.5029 23.5693 27.6279 23.5693H10.7263L14.6096 31.211H26.3896C28.1829 31.211 29.5546 31.6693 30.5062 32.5826C31.4562 33.4976 31.9329 34.691 31.9329 36.161C31.9329 37.631 31.4129 38.7709 30.3729 39.6859C29.3312 40.6009 27.9146 41.0576 26.1212 41.0576H13.3046V47.8926V60.4309H20.2546V47.8926L31.1246 60.4309H41.9945L30.2629 47.6226C33.3479 47.0126 35.7962 45.6226 37.6079 43.4526L37.6095 43.4543Z"
      fill="white"
    />
    <path d="M50.3316 33.1846H42.8533V60.4328H50.3316V33.1846Z" fill="white" />
  </svg>
);
