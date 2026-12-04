import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import ReadingAnswerMarkdown, {
  normalizeStreamingMarkdown,
} from '@/app/reader/components/notebook/ReadingAnswerMarkdown';

describe('ReadingAnswerMarkdown', () => {
  afterEach(() => cleanup());

  it('renders bold text, lists, and inline code without exposing raw markdown markers', () => {
    render(
      <ReadingAnswerMarkdown
        content={'这是**核心结论**：\n\n- 第一点\n- 使用 `CFI` 定位'}
      />,
    );

    const strong = screen.getByText('核心结论');
    expect(strong.tagName).toBe('STRONG');
    expect(screen.queryByText(/\*\*核心结论\*\*/)).toBeNull();
    expect(screen.getByText('第一点').tagName).toBe('LI');
    expect(screen.getByText('CFI').tagName).toBe('CODE');
  });

  it('strips unclosed trailing inline delimiters while streaming', () => {
    expect(normalizeStreamingMarkdown('正在输出**', true)).toBe('正在输出');
    expect(normalizeStreamingMarkdown('正在输出`', true)).toBe('正在输出');
    expect(normalizeStreamingMarkdown('已完成**重点**', false)).toBe('已完成**重点**');
  });
});
