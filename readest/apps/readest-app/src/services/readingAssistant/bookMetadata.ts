import { DocumentLoader } from '@/libs/document';
import { formatAuthors, formatPublisher, formatTitle } from '@/utils/book';

export const readCloudImportMetadata = async (file: File) => {
  const { book, format } = await new DocumentLoader(file).open();
  try {
    if (format !== 'EPUB') throw new Error('Cloud import requires an EPUB file');
    const { title, author, language, isbn, publisher } = book.metadata;
    return {
      title: formatTitle(title),
      author: formatAuthors(author, language),
      language: Array.isArray(language) ? language[0] : language,
      isbn,
      publisher: publisher ? formatPublisher(publisher) : undefined,
    };
  } finally {
    await book.destroy?.();
  }
};

export const extractCloudBookCover = async (file: File): Promise<ArrayBuffer | null> => {
  try {
    const { book, format } = await new DocumentLoader(file).open();
    try {
      if (format !== 'EPUB') return null;
      const cover = await book.getCover();
      return cover ? await cover.arrayBuffer() : null;
    } finally {
      await book.destroy?.();
    }
  } catch {
    return null;
  }
};
