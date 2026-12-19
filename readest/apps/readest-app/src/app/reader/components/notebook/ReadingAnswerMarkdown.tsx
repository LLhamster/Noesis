import { Children, cloneElement, isValidElement, type ReactElement, type ReactNode } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { AlertTriangleIcon, InfoIcon, LightbulbIcon } from 'lucide-react';
import clsx from 'clsx';

/**
 * Strips an unclosed trailing inline delimiter while streaming so raw asterisks,
 * backticks, or highlight markers do not flash before the closing token arrives.
 */
export const normalizeStreamingMarkdown = (content: string, isStreaming = false): string => {
  if (!isStreaming || !content) return content;
  return content.replace(/(\*{1,2}|={1,2}|`)$/, '');
};

const HIGHLIGHT_PATTERN = /==([^=\n]+)==/g;

const renderInlineHighlights = (node: ReactNode, keyPrefix = 'hl'): ReactNode => {
  if (typeof node === 'string') {
    if (!node.includes('==')) return node;
    const parts: ReactNode[] = [];
    let lastIndex = 0;
    let match: RegExpExecArray | null;
    HIGHLIGHT_PATTERN.lastIndex = 0;
    while ((match = HIGHLIGHT_PATTERN.exec(node)) !== null) {
      if (match.index > lastIndex) {
        parts.push(node.slice(lastIndex, match.index));
      }
      parts.push(
        <mark
          key={`${keyPrefix}-${match.index}`}
          className='bg-primary/12 text-primary rounded px-1 py-0.5 font-medium'
        >
          {match[1]}
        </mark>,
      );
      lastIndex = match.index + match[0].length;
    }
    if (parts.length === 0) return node;
    if (lastIndex < node.length) {
      parts.push(node.slice(lastIndex));
    }
    return parts;
  }

  if (Array.isArray(node)) {
    return node.map((child, idx) => renderInlineHighlights(child, `${keyPrefix}-${idx}`));
  }

  if (isValidElement<{ children?: ReactNode }>(node)) {
    // Do not transform code or pre blocks.
    if (node.type === 'code' || node.type === 'pre') return node;
    if (node.props.children === undefined) return node;
    return cloneElement(node, {
      ...node.props,
      children: renderInlineHighlights(node.props.children, `${keyPrefix}-c`),
    });
  }

  return node;
};

type CalloutKind = 'TIP' | 'NOTE' | 'WARN';

const CALLOUT_REGEX = /^\[!(TIP|NOTE|WARN)\]\s*/i;

const extractCallout = (
  children: ReactNode,
): { kind: CalloutKind; body: ReactNode } | null => {
  const items = Children.toArray(children).filter(
    (item) => !(typeof item === 'string' && item.trim() === ''),
  );
  const first = items[0];
  if (!isValidElement<{ children?: ReactNode }>(first)) return null;

  const firstChildren = Children.toArray(first.props.children);
  const lead = firstChildren[0];
  if (typeof lead !== 'string') return null;

  const match = CALLOUT_REGEX.exec(lead);
  if (!match) return null;

  const kind = match[1]!.toUpperCase() as CalloutKind;
  const remainder = lead.slice(match[0].length);
  const nextFirstChildren = [
    ...(remainder ? [remainder] : []),
    ...firstChildren.slice(1),
  ];
  const updatedFirst: ReactElement<{ children?: ReactNode }> = cloneElement(first, {
    ...first.props,
    children: nextFirstChildren.length > 0 ? nextFirstChildren : null,
  });

  const body = nextFirstChildren.length > 0 ? [updatedFirst, ...items.slice(1)] : items.slice(1);
  return { kind, body };
};

const CALLOUT_STYLES: Record<
  CalloutKind,
  { container: string; iconClass: string; Icon: typeof LightbulbIcon }
> = {
  TIP: {
    container: 'border-primary/25 bg-primary/5',
    iconClass: 'text-primary',
    Icon: LightbulbIcon,
  },
  NOTE: {
    container: 'border-base-300 bg-base-200/60',
    iconClass: 'text-base-content/70',
    Icon: InfoIcon,
  },
  WARN: {
    container: 'border-warning/35 bg-warning/10',
    iconClass: 'text-warning',
    Icon: AlertTriangleIcon,
  },
};

const ReadingAnswerMarkdown = ({
  content,
  isStreaming = false,
}: {
  content: string;
  isStreaming?: boolean;
}) => {
  const normalized = normalizeStreamingMarkdown(content, isStreaming);
  return (
    <div className='min-w-0 space-y-2.5 text-sm leading-[1.7] break-words'>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          p: ({ children }) => (
            <p className='my-0 leading-[1.7]'>{renderInlineHighlights(children)}</p>
          ),
          strong: ({ children }) => (
            <strong className='text-base-content font-semibold'>
              {renderInlineHighlights(children)}
            </strong>
          ),
          em: ({ children }) => <em className='italic'>{renderInlineHighlights(children)}</em>,
          ul: ({ children }) => (
            <ul className='my-1.5 list-disc space-y-1.5 ps-5'>{children}</ul>
          ),
          ol: ({ children }) => (
            <ol className='my-1.5 list-decimal space-y-1.5 ps-5'>{children}</ol>
          ),
          li: ({ children }) => (
            <li className='leading-[1.65]'>{renderInlineHighlights(children)}</li>
          ),
          h1: ({ children }) => (
            <h4 className='text-base-content mt-3.5 mb-1.5 text-[15px] font-semibold tracking-tight first:mt-0'>
              {renderInlineHighlights(children)}
            </h4>
          ),
          h2: ({ children }) => (
            <h4 className='text-base-content mt-3.5 mb-1.5 text-sm font-semibold tracking-tight first:mt-0'>
              {renderInlineHighlights(children)}
            </h4>
          ),
          h3: ({ children }) => (
            <h5 className='text-base-content mt-3 mb-1 text-sm font-semibold first:mt-0'>
              {renderInlineHighlights(children)}
            </h5>
          ),
          h4: ({ children }) => (
            <h6 className='text-base-content/90 mt-2 mb-0.5 text-sm font-medium first:mt-0'>
              {renderInlineHighlights(children)}
            </h6>
          ),
          hr: () => <hr className='border-base-300/70 my-3' />,
          blockquote: ({ children }) => {
            const callout = extractCallout(children);
            if (callout) {
              const { container, iconClass, Icon } = CALLOUT_STYLES[callout.kind];
              return (
                <div
                  role='note'
                  className={clsx(
                    'eink-bordered my-2 flex items-start gap-2.5 rounded-xl border px-3 py-2.5 text-xs leading-relaxed',
                    container,
                  )}
                >
                  <Icon
                    className={clsx('mt-0.5 size-4 shrink-0', iconClass)}
                    aria-hidden='true'
                  />
                  <div className='min-w-0 flex-1 space-y-1.5'>
                    {renderInlineHighlights(callout.body)}
                  </div>
                </div>
              );
            }
            return (
              <blockquote className='eink-bordered border-base-300/80 bg-base-200/45 text-base-content/85 my-2 rounded-xl border px-3 py-2 text-xs leading-relaxed'>
                {renderInlineHighlights(children)}
              </blockquote>
            );
          },
          table: ({ children }) => (
            <div className='eink-bordered border-base-300/80 my-2.5 overflow-x-auto rounded-xl border'>
              <table className='w-full border-collapse text-left text-xs'>{children}</table>
            </div>
          ),
          thead: ({ children }) => (
            <thead className='bg-base-200/75 text-base-content/85 border-base-300/80 border-b'>
              {children}
            </thead>
          ),
          tbody: ({ children }) => (
            <tbody className='divide-base-200 divide-y'>{children}</tbody>
          ),
          tr: ({ children }) => <tr>{children}</tr>,
          th: ({ children }) => (
            <th className='px-2.5 py-2 font-semibold whitespace-nowrap'>
              {renderInlineHighlights(children)}
            </th>
          ),
          td: ({ children }) => (
            <td className='px-2.5 py-2 align-top leading-relaxed'>
              {renderInlineHighlights(children)}
            </td>
          ),
          code: ({ className, children }) => {
            const isBlock = Boolean(className?.includes('language-'));
            if (isBlock) {
              return (
                <code className='block overflow-x-auto font-mono text-xs leading-normal'>
                  {children}
                </code>
              );
            }
            return (
              <code className='eink-bordered bg-base-200/90 text-base-content/90 rounded-md px-1.5 py-0.5 font-mono text-[0.82em]'>
                {children}
              </code>
            );
          },
          pre: ({ children }) => (
            <pre className='eink-bordered bg-base-200 my-2 overflow-x-auto rounded-xl p-3 text-xs'>
              {children}
            </pre>
          ),
          a: ({ href, children }) => (
            <a
              href={href}
              target='_blank'
              rel='noopener noreferrer'
              className='link link-primary break-all'
            >
              {children}
            </a>
          ),
        }}
      >
        {normalized}
      </ReactMarkdown>
    </div>
  );
};

export default ReadingAnswerMarkdown;
