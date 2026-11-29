import { useState } from 'react';
import { Button, Field, Input, Modal, Notice, Textarea } from '../../../../components/ui/index.js';
import { postsApi } from '../../../../services/api/index.js';
import type { Post } from '../../../../services/api/posts.api.js';
import { useAuthStore } from '../../../../store/authStore.js';
import { toSlug } from './utils.js';

interface HashtagComposerProps {
  slug:            string;
  defaultHashtags: string[];
  onClose:         () => void;
  onCreated:       (p: Post) => void;
}

export const HashtagComposer = ({
  slug,
  defaultHashtags,
  onClose,
  onCreated,
}: HashtagComposerProps) => {
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [tagsText, setTagsText] = useState(defaultHashtags.join(' '));
  const [imageUrl, setImageUrl] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const user = useAuthStore((s) => s.user);

  const submit = async () => {
    if (!title.trim() || !content.trim()) return;
    setSubmitting(true);
    try {
      const hashtags = tagsText
        .split(/[\s,]+/)
        .map((t) => toSlug(t))
        .filter(Boolean);
      if (!hashtags.includes(slug)) hashtags.push(slug);
      const res = await postsApi.create({
        title:   title.trim(),
        content: content.trim(),
        hashtags,
        ...(imageUrl.trim() ? { imageUrl: imageUrl.trim() } : {}),
      });
      onCreated(res.post);
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={`New post in #${slug}`}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button onClick={() => void submit()} loading={submitting} disabled={!user || !title.trim() || !content.trim()}>
            {submitting ? 'Posting…' : 'Post'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {!user && <Notice tone="warning">Sign in to post.</Notice>}
        <Field label="Title">
          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Give your post a title" />
        </Field>
        <Field label="Post">
          <Textarea value={content} onChange={(e) => setContent(e.target.value)} placeholder="Share your thoughts…" rows={6} className="resize-none" />
        </Field>
        <Field label="Image URL (optional)">
          <Input value={imageUrl} onChange={(e) => setImageUrl(e.target.value)} placeholder="https://…" />
        </Field>
        <Field label="Hashtags" hint="Separate with spaces.">
          <Input value={tagsText} onChange={(e) => setTagsText(e.target.value)} placeholder="movies weekend" />
        </Field>
      </div>
    </Modal>
  );
};
