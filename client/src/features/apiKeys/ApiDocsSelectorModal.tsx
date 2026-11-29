import { memo } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { Book, Code2, FileCode, MessageSquare, ChevronRight } from 'lucide-react';
import { ListOption, Modal } from '../../components/ui/index.js';

interface ApiDocsSelectorModalProps {
  open: boolean;
  onClose: () => void;
}

export const ApiDocsSelectorModal = memo(({ open, onClose }: ApiDocsSelectorModalProps) => {
  const navigate = useNavigate();
  const location = useLocation();

  // Calculate parent base path (e.g. /owner or /admin or /user)
  const basePath = location.pathname.substring(0, location.pathname.indexOf('/api-keys'));

  const options = [
    { title: 'Core platform APIs', desc: 'Account, booking, review and statistics endpoints you can call with an API key.', icon: Book, path: `${basePath}/api-docs` },
    { title: 'Code share v1 (legacy)', desc: 'Share a single text file through a signed link, uploaded and downloaded in chunks.', icon: Code2, path: `${basePath}/api-docs/code-share` },
    { title: 'Code share v2', desc: 'Share whole folders with version history, side-by-side changes and ZIP downloads.', icon: FileCode, path: `${basePath}/api-docs/code-share-v2` },
    { title: 'Chat', desc: 'Give guests temporary signed links to chat rooms and embed support conversations.', icon: MessageSquare, path: `${basePath}/api-docs/chat` },
  ];

  const handleSelect = (path: string) => {
    navigate(path);
    onClose();
  };

  return (
    <Modal open={open} onClose={onClose} title="API documentation" description="Choose which guide you want to read.">
      <div className="space-y-2">
        {options.map((opt) => (
          <ListOption
            key={opt.path}
            onClick={() => handleSelect(opt.path)}
            icon={<opt.icon className="h-5 w-5 text-primary" aria-hidden />}
            title={opt.title}
            description={opt.desc}
            trailing={<ChevronRight className="h-4 w-4 text-muted" aria-hidden />}
          />
        ))}
      </div>
    </Modal>
  );
});

export default ApiDocsSelectorModal;
