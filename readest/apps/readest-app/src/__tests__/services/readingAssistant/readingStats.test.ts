import { describe, expect, it } from 'vitest';
import { buildReadingStatsBuckets } from '@/services/readingAssistant/readingStats';

describe('buildReadingStatsBuckets', () => {
  it('folds quarter-hour SQLite rows into local date and hour buckets', () => {
    const baseMs = new Date(2026, 11, 1, 22, 15, 0).getTime();
    const q1 = Math.floor(baseMs / 900_000);
    const q2 = q1 + 1;

    const buckets = buildReadingStatsBuckets(
      [
        { bookMd5: 'hash-a', quarter: q1, seconds: 420, pages: 4 },
        { bookMd5: 'hash-a', quarter: q2, seconds: 480, pages: 5 },
        { bookMd5: 'hash-b', quarter: q1, seconds: 0, pages: 0 },
      ],
      (md5) => (md5 === 'hash-a' ? 22 : null),
    );

    expect(buckets).toEqual([
      {
        bookId: 22,
        bookHash: 'hash-a',
        date: '2026-12-01',
        hour: 22,
        durationSeconds: 900,
        pagesRead: 9,
      },
    ]);
  });
});
