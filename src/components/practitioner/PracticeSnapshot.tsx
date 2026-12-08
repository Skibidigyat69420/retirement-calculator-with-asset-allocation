import { BriefcaseBusiness, ChartNoAxesCombined, CircleAlert, UsersRound } from 'lucide-react';
import type { ClientSummary } from '../../lib/api';
import { formatCurrencyCompact } from '../../lib/formatters';

interface PracticeSnapshotProps {
  clients: ClientSummary[];
}

export const PracticeSnapshot = ({ clients }: PracticeSnapshotProps) => {
  const totalNetWorth = clients.reduce((total, client) => total + client.financialSummary.netWorth, 0);
  const invested = clients.reduce((total, client) => total + client.financialSummary.investableAssets, 0);
  const attention = clients.filter((client) => client.status?.toLowerCase() !== 'active').length;

  const metrics = [
    { label: 'Households', value: String(clients.length), note: 'Relationships in practice', icon: UsersRound },
    { label: 'Net worth advised', value: formatCurrencyCompact(totalNetWorth), note: 'Across active households', icon: ChartNoAxesCombined },
    { label: 'Investable assets', value: formatCurrencyCompact(invested), note: 'Available for allocation', icon: BriefcaseBusiness },
    { label: 'Needs attention', value: String(attention), note: attention ? 'Review items to resolve' : 'No flagged households', icon: CircleAlert },
  ];

  return (
    <section className="practice-snapshot" aria-label="Practice overview">
      {metrics.map(({ label, value, note, icon: Icon }) => (
        <div className="practice-snapshot__metric" key={label}>
          <Icon size={17} aria-hidden="true" />
          <span>{label}</span>
          <strong>{value}</strong>
          <small>{note}</small>
        </div>
      ))}
    </section>
  );
};
