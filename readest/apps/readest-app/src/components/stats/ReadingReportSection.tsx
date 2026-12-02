import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from '@/hooks/useTranslation';
import { formatDuration } from '@/utils/duration';
import { getLocale } from '@/utils/misc';
import { BoxedList } from '@/components/settings/primitives';
import {
  fetchReadingDomains,
  fetchReadingStatsReport,
  resetBookDomain,
  updateBookDomain,
  type ReadingStatsReport,
  type ReportRange,
} from '@/services/readingAssistant/readingStats';

const RANGE_OPTIONS: { value: ReportRange; label: string }[] = [
  { value: 'week', label: '本周' },
  { value: 'month', label: '本月' },
  { value: 'year', label: '今年' },
  { value: 'all', label: '全部' },
];

const SLOT_LABELS: Record<string, string> = {
  morning: '清晨专注型 (06:00–11:59)',
  afternoon: '午后沉浸型 (12:00–17:59)',
  evening: '傍晚阅读型 (18:00–21:59)',
  late_night: '深夜独行型 (22:00–05:59)',
};

export const ReadingReportSection: React.FC<{ syncVersion?: number }> = ({ syncVersion = 0 }) => {
  const _ = useTranslation();
  const [range, setRange] = useState<ReportRange>('year');
  const [report, setReport] = useState<ReadingStatsReport | null>(null);
  const [domains, setDomains] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [updatingBookId, setUpdatingBookId] = useState<number | null>(null);
  const [error, setError] = useState('');

  const loadReport = useCallback(async (selectedRange: ReportRange) => {
    setLoading(true);
    setError('');
    try {
      const now = new Date();
      const [reportData, domainList] = await Promise.all([
        fetchReadingStatsReport({
          range: selectedRange,
          year: now.getFullYear(),
          month: now.getMonth() + 1,
        }),
        fetchReadingDomains(),
      ]);
      setReport(reportData);
      setDomains(domainList);
    } catch (err) {
      setError(err instanceof Error ? err.message : _('Failed to load reading statistics'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadReport(range);
  }, [loadReport, range, syncVersion]);

  const handleDomainChange = async (bookId: number, nextDomain: string) => {
    setUpdatingBookId(bookId);
    try {
      await updateBookDomain(bookId, nextDomain);
      await loadReport(range);
    } catch (err) {
      setError(err instanceof Error ? err.message : _('Failed to update domain'));
    } finally {
      setUpdatingBookId(null);
    }
  };

  const handleDomainReset = async (bookId: number) => {
    setUpdatingBookId(bookId);
    try {
      await resetBookDomain(bookId);
      await loadReport(range);
    } catch (err) {
      setError(err instanceof Error ? err.message : _('Failed to reset domain'));
    } finally {
      setUpdatingBookId(null);
    }
  };

  const formatTime = (seconds: number) => formatDuration(Math.floor(seconds / 60), _);
  const maxHourlySeconds = Math.max(
    1,
    ...(report?.hourlyDistribution.map((item) => item.durationSeconds) ?? [0]),
  );

  return (
    <div className='flex flex-col gap-5'>
      <div className='flex items-center justify-between gap-2'>
        <h3 className='text-base font-semibold'>阅读总结报告</h3>
        <div role='tablist' aria-label='统计范围' className='join'>
          {RANGE_OPTIONS.map((option) => (
            <button
              key={option.value}
              type='button'
              role='tab'
              aria-selected={range === option.value}
              className={`btn btn-xs join-item ${
                range === option.value ? 'btn-primary' : 'btn-ghost'
              }`}
              onClick={() => setRange(option.value)}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <p role='alert' className='text-error text-sm'>
          {error}
        </p>
      )}

      {loading && !report && (
        <div className='text-base-content/60 py-6 text-center text-sm'>正在生成阅读报告...</div>
      )}

      {report && (
        <>
          <div className='bg-base-200/70 eink-bordered border-base-300 grid grid-cols-2 gap-3 rounded-xl border p-4 sm:grid-cols-4'>
            <div>
              <div className='text-base-content/60 text-xs'>累计阅读</div>
              <div className='mt-0.5 text-lg font-semibold tabular-nums'>
                {formatTime(report.overview.totalSeconds)}
              </div>
            </div>
            <div>
              <div className='text-base-content/60 text-xs'>阅读天数 / 连续</div>
              <div className='mt-0.5 text-lg font-semibold tabular-nums'>
                {report.overview.activeDays} 天 · {report.overview.currentStreak} 天
              </div>
            </div>
            <div>
              <div className='text-base-content/60 text-xs'>涉猎书籍</div>
              <div className='mt-0.5 text-lg font-semibold tabular-nums'>
                {report.overview.booksCount.toLocaleString(getLocale())} 本
              </div>
            </div>
            <div>
              <div className='text-base-content/60 text-xs'>AI 提问 / 笔记</div>
              <div className='mt-0.5 text-lg font-semibold tabular-nums'>
                {report.overview.aiQuestionsCount} / {report.overview.annotationsCount}
              </div>
            </div>
          </div>

          {(report.highlights.topBook ||
            report.highlights.peakDay ||
            report.highlights.favoriteSlot) && (
            <BoxedList title='高光时刻' innerClassName='p-4 space-y-2 text-sm'>
              {report.highlights.topBook && (
                <div className='flex items-center justify-between gap-2'>
                  <span className='text-base-content/70'>最投入的一本书</span>
                  <span className='truncate font-medium'>
                    《{report.highlights.topBook.title}》（
                    {formatTime(report.highlights.topBook.durationSeconds)}）
                  </span>
                </div>
              )}
              {report.highlights.peakDay && (
                <div className='flex items-center justify-between gap-2'>
                  <span className='text-base-content/70'>单日最高沉浸</span>
                  <span className='font-medium tabular-nums'>
                    {report.highlights.peakDay.date} ·{' '}
                    {formatTime(report.highlights.peakDay.durationSeconds)}
                  </span>
                </div>
              )}
              {report.highlights.favoriteSlot && (
                <div className='flex items-center justify-between gap-2'>
                  <span className='text-base-content/70'>阅读节律画像</span>
                  <span className='font-medium'>
                    {SLOT_LABELS[report.highlights.favoriteSlot] ?? report.highlights.favoriteSlot}
                  </span>
                </div>
              )}
            </BoxedList>
          )}

          <BoxedList title='知识领域分布' innerClassName='p-4 space-y-3'>
            {report.domains.length === 0 ? (
              <p className='text-base-content/60 text-sm'>当前时间段暂无阅读记录</p>
            ) : (
              report.domains.map((item) => (
                <div key={item.domain} className='space-y-1'>
                  <div className='flex items-center justify-between text-sm'>
                    <span className='font-medium'>
                      {item.domain}{' '}
                      <span className='text-base-content/60 text-xs font-normal'>
                        ({item.bookCount} 本)
                      </span>
                    </span>
                    <span className='text-base-content/80 tabular-nums'>
                      {formatTime(item.durationSeconds)} · {item.percentage}%
                    </span>
                  </div>
                  <progress
                    className='progress progress-primary h-2 w-full'
                    value={item.percentage}
                    max={100}
                  />
                </div>
              ))
            )}
          </BoxedList>

          <BoxedList title='书籍时长排行（可修改领域）' innerClassName='divide-y divide-base-200'>
            {report.books.length === 0 ? (
              <p className='text-base-content/60 p-4 text-sm'>暂无书籍阅读数据</p>
            ) : (
              report.books.map((book) => (
                <div
                  key={book.bookId}
                  className='flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between'
                >
                  <div className='min-w-0 flex-1'>
                    <div className='truncate text-sm font-medium'>{book.title}</div>
                    <div className='text-base-content/60 truncate text-xs'>
                      {book.author || '未知作者'} · {formatTime(book.durationSeconds)} ·{' '}
                      {book.pagesRead} 页
                    </div>
                  </div>
                  <div className='flex shrink-0 items-center gap-1.5'>
                    <span className='badge badge-ghost badge-xs'>
                      {book.domainSource === 'USER' ? '手动' : 'AI'}
                    </span>
                    <select
                      aria-label={`${book.title} 领域分类`}
                      className='select select-bordered select-xs'
                      value={book.domain}
                      disabled={updatingBookId === book.bookId}
                      onChange={(e) => void handleDomainChange(book.bookId, e.target.value)}
                    >
                      {(domains.length > 0 ? domains : [book.domain]).map((d) => (
                        <option key={d} value={d}>
                          {d}
                        </option>
                      ))}
                    </select>
                    {book.domainSource === 'USER' && (
                      <button
                        type='button'
                        className='btn btn-ghost btn-xs'
                        disabled={updatingBookId === book.bookId}
                        onClick={() => void handleDomainReset(book.bookId)}
                      >
                        重置
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </BoxedList>

          <BoxedList title='24 小时阅读时段分布' innerClassName='p-4'>
            <div className='flex h-24 items-end gap-1' aria-label='24 小时阅读时段图'>
              {report.hourlyDistribution.map((item) => {
                const heightPct =
                  item.durationSeconds > 0
                    ? Math.max(8, Math.round((item.durationSeconds / maxHourlySeconds) * 100))
                    : 4;
                return (
                  <div
                    key={item.hour}
                    className='flex flex-1 flex-col items-center justify-end gap-1'
                    title={`${item.hour}:00 - ${formatTime(item.durationSeconds)}`}
                  >
                    <div
                      className={`w-full rounded-t ${
                        item.durationSeconds > 0 ? 'bg-primary' : 'bg-base-300/60'
                      }`}
                      style={{ height: `${heightPct}%` }}
                    />
                  </div>
                );
              })}
            </div>
            <div className='text-base-content/60 mt-1 flex justify-between text-[10px] tabular-nums'>
              <span>00:00</span>
              <span>06:00</span>
              <span>12:00</span>
              <span>18:00</span>
              <span>23:00</span>
            </div>
          </BoxedList>
        </>
      )}
    </div>
  );
};
