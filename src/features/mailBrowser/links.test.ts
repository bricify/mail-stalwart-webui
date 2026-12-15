// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from 'vitest';
import { indexedMailLinks } from './links';
describe('exact mailbox to retained-history links', () => {
  it('uses a neutral delivery view and one exact indexed ID, preserving punctuation through URL encoding', () => {
    const links = indexedMailLinks(' <opaque?token=a&next=/evil@example.test> ')!;
    expect(links.archive.startsWith('/Management/CustomComponent/MailArchive?')).toBe(true);
    expect(links.history.startsWith('/Management/CustomComponent/OperationsEvents?')).toBe(true);
    const query = new URLSearchParams(links.history.split('?')[1]);
    expect([...query.keys()]).toEqual(['messageId']);
    expect(query.get('messageId')).toBe('opaque?token=a&next=/evil@example.test');
  });
  it('does not invent exact links when no stored Message-ID exists', () => {
    expect(indexedMailLinks(undefined)).toBeNull();
    expect(indexedMailLinks('  ')).toBeNull();
  });
});
