import { useState } from 'react';
import { Button, Field, Input, Modal, Textarea } from '../../../../components/ui/index.js';
import { postsApi } from '../../../../services/api/index.js';
import type { Post } from '../../../../services/api/posts.api.js';

interface PostComposerProps {
  editing: Post | null;
  onClose: () => void;
  onSaved: (post: Post, mode: 'create' | 'update') => void;
}

const toSlug = (s: string) =>
  s.toLowerCase().replace(/^#+/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export const PostComposer = ({ editing, onClose, onSaved }: PostComposerProps) => {
  const [title, setTitle] = useState(editing?.title ?? '');
  const [content, setContent] = useState(editing?.content ?? '');
  const [tagsText, setTagsText] = useState((editing?.hashtags ?? []).join(' '));
  const [imageUrl, setImageUrl] = useState(editing?.imageUrl ?? '');
  const [submitting, setSubmitting] = useState(false);

  const submit = async () => {
    if (!title.trim() || !content.trim()) return;
    setSubmitting(true);
    try {
      const hashtags = tagsText.split(/[\s,]+/).map(toSlug).filter(Boolean);
      const payload: { title: string; content: string; hashtags: string[]; imageUrl?: string } = {
        title:   title.trim(),
        content: content.trim(),
        hashtags,
      };
      if (imageUrl.trim()) payload.imageUrl = imageUrl.trim();

      if (editing) {
        const res = await postsApi.update(editing._id, payload);
        onSaved(res.post, 'update');
      } else {
        const res = await postsApi.create(payload);
        onSaved(res.post, 'create');
      }
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={editing ? 'Edit post' : 'New post'}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button onClick={() => void submit()} loading={submitting} disabled={!title.trim() || !content.trim()}>
            {submitting ? 'Saving…' : editing ? 'Save changes' : 'Post'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Title">
          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Give your post a title" />
        </Field>
        <Field label="Post">
          <Textarea
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="Share your thoughts — #hashtags and @mentions supported"
            rows={6}
            className="resize-none"
          />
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
