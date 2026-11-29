import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { adminApi } from '../../../services/api/index.js';
import { Plus, MapPin, Building2, Users, ChevronRight, Layout } from 'lucide-react';
import { SEO } from '../../../components/common/SEO.js';
import { PAGE_SIZE } from '../../../constants/pagination.js';
import { useQuery } from '@tanstack/react-query';
import { useDebounce } from '../../../hooks/useDebounce.js';
import { toast } from '../../../utils/toast.js';
import { PageHeader, Button, buttonClass, Field, Input, QueryState, Modal, SearchInput, Pager } from '../../../components/ui/index.js';

export const AdminTheatres = () => {
  const [showAddModal, setShowAddModal] = useState(false);
  const [saving, setSaving] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);
  const debouncedQuery = useDebounce(searchQuery, 300);

  const { data, isLoading: loading, error, refetch } = useQuery({
    queryKey: ['admin', 'theatres', debouncedQuery, page],
    queryFn: () => adminApi.listTheatres({
      q: debouncedQuery,
      page,
      limit: PAGE_SIZE.THEATRES,
    }),
  });

  const theatres = data?.theatres || [];
  const totalPages = data?.pagination?.totalPages || 1;

  const [newTheatre, setNewTheatre] = useState({
    name: '',
    city: '',
    address: '',
    ownerId: '',
  });

  const handleAddTheatre = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      await adminApi.createTheatre(newTheatre);
      toast.success('Theatre added');
      setShowAddModal(false);
      void refetch();
      setNewTheatre({ name: '', city: '', address: '', ownerId: '' });
    } catch {
      toast.error('Failed to add theatre');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <SEO title="Manage Theatres" description="Admin theatre management dashboard. Add, verify, and manage cinema partners." />
      <PageHeader
        title="Theatres"
        description="Cinema partners and their screens."
        actions={<Button onClick={() => setShowAddModal(true)}><Plus className="h-4 w-4" /> Add theatre</Button>}
      />

      <SearchInput
        className="mb-6 sm:max-w-xs"
        placeholder="Search theatres"
        value={searchQuery}
        onChange={(v) => { setSearchQuery(v); setPage(1); }}
      />

      <QueryState
        isLoading={loading}
        error={error}
        isEmpty={theatres.length === 0}
        emptyText="No theatres found. Try a different search or add one."
        onRetry={() => void refetch()}
      >
        <div className="space-y-3">
          {theatres.map((theatre) => (
            <article
              key={theatre._id}
              className="flex flex-col gap-4 rounded-card border border-line bg-surface p-4 sm:p-5 lg:flex-row lg:items-center lg:justify-between"
            >
              <div className="flex min-w-0 flex-1 items-center gap-4">
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-ui bg-primary/12 text-primary">
                  <Building2 className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <h3 className="truncate text-base font-semibold text-ink">{theatre.name}</h3>
                  <div className="mt-1 flex flex-wrap items-center gap-3 text-sm text-muted">
                    <span className="flex items-center gap-1.5"><MapPin className="h-4 w-4" aria-hidden /> {[theatre.address, theatre.city].filter(Boolean).join(', ')}</span>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-6 border-t border-line pt-4 text-sm lg:border-l lg:border-t-0 lg:px-6 lg:pt-0">
                <div>
                  <p className="text-xs text-muted">Owner</p>
                  <p className="mt-0.5 flex items-center gap-1.5 text-ink">
                    <Users className="h-4 w-4 text-muted" />
                    {theatre.ownerId && typeof theatre.ownerId === 'object' ? ((theatre.ownerId as any).name ?? (theatre.ownerId as any).email ?? 'Owner') : 'Not linked'}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-muted">Screens</p>
                  <p className="mt-0.5 flex items-center gap-1.5 text-ink">
                    <Layout className="h-4 w-4 text-muted" /> {theatre.screenCount || 0}
                  </p>
                </div>
              </div>

              <Link to={`/theatre/${theatre._id}`} className={buttonClass('secondary', 'sm')}>
                View public page <ChevronRight className="h-4 w-4" aria-hidden />
              </Link>
            </article>
          ))}
        </div>
        <Pager page={page} totalPages={totalPages} onChange={setPage} />
      </QueryState>

      <Modal
        open={showAddModal}
        onClose={() => setShowAddModal(false)}
        title="Add a theatre"
        description="Register a new cinema location and assign its owner."
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setShowAddModal(false)}>Cancel</Button>
            <Button type="submit" form="add-theatre-form" loading={saving}>Add theatre</Button>
          </>
        }
      >
        <form id="add-theatre-form" onSubmit={handleAddTheatre} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Name" required>
            <Input required placeholder="e.g. Grand Cinemas" value={newTheatre.name} onChange={(e) => setNewTheatre({ ...newTheatre, name: e.target.value })} />
          </Field>
          <Field label="City" required>
            <Input required placeholder="e.g. Mumbai" value={newTheatre.city} onChange={(e) => setNewTheatre({ ...newTheatre, city: e.target.value })} />
          </Field>
          <Field label="Address" required>
            <Input required placeholder="Street, building, area" value={newTheatre.address} onChange={(e) => setNewTheatre({ ...newTheatre, address: e.target.value })} />
          </Field>
          <Field label="Owner ID or email" required>
            <Input required placeholder="Owner ID or email" value={newTheatre.ownerId} onChange={(e) => setNewTheatre({ ...newTheatre, ownerId: e.target.value })} />
          </Field>
        </form>
      </Modal>
    </>
  );
};
