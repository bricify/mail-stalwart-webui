// SPDX-License-Identifier: AGPL-3.0-only
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { OperationsPage, RecordDetails } from './OperationsPage';
import { EMPTY_FILTERS } from './api';
import { apiFetch } from '@/services/api';
import {
  archiveAttachmentDownload,
  archiveAttachmentFilename,
  auditActionLabel,
  auditTargetLink,
  brandChangeSummary,
} from './archiveTools';
import { highlightSegments } from './highlight';
import { HighlightedText } from './HighlightedText';
import { archiveNeighbour } from './archiveNavigation';
import { updateOperationsQuery } from './historyQuery';
import type { OperationsBrand } from './api';
vi.mock('@/services/api', () => ({ apiFetch: vi.fn(), apiFetchJson: vi.fn() }));
vi.mock('./access', () => ({
  useOperationsAccess: () => ({ identity: 'operator', permitted: true, canConfigure: true }),
}));
beforeEach(() => vi.resetAllMocks());

describe('literal archive search highlighting', () => {
  it('matches case-insensitively without treating punctuation as regular expressions', () => {
    const text = 'Report [a+b].txt and REPORT [A+B].TXT are literal names.';
    const result = highlightSegments(text, '[a+b].txt');
    expect(result.matches).toBe(2);
    expect(result.segments.map((segment) => segment.text).join('')).toBe(text);
    expect(result.segments.filter((segment) => segment.matched).map((segment) => segment.text)).toEqual([
      '[a+b].txt',
      '[A+B].TXT',
    ]);
    expect(highlightSegments('a\\b $1 (ok)?', 'a\\b').matches).toBe(1);
  });
  it('preserves Unicode and original offsets without executing mail content', () => {
    const text = '中文🙂 ΟΣ ος <script>alert(1)</script>';
    expect(
      highlightSegments(text, '🙂')
        .segments.map((segment) => segment.text)
        .join(''),
    ).toBe(text);
    expect(highlightSegments(text, 'οσ').matches).toBe(2);
    const output = renderToStaticMarkup(<HighlightedText text={text} query="<script>" />);
    expect(output).toContain('<mark');
    expect(output).toContain('&lt;script&gt;');
    expect(output).not.toContain('<script>');
  });
  it('handles empty terms and bounds highlights without dropping preview content', () => {
    expect(highlightSegments('Original text', '   ')).toEqual({
      segments: [{ text: 'Original text', matched: false }],
      matches: 0,
      limited: false,
    });
    const text = 'x'.repeat(1000);
    const result = highlightSegments(text, 'x');
    expect(result.matches).toBe(500);
    expect(result.limited).toBe(true);
    expect(result.segments.map((segment) => segment.text).join('')).toBe(text);
    expect(renderToStaticMarkup(<HighlightedText text={text} query="x" />)).toContain('Only the first 500 matches');
  });
});

describe('independent archive attachment downloads', () => {
  it('uses authenticated archive fetch and encodes both identifiers instead of a live mailbox blob', async () => {
    vi.mocked(apiFetch).mockResolvedValue(new Response(new Blob(['retained attachment'])));
    expect(await (await archiveAttachmentDownload('archive/a', 'part/2')).text()).toBe('retained attachment');
    expect(apiFetch).toHaveBeenCalledWith('/api/operations/archive/archive%2Fa/attachments/part%2F2/download');
  });
  it('does not convert permission denial or missing archived MIME into a download', async () => {
    vi.mocked(apiFetch).mockRejectedValue(new Error('Forbidden'));
    await expect(archiveAttachmentDownload('123-456', '2')).rejects.toThrow('Forbidden');
    vi.mocked(apiFetch).mockRejectedValue(new Error('Not found'));
    await expect(archiveAttachmentDownload('123-456', '2')).rejects.toThrow('Not found');
  });
});

describe('audit explanations and safe object navigation', () => {
  it('links known retained mail and attachment targets back to the audited archive', () => {
    expect(auditActionLabel('operations.archive.attachment.export')).toBe('Archived attachment export');
    expect(
      auditTargetLink({ action: 'operations.archive.attachment.export', target: '123-456/attachments/2' }),
    ).toEqual({ href: '/Management/CustomComponent/MailArchive?selected=123-456', label: 'Open archived message' });
    expect(auditTargetLink({ action: 'operations.branding.update', target: 'branding' })?.href).toBe(
      '/Settings/CustomComponent/OperationsBranding',
    );
  });
  it('never promotes arbitrary targets, unknown operations, prototype names or hidden mailbox ids into URLs', () => {
    for (const target of [
      'https://evil.test/',
      'javascript:alert(1)',
      '//evil.test',
      '../archive',
      'a/attachments/../../x',
      '__proto__',
    ]) {
      expect(auditTargetLink({ action: 'operations.archive.read', target })).toEqual(
        target === '__proto__'
          ? expect.objectContaining({ href: '/Management/CustomComponent/MailArchive?selected=__proto__' })
          : null,
      );
    }
    expect(auditTargetLink({ action: 'operations.query', target: '__proto__' })).toBeNull();
    expect(auditTargetLink({ action: 'unknown.action', target: '123-456' })).toBeNull();
    expect(auditTargetLink({ action: 'mail.read', target: 'account:2:messages:all' })).toBeNull();
    expect(auditActionLabel('constructor')).toBe('Recorded administrator action');
  });
});

