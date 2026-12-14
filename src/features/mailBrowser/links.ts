// SPDX-License-Identifier: AGPL-3.0-only
export function indexedMailLinks(messageId: string | undefined): { archive: string; history: string } | null {
  const id = messageId?.trim().replace(/^<([^<>]+)>$/, '$1');
  if (!id) return null;
  const query = new URLSearchParams({ messageId: id }).toString();
  return {
    archive: `/Management/CustomComponent/MailArchive?${query}`,
    history: `/Management/CustomComponent/OperationsEvents?${query}`,
  };
}
