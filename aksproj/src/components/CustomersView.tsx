import {useMemo, useState} from 'react';
import {Phone, Plus, Search, Trash2} from 'lucide-react';
import type {
  ContactSimChoice,
  CustomerContact,
  PhysicalSimSlot,
  SimCardInfo,
} from '../types';

interface CustomersViewProps {
  authToken: string | null;
  customers: CustomerContact[];
  simCards: Record<PhysicalSimSlot, SimCardInfo>;
  onRefresh: () => void;
  onCallCustomer: (customer: CustomerContact) => void;
  onOpenAdminLogin: () => void;
  onToast: (message: string, kind?: 'info' | 'success' | 'warning' | 'error') => void;
}

export function CustomersView({
  authToken,
  customers,
  simCards,
  onRefresh,
  onCallCustomer,
  onOpenAdminLogin,
  onToast,
}: CustomersViewProps) {
  const [query, setQuery] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [company, setCompany] = useState('');
  const [notes, setNotes] = useState('');
  const [preferredSim, setPreferredSim] =
    useState<ContactSimChoice>('DEFAULT');
  const [consentVerified, setConsentVerified] = useState(false);
  const [saving, setSaving] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        c.company.toLowerCase().includes(q)
    );
  }, [customers, query]);

  const handleAddCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authToken) {
      onOpenAdminLogin();
      return;
    }
    if (!phone.trim()) {
      onToast('Phone number is required.', 'warning');
      return;
    }
    setSaving(true);
    try {
      const res = await fetch('/api/customers', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          name: name.trim(),
          phone: phone.trim(),
          company: company.trim(),
          notes: notes.trim(),
          preferredSim,
          consentVerified,
        }),
      });
      const data = (await res.json()) as {error?: string};
      if (!res.ok) throw new Error(data.error || 'Could not add customer.');
      setName('');
      setPhone('');
      setCompany('');
      setNotes('');
      setPreferredSim('DEFAULT');
      setConsentVerified(false);
      onToast('Customer saved to database.', 'success');
      onRefresh();
    } catch (err) {
      onToast(
        err instanceof Error ? err.message : 'Save failed.',
        'error'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateSim = async (id: string, sim: ContactSimChoice) => {
    if (!authToken) return;
    try {
      const res = await fetch(`/api/customers/${id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({preferredSim: sim}),
      });
      if (res.ok) onRefresh();
    } catch {
      onToast('Could not update SIM preference.', 'error');
    }
  };

  const handleDelete = async (customer: CustomerContact) => {
    if (!authToken) return;
    try {
      const res = await fetch(`/api/customers/${customer.id}`, {
        method: 'DELETE',
        headers: {Authorization: `Bearer ${authToken}`},
      });
      if (!res.ok) throw new Error('Delete failed.');
      onToast(`Removed ${customer.name}.`, 'info');
      onRefresh();
    } catch {
      onToast('Could not remove customer.', 'error');
    }
  };

  if (!authToken) {
    return (
      <section className="bg-white border border-slate-200 rounded-xl p-8 text-center">
        <h2 className="text-base font-semibold text-slate-900">
          Sign in to access Customer Contacts
        </h2>
        <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
          Manage customer phone numbers, preferred SIM slots, consent flags, and
          place user-authorized outgoing calls.
        </p>
        <button
          type="button"
          onClick={onOpenAdminLogin}
          className="mt-4 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer"
        >
          Open Sign In
        </button>
      </section>
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Add Customer Form */}
      <section className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 sm:p-6">
        <h2 className="text-base font-semibold text-slate-900">
          Add Customer Contact
        </h2>
        <form onSubmit={handleAddCustomer} className="mt-4 space-y-3">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Full Name
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ali Raza"
              className="w-full h-9 px-3 text-sm bg-white border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Phone Number
            </label>
            <input
              type="tel"
              required
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+923001234567"
              className="w-full h-9 px-3 text-sm font-mono bg-white border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Company (Optional)
            </label>
            <input
              type="text"
              value={company}
              onChange={(e) => setCompany(e.target.value)}
              placeholder="Organization"
              className="w-full h-9 px-3 text-sm bg-white border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Preferred SIM
            </label>
            <select
              value={preferredSim}
              onChange={(e) =>
                setPreferredSim(e.target.value as ContactSimChoice)
              }
              className="w-full h-9 px-2.5 text-xs bg-white border border-slate-300 rounded-lg cursor-pointer"
            >
              <option value="DEFAULT">Use Default SIM</option>
              <option value="SIM1">
                SIM 1{simCards.SIM1.operatorName ? ` (${simCards.SIM1.operatorName})` : ''}
              </option>
              <option value="SIM2">
                SIM 2{simCards.SIM2.operatorName ? ` (${simCards.SIM2.operatorName})` : ''}
              </option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Notes
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Follow-up details..."
              className="w-full p-2.5 text-xs bg-white border border-slate-300 rounded-lg"
            />
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={consentVerified}
              onChange={(e) => setConsentVerified(e.target.checked)}
              className="w-4 h-4 accent-emerald-600 rounded"
            />
            Customer call consent verified
          </label>
          <button
            type="submit"
            disabled={saving}
            className="w-full inline-flex items-center justify-center gap-2 h-10 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg cursor-pointer disabled:opacity-50"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            {saving ? 'Saving...' : 'Save Contact'}
          </button>
        </form>
      </section>

      {/* Customer Directory */}
      <section className="lg:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Customer Directory ({filtered.length})
            </h2>
          </div>
          <div className="relative">
            <Search
              className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search name or phone..."
              className="h-9 pl-8 pr-3 text-xs bg-slate-50 border border-slate-200 rounded-lg w-56"
            />
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="px-6 py-12 text-center text-xs text-slate-500">
            No customer contacts found. Add your first customer on the left.
          </div>
        ) : (
          <div className="overflow-x-auto max-h-[520px] overflow-y-auto">
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                <tr>
                  <th className="py-2.5 pl-5 pr-3">Customer</th>
                  <th className="py-2.5 px-3">Phone</th>
                  <th className="py-2.5 px-3">Preferred SIM</th>
                  <th className="py-2.5 px-3">Consent</th>
                  <th className="py-2.5 pl-3 pr-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filtered.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 pl-5 pr-3">
                      <div className="font-medium text-slate-900">{c.name}</div>
                      {c.company && (
                        <div className="text-slate-500">{c.company}</div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-slate-800 whitespace-nowrap">
                      {c.phone}
                    </td>
                    <td className="py-2.5 px-3">
                      <select
                        value={c.preferredSim}
                        onChange={(e) =>
                          handleUpdateSim(
                            c.id,
                            e.target.value as ContactSimChoice
                          )
                        }
                        className="h-7 px-2 text-xs bg-white border border-slate-300 rounded cursor-pointer"
                      >
                        <option value="DEFAULT">Default</option>
                        <option value="SIM1">SIM 1</option>
                        <option value="SIM2">SIM 2</option>
                      </select>
                    </td>
                    <td
                      className={`py-2.5 px-3 font-medium whitespace-nowrap ${
                        c.consentVerified
                          ? 'text-emerald-700'
                          : 'text-amber-700'
                      }`}
                    >
                      {c.consentVerified ? 'Verified' : 'Confirm before call'}
                    </td>
                    <td className="py-2.5 pl-3 pr-5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onCallCustomer(c)}
                          className="inline-flex items-center gap-1 px-2.5 h-7 text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-700 rounded cursor-pointer"
                        >
                          <Phone className="w-3 h-3" aria-hidden="true" />
                          Call
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(c)}
                          aria-label={`Delete ${c.name}`}
                          className="p-1.5 text-slate-400 hover:text-red-700 rounded cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
