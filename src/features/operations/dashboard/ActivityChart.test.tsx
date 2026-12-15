// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { ActivityChart } from './ActivityChart';

const window = { after: 1797206400, before: 1797217200, timezoneOffset: 480, bucket: 'hour' as const };

describe('activity chart sparse and empty states', () => {
  it('shows a compact explanation rather than a stretched singleton chart', () => {
    const output = renderToStaticMarkup(
      <ActivityChart
        window={window}
        series={[{ timestamp: window.after, date: '2026-12-14', received: 1, sent: 3, failed: 0 }]}
      />,
    );
    expect(output).toContain('The first activity is recorded');
    expect(output).not.toContain('recharts-responsive-container');
    expect(output).toContain('View chart data');
    expect(output).toContain('Failure events');
  });
  it('keeps explicit zero buckets available in the accessible data table without implying uptime', () => {
    const output = renderToStaticMarkup(
      <ActivityChart
        window={window}
        series={[{ timestamp: window.after, date: '2026-12-14', received: 0, sent: 0, failed: 0 }]}
      />,
    );
    expect(output).toContain('No activity in this period');
    expect(output).toContain('Earlier, uncollected activity is not included');
    expect(output).toContain('<caption');
    expect(output).not.toContain('recharts-responsive-container');
  });
});
