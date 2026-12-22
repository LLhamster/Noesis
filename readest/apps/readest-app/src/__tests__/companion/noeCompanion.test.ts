import { describe, expect, it, vi } from 'vitest';

vi.mock('@/services/readingAssistant/client', () => ({
  getReadingAssistantSession: () => null,
  fetchWithReadingAssistantAuth: vi.fn(),
}));

import { buildLocalFallbackRecommendation } from '@/services/readingAssistant/companion';

describe('buildLocalFallbackRecommendation', () => {
  const books = [
    { id: 'h1', title: '乡土中国', author: '费孝通', progressPercent: 35 },
    { id: 'h2', title: '置身事内', author: '兰小欢', progressPercent: 0 },
    { id: 'h3', title: '三体', author: '刘慈欣', progressPercent: 100 },
  ];

  it('returns helpful offline message in DISCOVER_EXTERNAL mode', () => {
    const res = buildLocalFallbackRecommendation(books, 'DISCOVER_EXTERNAL');
    expect(res.moodState).toBe('rest');
    expect(res.recommendations).toEqual([]);
  });

  it('prioritizes query-matching book from local shelf', () => {
    const res = buildLocalFallbackRecommendation(books, 'SMART', '', '置身事内');
    expect(res.recommendations.length).toBeGreaterThan(0);
    expect(res.recommendations[0]?.title).toBe('置身事内');
    expect(res.recommendations[0]?.source).toBe('BOOKSHELF');
    expect(res.recommendations[0]?.bookHash).toBe('h2');
  });

  it('prioritizes in-progress stalled book when moodTag mentions 搁置', () => {
    const res = buildLocalFallbackRecommendation(books, 'BOOKSHELF_ONLY', '翻翻搁置的书');
    expect(res.recommendations[0]?.title).toBe('乡土中国');
    expect(res.recommendations[0]?.statusBadge).toBe('在读 35%');
  });
});
