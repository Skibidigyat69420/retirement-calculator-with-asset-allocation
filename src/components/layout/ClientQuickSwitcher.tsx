import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, ChevronDown, Plus, Users } from 'lucide-react';
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxItemIndicator,
  ComboboxLabel,
  ComboboxList,
  ComboboxTrigger,
} from '@ui-sdk/react/combobox';
import { Button } from '@ui-sdk/react/button';
import { Avatar } from '../ui/Avatar';
import { getCRMClients, getActiveCRMClient, setActiveCRMClient } from '../../lib/crm';
import { listClients, prefetchClientWorkspace } from '../../lib/api';
import { useCalculator } from '../../context/CalculatorContext';
import { useAuth } from '../../context/AuthContext';
import { formatCurrencyCompact } from '../../lib/formatters';

/** One row of the switcher, from either the practice API or the offline directory. */
interface HouseholdOption {
  id: string;
  name: string;
  email?: string;
  meta: string;
  netWorth?: number;
}

const ACTIVE_CLIENT_KEY = 'stw.activeClientId';

export function ClientQuickSwitcher() {
  const navigate = useNavigate();
  const { inputs, updateClient, showToast, planStorage } = useCalculator();
  const { user, organizationId } = useAuth();
  const backendEnabled = Boolean(user && organizationId);
  const [households, setHouseholds] = useState<HouseholdOption[]>([]);
  const [activeId, setActiveId] = useState<string | null>(() => localStorage.getItem(ACTIVE_CLIENT_KEY));

  // Signed in, the practice's households come from the API, the same list as
  // the Households page. The browser directory is only for offline use.
  const loadHouseholds = useCallback(async () => {
    // Reading the browser directory also drops sample clients older
    // versions stored there, so they cannot resurface anywhere.
    const localClients = getCRMClients();
    setActiveId(localStorage.getItem(ACTIVE_CLIENT_KEY));
    if (backendEnabled) {
      try {
        const response = await listClients();
        setHouseholds(response.data.map((client) => ({
          id: client.id,
          name: client.name,
          meta: client.status ? client.status.charAt(0).toUpperCase() + client.status.slice(1) : 'Household',
          netWorth: client.financialSummary?.netWorth,
        })));
      } catch {
        setHouseholds([]);
      }
      return;
    }
    setHouseholds(localClients.map((client) => ({
      id: client.id,
      name: client.name,
      email: client.email,
      meta: `${client.tier || 'Client'}${client.stage ? ` · ${client.stage}` : ''}`,
      netWorth: client.financialSummary?.netWorth,
    })));
  }, [backendEnabled]);

  useEffect(() => {
    void loadHouseholds();
    // Switching households changes only which one is active; the list itself
    // is reloaded when households are added, renamed or archived.
    const handleActiveChange = () => setActiveId(localStorage.getItem(ACTIVE_CLIENT_KEY));
    const handleUpdate = () => { void loadHouseholds(); };
    window.addEventListener('stw:active-client-changed', handleActiveChange);
    window.addEventListener('stw:clients-updated', handleUpdate);
    return () => {
      window.removeEventListener('stw:active-client-changed', handleActiveChange);
      window.removeEventListener('stw:clients-updated', handleUpdate);
    };
  }, [loadHouseholds]);

  const handleHighlight = useCallback((clientId: string | null) => {
    if (backendEnabled && clientId && clientId !== localStorage.getItem(ACTIVE_CLIENT_KEY)) {
      prefetchClientWorkspace(clientId);
    }
  }, [backendEnabled]);

  const active = households.find((household) => household.id === activeId) ?? null;
  const localActive = backendEnabled ? null : getActiveCRMClient();
  const currentDisplayName = inputs.client.name?.trim() || active?.name || 'No household selected';
  const currentEmail = inputs.client.email || active?.email;
  const unlinked = planStorage === 'unlinked';
  const householdName = useMemo(
    () => (id: string) => households.find((household) => household.id === id)?.name ?? currentDisplayName,
    [households, currentDisplayName],
  );

  const handleSelectClient = (clientId: string | null) => {
    if (!clientId || clientId === activeId) return;
    const household = households.find((item) => item.id === clientId);
    if (!household) return;

    // Switching only changes the active household; its own plan is then
    // loaded. Never copy the chosen name onto the plan that is open now.
    setActiveCRMClient(household.id);
    setActiveId(household.id);
    if (!backendEnabled) {
      updateClient({ name: household.name, email: household.email || '' });
    }
    showToast(`Active household set to ${household.name}`, 'info');
  };

  return (
    <Combobox
      value={active ? activeId : null}
      onValueChange={handleSelectClient}
      itemToLabel={householdName}
      autoHighlight="always"
      onHighlight={handleHighlight}
    >
      <div className="household-switcher">
        <ComboboxLabel className="sr-only">Active household</ComboboxLabel>
        <div className="household-switcher-field">
          <Avatar name={currentDisplayName} id={currentEmail} size="sm" />
          <div className="min-w-0 flex-1">
            <ComboboxInput
              className="household-switcher-input"
              placeholder="Find a household"
              aria-label="Active household"
            />
            <span className="household-switcher-meta">
              {localActive?.swpMonthlyNeed
                ? `SWP ${formatCurrencyCompact(localActive.swpMonthlyNeed)}/mo`
                : unlinked || !active ? 'Choose a household' : active.meta}
            </span>
          </div>
          <ComboboxTrigger className="household-switcher-trigger" aria-label="Show households">
            <ChevronDown size={14} strokeWidth={1.8} aria-hidden="true" />
          </ComboboxTrigger>
        </div>
      </div>

      <ComboboxContent className="household-switcher-popover">
        <div className="household-switcher-popover-header">
          <div>
            <span>Households</span>
            <small>Switch context without leaving your work.</small>
          </div>
          <span className="household-switcher-count">{households.length}</span>
        </div>
        <ComboboxEmpty className="household-switcher-empty">
          <Users size={18} aria-hidden="true" />
          {households.length === 0 ? 'No households yet.' : 'No households match that search.'}
        </ComboboxEmpty>
        <ComboboxList className="household-switcher-list">
          {households.map((household) => (
            <ComboboxItem
              key={household.id}
              value={household.id}
              label={household.name}
              keywords={[household.meta]}
              className="household-switcher-item"
            >
              <Avatar name={household.name} id={household.email} size="sm" />
              <span className="min-w-0 flex-1">
                <span className="household-switcher-item-name">{household.name}</span>
                <span className="household-switcher-item-meta">{household.meta}</span>
              </span>
              <span className="household-switcher-item-value">
                {household.netWorth ? formatCurrencyCompact(household.netWorth) : 'New'}
              </span>
              <ComboboxItemIndicator className="household-switcher-indicator">
                <Check size={14} strokeWidth={2.2} aria-hidden="true" />
              </ComboboxItemIndicator>
            </ComboboxItem>
          ))}
        </ComboboxList>
        <div className="household-switcher-footer">
          <Button type="button" onClick={() => navigate('/clients?add=1')}>
            <Plus size={14} strokeWidth={2} aria-hidden="true" /> Add household
          </Button>
          <Button type="button" onClick={() => navigate('/clients')}>Open directory</Button>
        </div>
      </ComboboxContent>
    </Combobox>
  );
}
