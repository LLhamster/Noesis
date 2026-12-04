import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

/**
 * Strips an unclosed trailing inline delimiter while streaming so raw asterisks
 * or backticks do not flash before the closing token arrives.
 */
export const normalizeStreamingMarkdown = (content: string, isStreaming = false): string => {
  if (!isStreaming || !content) return content;
  return content.replace(/(\*{1,2}|`)$/, '');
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
    <div className='min-w-0 space-y-2 text-sm leading-relaxed break-words'>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          p: ({ children }) => <p className='my-0 leading-relaxed'>{children}</p>,
          strong: ({ children }) => (
            <strong className='text-base-content font-semibold'>{children}</strong>
          ),
          em: ({ children }) => <em className='italic'>{children}</em>,
          ul: ({ children }) => <ul className='my-1 list-disc space-y-1 ps-5'>{children}</ul>,
          ol: ({ children }) => <ol className='my-1 list-decimal space-y-1 ps-5'>{children}</ol>,
          li: ({ children }) => <li className='leading-relaxed'>{children}</li>,
          h1: ({ children }) => <h4 className='mt-2 mb-1 text-sm font-semibold'>{children}</h4>,
          h2: ({ children }) => <h4 className='mt-2 mb-1 text-sm font-semibold'>{children}</h4>,
          h3: ({ children }) => <h5 className='mt-2 mb-1 text-sm font-semibold'>{children}</h5>,
          h4: ({ children }) => <h6 className='mt-1 mb-0.5 text-sm font-medium'>{children}</h6>,
          blockquote: ({ children }) => (
            <blockquote className='eink-bordered border-base-300 text-base-content/80 my-1.5 border-s-2 ps-3'>
              {children}
            </blockquote>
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
              <code className='eink-bordered bg-base-200 rounded px-1 py-0.5 font-mono text-xs'>
                {children}
              </code>
            );
          },
          pre: ({ children }) => (
            <pre className='eink-bordered bg-base-200 my-1.5 overflow-x-auto rounded-lg p-2.5 text-xs'>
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
