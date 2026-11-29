import { Box } from '@mui/material'

/** The assistant's name, everywhere she appears. */
export const ASSISTANT_NAME = 'Lucy'

/**
 * Lucy's face: a friendly drawn portrait with a headset, so she reads at once as "someone to talk to" and as a
 * service, not a real employee. Drawn here, no image file.
 */
export function LucyAvatar({ size = 40 }: { size?: number }) {
  return (
    <Box
      component="svg"
      viewBox="0 0 64 64"
      width={size}
      height={size}
      aria-hidden
      sx={{ display: 'block', borderRadius: '50%', flexShrink: 0 }}
    >
      <defs>
        <linearGradient id="lucy-bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#3b6fd0" />
          <stop offset="1" stopColor="#1b3f87" />
        </linearGradient>
      </defs>
      <circle cx="32" cy="32" r="32" fill="url(#lucy-bg)" />
      {/* Shoulders and collar */}
      <path d="M12 64c1.5-10 9.5-16 20-16s18.5 6 20 16z" fill="#f4f6fa" />
      <path d="M26 49l6 6 6-6" fill="none" stroke="#2453a6" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      {/* Neck */}
      <path d="M27.5 42h9v6.5c0 2.5-2 4-4.5 4s-4.5-1.5-4.5-4z" fill="#e8b48f" />
      {/* Hair behind */}
      <path d="M17 33c0-11 6.5-18 15-18s15 7 15 18c0 6-1.5 10.5-3.5 13H20.5C18.5 43.5 17 39 17 33z" fill="#3a2418" />
      {/* Face */}
      <ellipse cx="32" cy="32" rx="10.5" ry="12" fill="#f1c39e" />
      {/* Fringe */}
      <path d="M21 30c1-8 6-12 12-12 5.5 0 9.5 3.5 10.5 9-4-1-8.5-3.5-11-7-2 4-6.5 8-11.5 10z" fill="#3a2418" />
      {/* Eyes, cheeks and smile */}
      <circle cx="27.8" cy="32.5" r="1.4" fill="#2b1b12" />
      <circle cx="36.2" cy="32.5" r="1.4" fill="#2b1b12" />
      <circle cx="25.5" cy="37" r="2" fill="#f29b8f" opacity=".45" />
      <circle cx="38.5" cy="37" r="2" fill="#f29b8f" opacity=".45" />
      <path d="M28.5 38.2c1 1.5 2.2 2.2 3.5 2.2s2.5-.7 3.5-2.2" fill="none" stroke="#a5513f" strokeWidth="1.5" strokeLinecap="round" />
      {/* Headset */}
      <path d="M20 32c0-8 5.5-13.5 12-13.5S44 24 44 32" fill="none" stroke="#e9eef8" strokeWidth="2" strokeLinecap="round" />
      <rect x="18" y="29.5" width="4.5" height="7.5" rx="2.2" fill="#e9eef8" />
      <rect x="41.5" y="29.5" width="4.5" height="7.5" rx="2.2" fill="#e9eef8" />
      <path d="M21 36.5c0 4 3 6.5 7 6.5" fill="none" stroke="#e9eef8" strokeWidth="1.6" strokeLinecap="round" />
      <circle cx="28.5" cy="43" r="1.6" fill="#e9eef8" />
    </Box>
  )
}
