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

  it('renders semantic ==highlight== marks, GFM tables, and [!TIP] callout blocks', () => {
    render(
      <ReadingAnswerMarkdown
        content={[
          '结论：==压抑情绪反而会引发反扑==。',
          '',
          '| 维度 | 压抑 | 疏导 |',
          '| --- | --- | --- |',
          '| 结果 | 累积爆发 | 逐步缓解 |',
          '',
          '> [!TIP] 延伸思考：试着回顾前文关于自律的例子。',
        ].join('\n')}
      />,
    );

    const mark = screen.getByText('压抑情绪反而会引发反扑');
    expect(mark.tagName).toBe('MARK');
    expect(screen.getByRole('table')).toBeTruthy();
    expect(screen.getByText('累积爆发').tagName).toBe('TD');
    const callout = screen.getByRole('note');
    expect(callout.textContent).toContain('延伸思考：试着回顾前文关于自律的例子。');
    expect(callout.textContent).not.toContain('[!TIP]');
  });

  it('strips unclosed trailing inline delimiters while streaming', () => {
    expect(normalizeStreamingMarkdown('正在输出**', true)).toBe('正在输出');
    expect(normalizeStreamingMarkdown('正在输出==', true)).toBe('正在输出');
    expect(normalizeStreamingMarkdown('正在输出`', true)).toBe('正在输出');
    expect(normalizeStreamingMarkdown('已完成**重点**', false)).toBe('已完成**重点**');
  });
});
