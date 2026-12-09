/**
 * System health page: the database, file storage and malware scanner, scan processing (running, waiting, failed and
 * quarantined scans), optional features and free disk space. Refreshed every 30 seconds.
 *
 * @author Kwasi Adabo Boakye
 */

import { ExternalLink } from 'lucide-react';
import { API_BASE } from '../../lib/api.js';
import { useApi } from '../../lib/query.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { Badge, Button, Card, CardBody, CardHeader, ErrorState, PageLoader } from '../../components/ui/index.js';
import { fmtBytes, humanize } from '../../utils/format.js';

/**
 * Renders the system health page.
 *
 * @returns {JSX.Element}
 */
export default function SystemPage() {
  const { data, isLoading, error, refetch } = useApi('health', '/health/details', undefined, {
    refetchInterval: 30_000,
  });
  if (isLoading) return <PageLoader />;
  if (error) return <ErrorState error={error} onRetry={refetch} />;
  const h = data.data;
  const pr = h.processing;
  return (
    <div>
      <PageHeader
        title="System health"
        description="Services the system depends on, scan processing and disk space."
        actions={
          <Button
            variant="secondary"
            icon={ExternalLink}
            onClick={() => window.open(`${API_BASE}/docs`, '_blank', 'noopener')}
          >
            API documentation
          </Button>
        }
      />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardHeader title="Services" />
          <ul className="divide-y divide-line">
            {h.checks.map((c) => (
              <li key={c.name} className="flex items-center justify-between px-5 py-2.5 text-sm">
                <span className="capitalize">
                  {c.name}
                  {c.error && <span className="block text-xs text-red-700">{c.error}</span>}
                </span>
                <span className="flex items-center gap-2 text-xs text-ink-soft">
                  {c.latencyMs} ms
                  <Badge tone={c.status === 'up' ? 'green' : c.status === 'disabled' ? 'neutral' : 'red'}>
                    {c.status}
                  </Badge>
                </span>
              </li>
            ))}
          </ul>
        </Card>
        <Card>
          <CardHeader title="Scan processing" />
          <CardBody className="space-y-1.5 text-sm">
            <p className="flex justify-between">
              <span>Processing now</span> <strong>{pr.running}</strong>
            </p>
            <p className="flex justify-between">
              <span>Waiting</span> <strong>{pr.waiting}</strong>
            </p>
            <p className="flex justify-between">
              <span>Failed</span> <strong className={pr.failed ? 'text-red-700' : ''}>{pr.failed}</strong>
            </p>
            <p className="flex justify-between">
              <span>Quarantined (malware)</span>{' '}
              <strong className={pr.quarantined ? 'text-red-700' : ''}>{pr.quarantined}</strong>
            </p>
            <p className="pt-2 text-xs text-ink-soft">Failed scans can be retried from the item&apos;s Scans tab.</p>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Features" />
          <ul className="divide-y divide-line">
            {Object.entries(h.integrations).map(([k, v]) => (
              <li key={k} className="flex justify-between px-5 py-2.5 text-sm">
                <span>{k === 'clamav' ? 'Malware scanning' : k === 'ocr' ? 'OCR' : humanize(k)}</span>
                <Badge tone={v ? 'green' : 'neutral'}>{v ? 'On' : 'Off'}</Badge>
              </li>
            ))}
          </ul>
          <p className="px-5 pb-4 text-xs text-ink-soft">
            Version {h.version} · running for {Math.round(h.uptimeSeconds / 60)} min
          </p>
        </Card>
        <Card>
          <CardHeader title="Disk space" />
          <ul className="divide-y divide-line">
            {h.disk.map((d) => (
              <li key={d.path} className="px-5 py-2.5 text-sm">
                <p className="truncate text-xs text-ink-soft" title={d.path}>
                  {d.path}
                </p>
                {d.error ? (
                  <p className="text-xs text-red-700">{d.error}</p>
                ) : (
                  <p>
                    <strong className={d.freePercent < 10 ? 'text-red-700' : ''}>{d.freePercent}% free</strong> (
                    {fmtBytes(d.freeBytes)} of {fmtBytes(d.totalBytes)})
                  </p>
                )}
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}
