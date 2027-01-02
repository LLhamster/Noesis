import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readCloudImportMetadata } from '@/services/readingAssistant/bookMetadata';

describe('readCloudImportMetadata', () => {
  it('reads embedded metadata independently of the file name', async () => {
    const fixture = resolve(__dirname, '../../fixtures/data/sample-alice.epub');
    const file = new File([readFileSync(fixture)], 'renamed.epub');
    const metadata = await readCloudImportMetadata(file);
    expect(metadata.title).toMatch(/alice/i);
    expect(metadata.author).toMatch(/carroll/i);
  });
});