describe('continuous filtered archive reading', () => {
  const rows = [
    { id: 'b', createdAt: 2 },
    { id: 'c', createdAt: 1 },
  ];
  it('loads the adjacent page at either boundary and stops at the true first/last result', () => {
    expect(archiveNeighbour(rows, 'b', 1, 6, 2, -1)).toEqual({ kind: 'page', page: 0, edge: 'last' });
    expect(archiveNeighbour(rows, 'c', 1, 6, 2, 1)).toEqual({ kind: 'page', page: 2, edge: 'first' });
    expect(archiveNeighbour(rows, 'b', 0, 6, 2, -1)).toBeNull();
    expect(archiveNeighbour(rows, 'c', 2, 6, 2, 1)).toBeNull();
    expect(archiveNeighbour([], 'missing', 0, 0, 2, 1)).toBeNull();
  });
  it('preserves the active search when paging the open message', () => {
    const params = new URLSearchParams('text=invoice&from=alice%40example.test&page=2&selected=c&before=1797217200');
    const next = updateOperationsQuery(params, { page: '3', selected: 'd' });
    expect(next.get('text')).toBe('invoice');
    expect(next.get('from')).toBe('alice@example.test');
    expect(next.get('before')).toBe('1797217200');
    expect(next.get('selected')).toBe('d');
    expect(next.get('page')).toBe('3');
  });
});

it('summarizes each changed brand field without dumping image data', () => {
  const initial: OperationsBrand = {
    displayName: 'Before',
    logo: null,
    logoDark: null,
    icon: null,
    accentColor: '#112233',
    accentColorDark: '#abcdef',
    colorScheme: 'auto',
    footerText: '',
    cookieNotice: '',
  };
  const changes = brandChangeSummary(initial, {
    ...initial,
    displayName: 'After',
    logo: 'data:image/png;base64,secret-image-bytes',
    accentColorDark: '#445566',
    footerText: '<b>Public footer</b>',
  });
  expect(changes).toContain('Display name: Before → After');
  expect(changes).toContain('Logo: add image');
  expect(changes).toContain('Dark-mode accent: #abcdef → #445566');
  expect(changes.join(' ')).not.toContain('secret-image-bytes');
  expect(changes.join(' ')).not.toContain('data:image');
});

it('uses a Unicode-preserving safe attachment filename without path or control characters', () => {
  expect(archiveAttachmentFilename('../报告\\sample\r\n.txt')).toBe('.._报告_sample__.txt');
  expect(archiveAttachmentFilename('   ')).toBe('attachment');
  expect(Array.from(archiveAttachmentFilename('🙂'.repeat(250)))).toHaveLength(200);
});

it('renders applied URL highlights, independent attachment controls and safe audit objects in actual pages', () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  const record = {
    id: '123-456',
    createdAt: 1797217200,
    subject: 'Report [a+b]',
    direction: 'outbound' as const,
    status: 'archived',
  };
  const filters = { ...EMPTY_FILTERS, text: '[a+b]' };
  client.setQueryData(['operations', 'operator', 'archive', filters, 0], {
    items: [record],
    total: 1,
    page: 0,
    limit: 50,
    coverageStart: 1797210000,
  });
  client.setQueryData(['operations', 'operator', 'config'], { archiveEnabled: true });
  client.setQueryData(['operations', 'operator', 'archive-detail', record.id], {
    record,
    subject: record.subject,
    from: 'sender@example.test',
    to: 'reader@example.test',
    text: 'Literal [A+B] <script> stays text.',
    attachments: [
      { partId: '2', name: 'report.txt', size: 20, contentType: 'text/plain', downloadable: true },
      {
        partId: '3',
        name: 'too-large.bin',
        size: 40 * 1024 ** 2,
        contentType: 'application/octet-stream',
        downloadable: false,
      },
    ],
  });
  const router = createMemoryRouter(
    [
      {
        path: '*',
        element: (
          <QueryClientProvider client={client}>
            <>
              <OperationsPage viewName="CustomComponent/MailArchive" section="Management" objectId={null} />
              <RecordDetails record={record} collection="archive" highlightQuery="[a+b]" onRelated={() => {}} />
            </>
          </QueryClientProvider>
        ),
      },
    ],
    { initialEntries: ['/?text=%5Ba%2Bb%5D&selected=123-456'] },
  );
  const output = renderToStaticMarkup(<RouterProvider router={router} />);
  expect(output).toContain('<mark');
  expect(output).toContain('[A+B]</mark>');
  expect(output).toContain('&lt;script&gt;');
  expect(output).not.toContain('<script>');
  expect(output).toContain('Download attachment');
  expect(output).toContain('Exceeds single-attachment download limit');
  expect(output).toContain('Download original EML');
  expect(output.match(/disabled=""/g)?.length).toBeGreaterThanOrEqual(2);
  client.clear();
  router.dispose();
});

it('shows audit explanation alongside raw action and only a known local object link', () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter([
    {
      path: '*',
      element: (
        <QueryClientProvider client={client}>
          <RecordDetails
            record={{
              id: 'audit',
              createdAt: 1797217200,
              actorName: 'Operator',
              action: 'operations.archive.attachment.export',
              target: '123-456/attachments/2',
              outcome: 'access',
            }}
            collection="audit"
            onRelated={() => {}}
          />
          <RecordDetails
            record={{
              id: 'unsafe',
              createdAt: 1797217200,
              action: 'unrecognized.action',
              target: 'javascript:alert(1)',
            }}
            collection="audit"
            onRelated={() => {}}
          />
        </QueryClientProvider>
      ),
    },
  ]);
  const output = renderToStaticMarkup(<RouterProvider router={router} />);
  expect(output).toContain('Archived attachment export');
  expect(output).toContain('operations.archive.attachment.export');
  expect(output).toContain('href="/Management/CustomComponent/MailArchive?selected=123-456"');
  expect(output).not.toContain('href="javascript:');
  expect(output).toContain('unrecognized.action');
  client.clear();
  router.dispose();
});
