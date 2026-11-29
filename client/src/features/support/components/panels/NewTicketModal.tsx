import React, { useState, useCallback, useEffect, useId } from "react";
import { Info } from "lucide-react";
import { AsyncDropdown, Button, Dropdown, Field, FieldGroup, Input, Modal, Textarea, type DropdownOption } from "../../../../components/ui/index.js";
import { moviesApi, adminApi, supportApi } from "../../../../services/api/index.js";
import { rememberGuestTicket } from "../../../../services/api/support.api.js";
import { CATEGORIES } from "../constants.js";
import type { User } from "../../../../store/authStore.js";
import { PAGE_SIZE } from "../../../../constants/pagination.js";
import { toast } from "../../../../utils/toast.js";

interface NewTicketModalProps {
  show: boolean;
  onClose: () => void;
  onCreated: () => void;
  user: User | null;
  userRole: "User" | "TheatreOwner" | "Guest";
  contextMetadata: any;
}

const PRIORITY_OPTIONS: DropdownOption<string>[] = [
  { value: "LOW", label: "Low" },
  { value: "MEDIUM", label: "Medium" },
  { value: "HIGH", label: "High" },
  { value: "CRITICAL", label: "Critical" },
];

export const NewTicketModal: React.FC<NewTicketModalProps> = ({
  show,
  onClose,
  onCreated,
  user,
  userRole,
  contextMetadata = {},
}) => {
  const formId = useId();
  const myCategories = userRole === "Guest" ? CATEGORIES["User"] : CATEGORIES[userRole as "User" | "TheatreOwner"] || CATEGORIES["User"];

  const [loading, setLoading] = useState(false);
  const [category, setCategory] = useState(myCategories[0] ?? "");
  const [priority, setPriority] = useState("MEDIUM");
  const [linkedTheatreId, setLinkedTheatreId] = useState("");
  const [linkedMovieId, setLinkedMovieId] = useState("");

  // Reset selections each time the modal opens.
  useEffect(() => {
    if (!show) return;
    setCategory(myCategories[0] ?? "");
    setPriority("MEDIUM");
    setLinkedTheatreId("");
    setLinkedMovieId("");
  }, [show, myCategories]);

  // Debounced server searches (AsyncDropdown waits 300ms and drops stale responses).
  const loadTheatres = useCallback(async (q: string): Promise<DropdownOption<string>[]> => {
    if (userRole !== "TheatreOwner") return [];
    const res = await adminApi.listTheatres({ q });
    return res.theatres.map((t: any) => ({ value: t._id, label: t.name }));
  }, [userRole]);

  const loadMovies = useCallback(async (q: string): Promise<DropdownOption<string>[]> => {
    const res = await moviesApi.list({ q, minimal: true, limit: PAGE_SIZE.DEFAULT });
    return res.movies.map((m: any) => ({ value: m._id, label: m.title }));
  }, []);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (loading) return;
    setLoading(true);
    const form = e.currentTarget;
    try {
      const mergedMetadata = {
        ...contextMetadata,
        ...(linkedTheatreId && { linkedTheatreId }),
        ...(linkedMovieId && { linkedMovieId }),
        timestamp: new Date().toISOString(),
      };

      const payload: any = {
        category,
        title: (form.elements.namedItem("title") as HTMLInputElement).value,
        description: (form.elements.namedItem("description") as HTMLTextAreaElement).value,
        priority,
        metadata: mergedMetadata,
      };

      if (!user) {
        const guestName = (form.elements.namedItem("guestName") as HTMLInputElement).value;
        const guestEmail = (form.elements.namedItem("guestEmail") as HTMLInputElement).value;
        payload.guestInfo = { name: guestName, email: guestEmail };

        localStorage.setItem("guest_name", guestName);
        localStorage.setItem("guest_email", guestEmail);
      }

      const res = await supportApi.create(payload);
      const newIssue = res.issue;

      if (!user && res.guestToken) {
        rememberGuestTicket(newIssue._id, res.guestToken);
      }

      onCreated();
      onClose();
    } catch {
      toast.error("We couldn't submit your ticket. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal
      open={show}
      onClose={onClose}
      title="New support ticket"
      description="Tell us what's going on and we'll get back to you."
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form={formId} loading={loading}>
            {loading ? "Sending…" : "Submit ticket"}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={handleSubmit} className="space-y-6">
        {!user && (
          <FieldGroup title="Your contact details" description="So we can reply to you." columns={2}>
            <Field label="Your name" required>
              <Input name="guestName" required placeholder="Your name" defaultValue={localStorage.getItem("guest_name") || ""} />
            </Field>
            <Field label="Email" required>
              <Input name="guestEmail" required type="email" placeholder="you@example.com" defaultValue={localStorage.getItem("guest_email") || ""} />
            </Field>
          </FieldGroup>
        )}

        <FieldGroup title="About the issue">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Category">
              <Dropdown label="Category" value={category} onChange={setCategory} options={myCategories.map((c) => ({ value: c, label: c }))} />
            </Field>
            <Field label="Priority">
              <Dropdown label="Priority" value={priority} onChange={setPriority} options={PRIORITY_OPTIONS} />
            </Field>
          </div>
          <Field label="Subject" required>
            <Input name="title" required placeholder="A short summary of the problem" />
          </Field>
          <Field label="Description" required>
            <Textarea name="description" required rows={4} placeholder="Explain what's happening and what you expected" className="resize-none" />
          </Field>
        </FieldGroup>

        <FieldGroup title="Related items" description="Optional. Link a movie or theatre to help us find it faster." columns={2}>
          {userRole === "TheatreOwner" && (
            <Field label="Theatre">
              <AsyncDropdown label="Theatre" value={linkedTheatreId || null} onChange={setLinkedTheatreId} loadOptions={loadTheatres} placeholder="Search theatres…" />
            </Field>
          )}
          <Field label="Movie">
            <AsyncDropdown label="Movie" value={linkedMovieId || null} onChange={setLinkedMovieId} loadOptions={loadMovies} placeholder="Search movies…" />
          </Field>
        </FieldGroup>

        {Object.keys(contextMetadata).length > 0 && (
          <div className="rounded-ui border border-line bg-surface-2 p-3">
            <span className="mb-2 flex items-center gap-2 text-xs font-medium text-muted">
              <Info size={12} /> Attached automatically
            </span>
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              {Object.entries(contextMetadata).map(([k, v]) => (
                <div key={k} className="flex min-w-0 gap-1.5 text-xs text-muted">
                  <span>{k}:</span>
                  <span className="truncate text-ink">{String(v).slice(-8)}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </form>
    </Modal>
  );
};
